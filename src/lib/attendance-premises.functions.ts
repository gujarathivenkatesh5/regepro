import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callerCoordsSchema } from "./premises-geofence";
import {
  loadBusinessSetupPremises,
  requireCallerWithinBusinessPremises,
} from "./premises-geofence.server";
import {
  appendBreakNote,
  attendanceSecurityPolicySchema,
  localClockHhmm,
  mergeAttendancePolicyTerminology,
  parseAttendancePolicy,
  parseBreakNoteFallback,
  type AttendanceBreakInterval,
  type AttendanceSecurityPolicy,
} from "./attendance-policy";
import { localDateIn } from "./people-rules";
import { asUntypedDb } from "./untyped-db";

const BREAK_CACHE_TTL_SECONDS = 86_400;

interface StaffBreakCachePayload {
  workDate: string;
  activeBreakStartedAt: string | null;
  breaks: Array<{ startedAt: string; endedAt: string }>;
}

interface NfcTagDbRow {
  id: string;
  branch_id: string | null;
  label: string;
  tag_uid: string;
  token_secret_hash?: string | null;
  status: string;
  expires_at: string | null;
}

function safeLocalDate(timeZone: string, at: Date = new Date()): string {
  try {
    return localDateIn(timeZone, at);
  } catch {
    return localDateIn("Asia/Kolkata", at);
  }
}

function breakCacheKey(staffId: string, workDate: string): string {
  return `att:break:${staffId}:${workDate}`;
}

async function loadBusinessPolicyAndTz(businessId: string): Promise<{
  policy: AttendanceSecurityPolicy;
  timezone: string;
  customTerminology: unknown;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const udb = asUntypedDb(supabaseAdmin);

  const [bizRes, cfgRes] = await Promise.all([
    supabaseAdmin.from("businesses").select("timezone").eq("id", businessId).maybeSingle(),
    udb
      .from<{ custom_terminology?: Record<string, unknown> | null }>("business_feature_configs")
      .select("custom_terminology")
      .eq("business_id", businessId)
      .maybeSingle(),
  ]);

  if (bizRes.error) {
    throw new Error(`Could not load business timezone: ${bizRes.error.message}`);
  }
  const customTerminology = cfgRes.error ? null : (cfgRes.data?.custom_terminology ?? null);
  return {
    policy: parseAttendancePolicy(customTerminology),
    timezone: bizRes.data?.timezone || "Asia/Kolkata",
    customTerminology,
  };
}

async function loadStaffBreakState(opts: {
  businessId: string;
  staffId: string;
  workDate: string;
  timezone: string;
  checkInAt: string | null;
  reviewNote: string | null;
}): Promise<StaffBreakCachePayload> {
  const { cacheGet, redisConfigured } = await import("./redis.server");
  if (redisConfigured()) {
    const cached = await cacheGet<StaffBreakCachePayload>(
      breakCacheKey(opts.staffId, opts.workDate),
    );
    if (cached && cached.workDate === opts.workDate) {
      return {
        workDate: opts.workDate,
        activeBreakStartedAt: cached.activeBreakStartedAt ?? null,
        breaks: Array.isArray(cached.breaks) ? cached.breaks : [],
      };
    }
  }

  // Fallback 1: reconstruct from today's break events in attendance_verification_events (if available)
  if (opts.checkInAt) {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const udb = asUntypedDb(supabaseAdmin);
      const { data: evRows, error: evErr } = await udb
        .from<{ action_kind: string; occurred_at: string }>("attendance_verification_events")
        .select("action_kind, occurred_at")
        .eq("business_id", opts.businessId)
        .eq("staff_id", opts.staffId)
        .in("action_kind", ["break_start", "break_end"])
        .gte("occurred_at", opts.checkInAt)
        .order("occurred_at", { ascending: true })
        .limit(40);
      if (!evErr && evRows && evRows.length > 0) {
        const completed: Array<{ startedAt: string; endedAt: string }> = [];
        let openStart: string | null = null;
        for (const ev of evRows) {
          if (ev.action_kind === "break_start") {
            openStart = ev.occurred_at;
          } else if (ev.action_kind === "break_end" && openStart) {
            completed.push({ startedAt: openStart, endedAt: ev.occurred_at });
            openStart = null;
          }
        }
        return {
          workDate: opts.workDate,
          activeBreakStartedAt: openStart,
          breaks: completed,
        };
      }
    } catch {
      // Fall through to review_note parsing if verification events table is absent.
    }
  }

  // Fallback 2: parse [Break HH:MM] / [Break HH:MM-HH:MM] markers from attendance_records.review_note
  const parsed = parseBreakNoteFallback(opts.reviewNote, opts.workDate, opts.timezone);
  return {
    workDate: opts.workDate,
    activeBreakStartedAt: parsed.activeBreakStartedAt,
    breaks: parsed.breaks,
  };
}

async function saveStaffBreakState(
  staffId: string,
  state: StaffBreakCachePayload,
): Promise<void> {
  const { cacheSet, redisConfigured } = await import("./redis.server");
  if (!redisConfigured()) return;
  await cacheSet(breakCacheKey(staffId, state.workDate), state, BREAK_CACHE_TTL_SECONDS);
}

async function logVerificationEventBestEffort(payload: Record<string, unknown>): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const udb = asUntypedDb(supabaseAdmin);
    await udb.from("attendance_verification_events").insert(payload);
  } catch {
    // Non-fatal audit log when optional verification table is unavailable.
  }
}

async function requireAttendancePolicyAccess(
  supabase: SupabaseClient<Database>,
  businessId: string,
  userId: string,
  options: { allowViewOnly: boolean },
): Promise<{ canEdit: boolean }> {
  const [canBiz, isAdmin, canApprove, canTerminals, canView, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_business_permission", {
      _business_id: businessId,
      _permission: "attendance.approve",
    }),
    supabase.rpc("has_business_permission", {
      _business_id: businessId,
      _permission: "attendance.terminals",
    }),
    options.allowViewOnly
      ? supabase.rpc("has_business_permission", {
          _business_id: businessId,
          _permission: "attendance.view",
        })
      : Promise.resolve({ data: false, error: null }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
  ]);

  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify role: ${isAdmin.error.message}`);
  if (canApprove.error) throw new Error(`Couldn't verify permissions: ${canApprove.error.message}`);
  if (canTerminals.error)
    throw new Error(`Couldn't verify permissions: ${canTerminals.error.message}`);
  if (canView.error) throw new Error(`Couldn't verify permissions: ${canView.error.message}`);

  const canEdit =
    canBiz.data === true ||
    isAdmin.data === true ||
    canApprove.data === true ||
    canTerminals.data === true;

  if (!options.allowViewOnly) {
    if (!canEdit) {
      throw new Error("You don't have permission to update attendance security policy.");
    }
    if (!viewAs.error && viewAs.data === true && isAdmin.data !== true) {
      throw new Error("Exit View-As before updating attendance policy.");
    }
    return { canEdit: true };
  }

  if (!canEdit && canView.data !== true) {
    throw new Error("You don't have permission to view attendance security policy.");
  }
  return { canEdit };
}

/**
 * Hard-enforced staff attendance check-in/out via live dynamic QR, registered NFC tag,
 * or policy-allowed manual punch.
 * Always verifies staff ownership, non-View-As, and caller GPS strictly against the
 * Business Setup Location premises (`businesses.latitude` & `businesses.longitude`) ONLY.
 */
export const recordPremisesAttendance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        staffId: z.string().uuid(),
        action: z.enum(["in", "out"]),
        mode: z.enum(["qr", "nfc", "punch"]).default("punch"),
        qrToken: z.string().max(120).optional(),
        nfcTagUid: z.string().max(64).optional(),
        nfcTagSecret: z.string().max(200).optional(),
        coords: callerCoordsSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const crypto = await import("node:crypto");

    const { data: staff, error: staffErr } = await supabaseAdmin
      .from("staff_members")
      .select("id, business_id, branch_id, user_id, status, deleted_at")
      .eq("id", data.staffId)
      .maybeSingle();
    if (staffErr) {
      throw new Error(`Could not verify staff record: ${staffErr.message}`);
    }
    if (!staff || staff.deleted_at != null || staff.status !== "active") {
      throw new Error("Your staff profile is not active for this business.");
    }
    if (staff.user_id !== context.userId) {
      throw new Error("You can only record attendance for your own staff profile.");
    }

    const viewAsRes = await context.supabase.rpc("view_as_active_for", {
      _business_id: staff.business_id,
    });
    if (!viewAsRes.error && viewAsRes.data === true) {
      throw new Error("Exit View-As before recording attendance.");
    }

    const { policy, timezone } = await loadBusinessPolicyAndTz(staff.business_id);

    const check = await requireCallerWithinBusinessPremises({
      businessId: staff.business_id,
      feature: "attendance",
      coords: data.coords,
      maxAccuracyMeters: policy.maxGpsAccuracyMeters,
    });

    const scanOnlyRequired =
      (data.action === "in" && policy.scanOnlyCheckIn) ||
      (data.action === "out" && policy.scanOnlyCheckOut);
    if (scanOnlyRequired && data.mode === "punch") {
      throw new Error(
        "Scan-only attendance is enabled: scan the workplace live Attendance QR code or tap a registered NFC tag inside the business premises to check in or out.",
      );
    }

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const today = safeLocalDate(timezone, nowDate);

    if (data.mode === "qr") {
      if (!policy.allowQrScan) {
        throw new Error(
          "Live QR attendance scanning is currently disabled by your workplace policy.",
        );
      }
      const token = (data.qrToken ?? "").trim();
      if (!token) throw new Error("Scan a valid live attendance QR code first.");

      const { data: qrRes, error: qrErr } = await context.supabase.rpc("attendance_qr_scan", {
        _staff_id: data.staffId,
        _token: token,
        _action: data.action,
        _lat: data.coords.lat,
        _lng: data.coords.lng,
        _accuracy: Math.round(data.coords.accuracy ?? 0),
      });
      if (qrErr) throw new Error(qrErr.message);

      const out = (qrRes ?? { ok: false }) as {
        ok: boolean;
        reason?: string;
        flags?: string[];
        location?: string | null;
      };

      if (out.ok) {
        const distVal = Math.round(check.distanceMeters);
        const { data: todayRec } = await supabaseAdmin
          .from("attendance_records")
          .select("id, in_distance_m, out_distance_m")
          .eq("business_id", staff.business_id)
          .eq("staff_id", data.staffId)
          .eq("work_date", today)
          .maybeSingle();
        if (todayRec) {
          const patch =
            data.action === "in" && todayRec.in_distance_m == null
              ? { in_distance_m: distVal }
              : data.action === "out" && todayRec.out_distance_m == null
                ? { out_distance_m: distVal }
                : null;
          if (patch) {
            await supabaseAdmin
              .from("attendance_records")
              .update(patch)
              .eq("id", todayRec.id)
              .eq("business_id", staff.business_id);
          }
        }
      }

      return {
        ...out,
        distanceMeters: check.distanceMeters,
        radiusMeters: check.radiusMeters,
        method: "qr" as const,
      };
    }

    if (data.mode === "nfc") {
      if (!policy.allowNfcScan) {
        throw new Error(
          "NFC tag attendance is currently disabled by your workplace policy. Scan the live Attendance QR code instead.",
        );
      }
      const cleanUid = (data.nfcTagUid ?? "").trim().toUpperCase();
      const suppliedSecret = (data.nfcTagSecret ?? "").trim();
      if (!cleanUid && !suppliedSecret) {
        throw new Error("Tap a registered workplace NFC tag to check in or out.");
      }

      const udb = asUntypedDb(supabaseAdmin);
      let tagQuery = udb
        .from<NfcTagDbRow>("attendance_nfc_tags")
        .select("id, branch_id, label, tag_uid, token_secret_hash, status, expires_at")
        .eq("business_id", staff.business_id);

      if (cleanUid) {
        tagQuery = tagQuery.eq("tag_uid", cleanUid);
      } else {
        const secretHash = crypto.createHash("sha256").update(suppliedSecret).digest("hex");
        tagQuery = tagQuery.eq("token_secret_hash", secretHash);
      }

      const { data: matchedTags, error: tagErr } = await tagQuery.limit(5);
      if (tagErr) {
        throw new Error(`Could not verify NFC tag: ${tagErr.message}`);
      }
      const tag =
        (matchedTags ?? []).find((t) => t.status === "active") ?? (matchedTags ?? [])[0] ?? null;
      const actionKind = data.action === "in" ? "clock_in" : "clock_out";

      if (!tag) {
        await logVerificationEventBestEffort({
          business_id: staff.business_id,
          branch_id: staff.branch_id ?? null,
          staff_id: staff.id,
          action_kind: actionKind,
          verification_method: "nfc_and_gps",
          decision: "rejected",
          rejection_reason: "Unregistered NFC tag tapped on premises.",
          distance_meters: Math.round(check.distanceMeters),
          gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
          nfc_verified: false,
          gps_verified: true,
          latitude: data.coords.lat,
          longitude: data.coords.lng,
          risk_flags: ["unregistered_nfc"],
          idempotency_key: `att:nfc:${crypto.randomUUID()}`,
        });
        throw new Error("This NFC tag is not registered for your workplace.");
      }

      if (tag.status === "revoked") {
        await logVerificationEventBestEffort({
          business_id: staff.business_id,
          branch_id: tag.branch_id ?? staff.branch_id ?? null,
          staff_id: staff.id,
          nfc_tag_id: tag.id,
          action_kind: actionKind,
          verification_method: "nfc_and_gps",
          decision: "rejected",
          rejection_reason: "Revoked NFC tag tapped.",
          distance_meters: Math.round(check.distanceMeters),
          gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
          nfc_verified: false,
          gps_verified: true,
          latitude: data.coords.lat,
          longitude: data.coords.lng,
          risk_flags: ["revoked_nfc"],
          idempotency_key: `att:nfc:${crypto.randomUUID()}`,
        });
        throw new Error("This NFC tag has been revoked. Ask your manager for an active tag.");
      }

      const isExpired =
        tag.status === "expired" ||
        (tag.expires_at != null && Date.parse(tag.expires_at) <= nowDate.getTime());
      if (isExpired || tag.status !== "active") {
        await logVerificationEventBestEffort({
          business_id: staff.business_id,
          branch_id: tag.branch_id ?? staff.branch_id ?? null,
          staff_id: staff.id,
          nfc_tag_id: tag.id,
          action_kind: actionKind,
          verification_method: "nfc_and_gps",
          decision: "rejected",
          rejection_reason: "Expired or inactive NFC tag tapped.",
          distance_meters: Math.round(check.distanceMeters),
          gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
          nfc_verified: false,
          gps_verified: true,
          latitude: data.coords.lat,
          longitude: data.coords.lng,
          risk_flags: ["expired_nfc"],
          idempotency_key: `att:nfc:${crypto.randomUUID()}`,
        });
        throw new Error("This NFC tag has expired or is inactive.");
      }

      if (suppliedSecret && tag.token_secret_hash) {
        const cleanHex = tag.token_secret_hash.trim().toLowerCase();
        const expectedBuf = /^[0-9a-f]{64}$/.test(cleanHex) ? Buffer.from(cleanHex, "hex") : null;
        const actualBuf = crypto.createHash("sha256").update(suppliedSecret).digest();
        const secretMatches =
          expectedBuf !== null &&
          expectedBuf.length === actualBuf.length &&
          crypto.timingSafeEqual(expectedBuf, actualBuf);
        if (!secretMatches) {
          await logVerificationEventBestEffort({
            business_id: staff.business_id,
            branch_id: tag.branch_id ?? staff.branch_id ?? null,
            staff_id: staff.id,
            nfc_tag_id: tag.id,
            action_kind: actionKind,
            verification_method: "nfc_and_gps",
            decision: "rejected",
            rejection_reason: "NFC tag secret mismatch.",
            distance_meters: Math.round(check.distanceMeters),
            gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
            nfc_verified: false,
            gps_verified: true,
            latitude: data.coords.lat,
            longitude: data.coords.lng,
            risk_flags: ["unregistered_nfc"],
            idempotency_key: `att:nfc:${crypto.randomUUID()}`,
          });
          throw new Error("NFC tag verification failed. Ask your manager to re-provision this tag.");
        }
      }

      // Check existing attendance state before calling staff_check_in / staff_check_out
      const { data: existingToday, error: existErr } = await supabaseAdmin
        .from("attendance_records")
        .select("id, check_out_at, review_note")
        .eq("business_id", staff.business_id)
        .eq("staff_id", data.staffId)
        .eq("work_date", today)
        .maybeSingle();
      if (existErr) {
        throw new Error(`Could not check today's attendance: ${existErr.message}`);
      }
      if (data.action === "in" && existingToday) {
        return {
          ok: false as const,
          reason: "already_in",
          flags: [] as string[],
          location: tag.label,
          distanceMeters: check.distanceMeters,
          radiusMeters: check.radiusMeters,
          method: "nfc" as const,
        };
      }
      if (data.action === "out" && !existingToday) {
        return {
          ok: false as const,
          reason: "not_in",
          flags: [] as string[],
          location: tag.label,
          distanceMeters: check.distanceMeters,
          radiusMeters: check.radiusMeters,
          method: "nfc" as const,
        };
      }
      if (data.action === "out" && existingToday?.check_out_at != null) {
        return {
          ok: false as const,
          reason: "already_out",
          flags: [] as string[],
          location: tag.label,
          distanceMeters: check.distanceMeters,
          radiusMeters: check.radiusMeters,
          method: "nfc" as const,
        };
      }

      const rpcName = data.action === "in" ? "staff_check_in" : "staff_check_out";
      const { data: rec, error: rpcErr } = await context.supabase.rpc(rpcName, {
        _staff_id: data.staffId,
        _lat: data.coords.lat,
        _lng: data.coords.lng,
        _accuracy: Math.round(data.coords.accuracy ?? 0),
      });
      if (rpcErr) throw new Error(rpcErr.message);

      const recRow = rec as {
        id?: string;
        flags?: string[];
        review_note?: string | null;
      } | null;
      const flags = (recRow?.flags ?? []).filter(Boolean);

      await Promise.allSettled([
        udb
          .from("attendance_nfc_tags")
          .update({ last_used_at: nowIso })
          .eq("id", tag.id)
          .eq("business_id", staff.business_id),
        recRow?.id
          ? supabaseAdmin
              .from("attendance_records")
              .update({
                review_note: appendBreakNote(recRow.review_note, `[NFC:${tag.label}]`),
                ...(data.action === "in"
                  ? { in_distance_m: Math.round(check.distanceMeters) }
                  : { out_distance_m: Math.round(check.distanceMeters) }),
              })
              .eq("id", recRow.id)
              .eq("business_id", staff.business_id)
          : Promise.resolve(),
        logVerificationEventBestEffort({
          business_id: staff.business_id,
          branch_id: tag.branch_id ?? staff.branch_id ?? null,
          staff_id: staff.id,
          nfc_tag_id: tag.id,
          action_kind: actionKind,
          verification_method: "nfc_and_gps",
          decision: flags.length > 0 ? "flagged" : "accepted",
          rejection_reason: "",
          distance_meters: Math.round(check.distanceMeters),
          gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
          nfc_verified: true,
          gps_verified: true,
          latitude: data.coords.lat,
          longitude: data.coords.lng,
          risk_flags: flags,
          idempotency_key: `att:nfc:${crypto.randomUUID()}`,
        }),
      ]);

      return {
        ok: true as const,
        flags,
        location: tag.label,
        distanceMeters: check.distanceMeters,
        radiusMeters: check.radiusMeters,
        method: "nfc" as const,
      };
    }

    const rpcName = data.action === "in" ? "staff_check_in" : "staff_check_out";
    const { data: rec, error: rpcErr } = await context.supabase.rpc(rpcName, {
      _staff_id: data.staffId,
      _lat: data.coords.lat,
      _lng: data.coords.lng,
      _accuracy: Math.round(data.coords.accuracy ?? 0),
    });
    if (rpcErr) throw new Error(rpcErr.message);

    const recRow = rec as { id?: string; flags?: string[] } | null;
    if (recRow?.id) {
      await supabaseAdmin
        .from("attendance_records")
        .update(
          data.action === "in"
            ? { in_distance_m: Math.round(check.distanceMeters) }
            : { out_distance_m: Math.round(check.distanceMeters) },
        )
        .eq("id", recRow.id)
        .eq("business_id", staff.business_id);
    }
    const flags = (recRow?.flags ?? []).filter(Boolean);
    return {
      ok: true as const,
      flags,
      distanceMeters: check.distanceMeters,
      radiusMeters: check.radiusMeters,
      method: "punch" as const,
    };
  });

/**
 * Loads the caller's live attendance scan context: Business Setup premises coordinates & radius,
 * workplace attendance policy, active QR terminals / NFC tags availability, and today's break state.
 */
export const getMyAttendanceScanContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ staffId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const udb = asUntypedDb(supabaseAdmin);

    const { data: staff, error: staffErr } = await supabaseAdmin
      .from("staff_members")
      .select("id, business_id, branch_id, user_id, status, deleted_at")
      .eq("id", data.staffId)
      .maybeSingle();
    if (staffErr) {
      throw new Error(`Could not verify staff record: ${staffErr.message}`);
    }
    if (!staff || staff.deleted_at != null || staff.status !== "active") {
      throw new Error("Your staff profile is not active for this business.");
    }
    if (staff.user_id !== context.userId) {
      throw new Error("You can only view attendance context for your own staff profile.");
    }

    const [premises, policyInfo, termsRes, tagsRes] = await Promise.all([
      loadBusinessSetupPremises(staff.business_id),
      loadBusinessPolicyAndTz(staff.business_id),
      supabaseAdmin
        .from("attendance_terminals")
        .select("id, branch_id, is_active, archived_at")
        .eq("business_id", staff.business_id)
        .eq("is_active", true)
        .is("archived_at", null),
      udb
        .from<NfcTagDbRow>("attendance_nfc_tags")
        .select("id, branch_id, label, tag_uid, status, expires_at")
        .eq("business_id", staff.business_id)
        .eq("status", "active"),
    ]);

    const nowMs = Date.now();
    const today = safeLocalDate(policyInfo.timezone, new Date(nowMs));

    const { data: todayRec } = await supabaseAdmin
      .from("attendance_records")
      .select("id, check_in_at, check_out_at, review_note")
      .eq("business_id", staff.business_id)
      .eq("staff_id", staff.id)
      .eq("work_date", today)
      .maybeSingle();

    const activeTerminals = (termsRes.data ?? []).filter(
      (t) => !t.branch_id || !staff.branch_id || t.branch_id === staff.branch_id,
    );
    const activeNfcTags = (tagsRes.error ? [] : (tagsRes.data ?? []))
      .filter((t) => !t.expires_at || Date.parse(t.expires_at) > nowMs)
      .map((t) => ({
        id: t.id,
        label: t.label,
        tag_uid: t.tag_uid,
      }));

    const breakState = await loadStaffBreakState({
      businessId: staff.business_id,
      staffId: staff.id,
      workDate: today,
      timezone: policyInfo.timezone,
      checkInAt: todayRec?.check_in_at ?? null,
      reviewNote: todayRec?.review_note ?? null,
    });

    const breaks: AttendanceBreakInterval[] = [
      ...breakState.breaks,
      ...(breakState.activeBreakStartedAt
        ? [{ startedAt: breakState.activeBreakStartedAt, endedAt: null }]
        : []),
    ];

    return {
      premisesConfigured: premises.configured,
      locationLabel: premises.locationLabel || premises.businessName,
      radiusMeters: premises.radiusMeters,
      premisesLat: premises.latitude,
      premisesLng: premises.longitude,
      policy: policyInfo.policy,
      hasQrTerminals: activeTerminals.length > 0,
      hasNfcTags: activeNfcTags.length > 0,
      nfcTags: activeNfcTags,
      activeBreak: breakState.activeBreakStartedAt
        ? { startedAt: breakState.activeBreakStartedAt }
        : null,
      breaks,
    };
  });

/**
 * Starts or ends an on-premises break for an active checked-in shift.
 * Enforces Business Setup GPS premises check, stores break intervals in Redis (24h TTL),
 * appends a concise `<= 300` char summary in `attendance_records.review_note`, and logs an
 * audit event best-effort.
 */
export const recordPremisesBreak = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        staffId: z.string().uuid(),
        action: z.enum(["start", "end"]),
        coords: callerCoordsSchema,
        mode: z.enum(["qr", "nfc"]).optional(),
        qrToken: z.string().max(120).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const crypto = await import("node:crypto");

    const { data: staff, error: staffErr } = await supabaseAdmin
      .from("staff_members")
      .select("id, business_id, branch_id, user_id, status, deleted_at")
      .eq("id", data.staffId)
      .maybeSingle();
    if (staffErr) {
      throw new Error(`Could not verify staff record: ${staffErr.message}`);
    }
    if (!staff || staff.deleted_at != null || staff.status !== "active") {
      throw new Error("Your staff profile is not active for this business.");
    }
    if (staff.user_id !== context.userId) {
      throw new Error("You can only record breaks for your own staff profile.");
    }

    const viewAsRes = await context.supabase.rpc("view_as_active_for", {
      _business_id: staff.business_id,
    });
    if (!viewAsRes.error && viewAsRes.data === true) {
      throw new Error("Exit View-As before recording a break.");
    }

    const { policy, timezone } = await loadBusinessPolicyAndTz(staff.business_id);
    if (!policy.breakTrackingEnabled) {
      throw new Error("Break tracking is currently disabled by your workplace policy.");
    }

    const check = await requireCallerWithinBusinessPremises({
      businessId: staff.business_id,
      feature: "attendance",
      coords: data.coords,
      maxAccuracyMeters: policy.maxGpsAccuracyMeters,
    });

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const today = safeLocalDate(timezone, nowDate);

    const { data: todayRow, error: rowErr } = await supabaseAdmin
      .from("attendance_records")
      .select("id, check_in_at, check_out_at, review_note")
      .eq("business_id", staff.business_id)
      .eq("staff_id", staff.id)
      .eq("work_date", today)
      .maybeSingle();

    if (rowErr) {
      throw new Error(`Could not verify today's shift: ${rowErr.message}`);
    }
    if (!todayRow || !todayRow.check_in_at) {
      throw new Error("Check in first before starting or ending a break.");
    }
    if (todayRow.check_out_at != null) {
      throw new Error("You have already checked out for today.");
    }

    const state = await loadStaffBreakState({
      businessId: staff.business_id,
      staffId: staff.id,
      workDate: today,
      timezone,
      checkInAt: todayRow.check_in_at,
      reviewNote: todayRow.review_note,
    });

    let nextState: StaffBreakCachePayload;
    let noteAddition: string;

    if (data.action === "start") {
      if (state.activeBreakStartedAt) {
        throw new Error("You are already on an active break.");
      }
      nextState = {
        workDate: today,
        activeBreakStartedAt: nowIso,
        breaks: state.breaks,
      };
      noteAddition = `[Break ${localClockHhmm(timezone, nowDate)}]`;
    } else {
      if (!state.activeBreakStartedAt) {
        throw new Error("You do not have an active break to end.");
      }
      const startedDate = new Date(state.activeBreakStartedAt);
      const startHhmm = Number.isFinite(startedDate.getTime())
        ? localClockHhmm(timezone, startedDate)
        : localClockHhmm(timezone, nowDate);
      const endHhmm = localClockHhmm(timezone, nowDate);
      nextState = {
        workDate: today,
        activeBreakStartedAt: null,
        breaks: [...state.breaks, { startedAt: state.activeBreakStartedAt, endedAt: nowIso }],
      };
      noteAddition = `[Break ${startHhmm}-${endHhmm}]`;
    }

    await saveStaffBreakState(staff.id, nextState);

    const nextReviewNote = appendBreakNote(todayRow.review_note, noteAddition);
    const { error: updErr } = await supabaseAdmin
      .from("attendance_records")
      .update({ review_note: nextReviewNote })
      .eq("id", todayRow.id)
      .eq("business_id", staff.business_id);
    if (updErr) {
      throw new Error(`Could not save break summary: ${updErr.message}`);
    }

    await logVerificationEventBestEffort({
      business_id: staff.business_id,
      branch_id: staff.branch_id ?? null,
      staff_id: staff.id,
      action_kind: data.action === "start" ? "break_start" : "break_end",
      verification_method:
        data.mode === "nfc"
          ? "nfc_and_gps"
          : data.mode === "qr"
            ? "qr_and_gps"
            : "gps_premises",
      decision: "accepted",
      rejection_reason: "",
      distance_meters: Math.round(check.distanceMeters),
      gps_accuracy_m: data.coords.accuracy != null ? Math.round(data.coords.accuracy) : null,
      nfc_verified: data.mode === "nfc",
      gps_verified: true,
      latitude: data.coords.lat,
      longitude: data.coords.lng,
      risk_flags: [],
      idempotency_key: `att:brk:${crypto.randomUUID()}`,
    });

    const breaks: AttendanceBreakInterval[] = [
      ...nextState.breaks,
      ...(nextState.activeBreakStartedAt
        ? [{ startedAt: nextState.activeBreakStartedAt, endedAt: null }]
        : []),
    ];

    return {
      ok: true as const,
      action: data.action,
      activeBreak: nextState.activeBreakStartedAt
        ? { startedAt: nextState.activeBreakStartedAt }
        : null,
      breaks,
      distanceMeters: check.distanceMeters,
      radiusMeters: check.radiusMeters,
    };
  });

/**
 * Loads the business's Scan & Location Attendance Policy (`_attendance_policy` in
 * `business_feature_configs.custom_terminology`).
 */
export const getAttendancePolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().min(1).max(40) }).parse(d))
  .handler(async ({ data, context }) => {
    const { canEdit } = await requireAttendancePolicyAccess(
      context.supabase,
      data.businessId,
      context.userId,
      { allowViewOnly: true },
    );
    const { policy } = await loadBusinessPolicyAndTz(data.businessId);
    return { policy, canEdit };
  });

/**
 * Saves the business's Scan & Location Attendance Policy into
 * `business_feature_configs.custom_terminology._attendance_policy` while preserving
 * existing keys such as `_premises_radius_m`.
 */
export const saveAttendancePolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().min(1).max(40),
        policy: attendanceSecurityPolicySchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAttendancePolicyAccess(context.supabase, data.businessId, context.userId, {
      allowViewOnly: false,
    });
    const { customTerminology } = await loadBusinessPolicyAndTz(data.businessId);
    const nextTerminology = mergeAttendancePolicyTerminology(customTerminology, data.policy);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const udb = asUntypedDb(supabaseAdmin);
    const { error } = await udb.from("business_feature_configs").upsert(
      {
        business_id: data.businessId,
        custom_terminology: nextTerminology,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (error) {
      throw new Error(`Could not save attendance policy: ${error.message}`);
    }
    return { ok: true as const, policy: parseAttendancePolicy(nextTerminology) };
  });
