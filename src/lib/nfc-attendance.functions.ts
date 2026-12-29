// Server functions for Smart NFC Attendance, Location Restriction & Anti-Fraud Verification.
// Secrets/nonces are SHA-256 hashed before storage; never returned in plaintext after creation.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifyAttendancePresence } from "./nfc-attendance-rules";
import { localDateIn } from "./people-rules";
import { asUntypedDb } from "./untyped-db";
import { loadBusinessSetupPremises } from "./premises-geofence.server";

export interface AttendanceBranchRow {
  id: string;
  name: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  geofence_m: number | null;
}

export interface AttendanceLocationRuleRow {
  branch_id: string;
  business_id: string;
  radius_meters: number;
  max_gps_accuracy_m: number;
  max_reading_age_sec: number;
  require_nfc: boolean;
  require_gps: boolean;
  is_field_zone: boolean;
  updated_at: string;
}

export interface AttendanceNfcTagRow {
  id: string;
  branch_id: string;
  label: string;
  tag_kind: "sticker" | "card" | "keychain" | "reader";
  tag_uid: string;
  token_prefix: string;
  status: "active" | "revoked" | "expired";
  rotation_days: number;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AttendanceStaffRow {
  id: string;
  full_name: string;
  status: string;
}

export interface EmployeeLocationAssignmentRow {
  id: string;
  business_id: string;
  staff_id: string;
  branch_id: string;
  assignment_kind: "primary" | "secondary" | "temporary" | "field_zone";
  valid_from: string | null;
  valid_until: string | null;
  created_at: string;
}

export interface AttendanceVerificationEventRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  staff_id: string | null;
  action_kind: string;
  verification_method: string;
  decision: "accepted" | "rejected" | "flagged";
  rejection_reason: string;
  distance_meters: number | null;
  gps_accuracy_m: number | null;
  nfc_verified: boolean;
  gps_verified: boolean;
  risk_flags: string[];
  occurred_at: string;
}

export interface AttendanceRiskEventRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  staff_id: string | null;
  flag_type: string;
  severity: "low" | "medium" | "high";
  detail: string;
  review_status: "pending" | "approved" | "dismissed";
  reviewed_at: string | null;
  created_at: string;
}

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

function sha256(v: string): string {
  return crypto.createHash("sha256").update(v).digest("hex");
}

function timingSafeSha256Match(secret: string, expectedHex: string): boolean {
  const cleanHex = expectedHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHex)) return false;
  const expectedBuf = Buffer.from(cleanHex, "hex");
  const actualBuf = crypto.createHash("sha256").update(secret).digest();
  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
}

type AttendanceNfcTagDbRow = AttendanceNfcTagRow & { token_secret_hash?: string | null };

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  const [canBiz, isAdmin, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true) return userId;
  throw new Error("You don't have permission to manage attendance security for this business.");
}

async function requireManagerOrAssignedStaff(
  supabase: SupabaseClient<Database>,
  businessId: string,
  staffId: string,
): Promise<{ userId: string; isManager: boolean }> {
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  if (!userId) throw new Error("Authentication required.");
  const [canBiz, isAdmin, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("view_as_active_for", { _business_id: businessId }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true) return { userId, isManager: true };

  const db = await dbAdmin();
  const { data: member, error: memberErr } = await db
    .from<{ id: string }>("staff_members")
    .select("id")
    .eq("id", staffId)
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .eq("status", "active")
    .maybeSingle();
  if (memberErr) throw new Error(`Couldn't verify staff membership: ${memberErr.message}`);
  if (member) return { userId, isManager: false };
  throw new Error("You don't have permission to verify attendance for this employee.");
}

function safeLocalDate(timeZone: string, at: Date): string {
  try {
    return localDateIn(timeZone, at);
  } catch {
    return localDateIn("Asia/Kolkata", at);
  }
}

function appendAttendanceNote(existing: string | null | undefined, entry: string): string {
  const base = (existing ?? "").trim();
  const combined = base ? `${base}; ${entry}` : entry;
  return combined.length <= 300 ? combined : combined.slice(combined.length - 300);
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export const getSmartNfcWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [premises, branchesRes, rulesRes, tagsRes, staffRes, assignRes, eventsRes, risksRes] =
      await Promise.all([
        loadBusinessSetupPremises(data.businessId),
        db
          .from<AttendanceBranchRow>("branches")
          .select("id, name, city, latitude, longitude, geofence_m")
          .eq("business_id", data.businessId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position"),
        db
          .from<AttendanceLocationRuleRow>("attendance_location_rules")
          .select("*")
          .eq("business_id", data.businessId),
        db
          .from<AttendanceNfcTagRow>("attendance_nfc_tags")
          .select(
            "id, branch_id, label, tag_kind, tag_uid, token_prefix, status, rotation_days, expires_at, last_used_at, revoked_at, created_at",
          )
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false }),
        db
          .from<AttendanceStaffRow>("staff_members")
          .select("id, full_name, status")
          .eq("business_id", data.businessId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("full_name")
          .limit(300),
        db
          .from<EmployeeLocationAssignmentRow>("employee_location_assignments")
          .select("*")
          .eq("business_id", data.businessId),
        db
          .from<AttendanceVerificationEventRow>("attendance_verification_events")
          .select("*")
          .eq("business_id", data.businessId)
          .order("occurred_at", { ascending: false })
          .limit(60),
        db
          .from<AttendanceRiskEventRow>("attendance_risk_events")
          .select("*")
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false })
          .limit(60),
      ]);
    for (const [label, res] of [
      ["branches", branchesRes],
      ["location rules", rulesRes],
      ["NFC tags", tagsRes],
      ["staff", staffRes],
      ["assignments", assignRes],
      ["verification events", eventsRes],
      ["risk events", risksRes],
    ] as const) {
      if (res.error) throw new Error(`Couldn't load ${label}: ${res.error.message}`);
    }
    return {
      premises,
      branches: branchesRes.data ?? [],
      rules: rulesRes.data ?? [],
      tags: tagsRes.data ?? [],
      staff: staffRes.data ?? [],
      assignments: assignRes.data ?? [],
      events: eventsRes.data ?? [],
      risks: risksRes.data ?? [],
    };
  });

async function assertBranchInBusiness(db: Awaited<ReturnType<typeof dbAdmin>>, businessId: string, branchId: string) {
  const { data: branch, error } = await db
    .from<{ id: string }>("branches")
    .select("id")
    .eq("id", branchId)
    .eq("business_id", businessId)
    .is("deleted_at", null)
    .is("archived_at", null)
    .maybeSingle();
  if (error || !branch) throw new Error("Selected branch does not belong to this business.");
}

async function assertStaffInBusiness(db: Awaited<ReturnType<typeof dbAdmin>>, businessId: string, staffId: string) {
  const { data: staff, error } = await db
    .from<{ id: string }>("staff_members")
    .select("id")
    .eq("id", staffId)
    .eq("business_id", businessId)
    .is("deleted_at", null)
    .is("archived_at", null)
    .maybeSingle();
  if (error || !staff) throw new Error("Selected employee does not belong to this business.");
}

export const saveAttendanceLocationRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        radiusMeters: z.number().int().min(10).max(5000),
        maxGpsAccuracyM: z.number().int().min(5).max(200),
        maxReadingAgeSec: z.number().int().min(10).max(600),
        requireNfc: z.boolean(),
        requireGps: z.boolean(),
        isFieldZone: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await assertBranchInBusiness(db, data.businessId, data.branchId);
    const { error } = await db.from("attendance_location_rules").upsert({
      branch_id: data.branchId,
      business_id: data.businessId,
      radius_meters: data.radiusMeters,
      max_gps_accuracy_m: data.maxGpsAccuracyM,
      max_reading_age_sec: data.maxReadingAgeSec,
      require_nfc: data.requireNfc,
      require_gps: data.requireGps,
      is_field_zone: data.isFieldZone,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const registerNfcAttendanceTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        label: z.string().trim().min(1).max(80),
        tagKind: z.enum(["sticker", "card", "keychain", "reader"]).default("sticker"),
        tagUid: z.string().trim().min(4).max(64),
        rotationDays: z.number().int().min(1).max(365).default(90),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await assertBranchInBusiness(db, data.businessId, data.branchId);
    const secret = `rgpnfc_${crypto.randomBytes(18).toString("hex")}`;
    const expiresAt = new Date(Date.now() + data.rotationDays * 86_400_000).toISOString();
    const { data: row, error } = await db
      .from<{
        id: string;
        label: string;
        tag_uid: string;
        token_prefix: string;
        expires_at: string;
      }>("attendance_nfc_tags")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        label: data.label,
        tag_kind: data.tagKind,
        tag_uid: data.tagUid.toUpperCase(),
        token_prefix: secret.slice(0, 12),
        token_secret_hash: sha256(secret),
        rotation_days: data.rotationDays,
        expires_at: expiresAt,
        created_by: userId,
      })
      .select("id, label, tag_uid, token_prefix, expires_at")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to register NFC tag.");
    // Secret is returned ONCE at registration for encoding into authorized hardware/app.
    return { ...row, oneTimeProvisionSecret: secret };
  });

export const revokeNfcAttendanceTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, tagId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("attendance_nfc_tags")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", data.tagId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const assignEmployeeBranch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        staffId: uuid,
        branchId: uuid,
        assignmentKind: z
          .enum(["primary", "secondary", "temporary", "field_zone"])
          .default("primary"),
        validUntil: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    await Promise.all([
      assertStaffInBusiness(db, data.businessId, data.staffId),
      assertBranchInBusiness(db, data.businessId, data.branchId),
    ]);
    const { error } = await db.from("employee_location_assignments").upsert(
      {
        business_id: data.businessId,
        staff_id: data.staffId,
        branch_id: data.branchId,
        assignment_kind: data.assignmentKind,
        valid_until: data.validUntil,
      },
      { onConflict: "business_id,staff_id,branch_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const issueAttendanceChallenge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        staffId: uuid.nullable().default(null),
        tokenType: z.enum(["nfc_challenge", "dynamic_qr"]).default("nfc_challenge"),
        ttlSeconds: z.number().int().min(30).max(300).default(90),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.staffId) {
      await requireManagerOrAssignedStaff(context.supabase, data.businessId, data.staffId);
    } else {
      await requireBizManager(context.supabase, data.businessId);
    }
    const db = await dbAdmin();
    await assertBranchInBusiness(db, data.businessId, data.branchId);
    if (data.staffId) await assertStaffInBusiness(db, data.businessId, data.staffId);
    const nonce = crypto.randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + data.ttlSeconds * 1000).toISOString();
    const { data: row, error } = await db
      .from<{ id: string; expires_at: string }>("attendance_tokens")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        staff_id: data.staffId,
        token_type: data.tokenType,
        nonce_hash: sha256(nonce),
        status: "issued",
        expires_at: expiresAt,
      })
      .select("id, expires_at")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to issue challenge.");
    return { tokenId: row.id, nonce, expiresAt: row.expires_at };
  });

export const verifyAndLogAttendance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        staffId: uuid,
        actionKind: z
          .enum(["clock_in", "clock_out", "break_start", "break_end"])
          .default("clock_in"),
        tagUid: z.string().trim().max(64).default(""),
        tagSecret: z.string().max(200).optional(),
        challengeNonce: z.string().trim().max(200).default(""),
        gpsGranted: z.boolean().default(true),
        latitude: z.number().min(-90).max(90).nullable().default(null),
        longitude: z.number().min(-180).max(180).nullable().default(null),
        gpsAccuracyM: z.number().min(0).max(10000).nullable().default(null),
        readingAgeSec: z.number().min(0).max(86400).nullable().default(0),
        mockGpsFlag: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireManagerOrAssignedStaff(context.supabase, data.businessId, data.staffId);
    const db = await dbAdmin();
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();

    const [premises, bizRes, branchRes, ruleRes, assignRes, tagRes, tokRes, prevRes] = await Promise.all([
      loadBusinessSetupPremises(data.businessId),
      db
        .from<{ timezone: string | null }>("businesses")
        .select("timezone")
        .eq("id", data.businessId)
        .maybeSingle(),
      db
        .from<AttendanceBranchRow>("branches")
        .select("id, latitude, longitude, geofence_m")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
      db
        .from<AttendanceLocationRuleRow>("attendance_location_rules")
        .select("*")
        .eq("branch_id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<EmployeeLocationAssignmentRow>("employee_location_assignments")
        .select("*")
        .eq("staff_id", data.staffId)
        .eq("branch_id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      data.tagUid
        ? db
            .from<AttendanceNfcTagDbRow>("attendance_nfc_tags")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("tag_uid", data.tagUid.toUpperCase())
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      data.challengeNonce
        ? db
            .from<{ id: string; status: string; expires_at: string }>("attendance_tokens")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("staff_id", data.staffId)
            .eq("nonce_hash", sha256(data.challengeNonce))
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      db
        .from<{ latitude: number | null; longitude: number | null; occurred_at: string }>(
          "attendance_verification_events",
        )
        .select("latitude, longitude, occurred_at")
        .eq("business_id", data.businessId)
        .eq("staff_id", data.staffId)
        .eq("decision", "accepted")
        .order("occurred_at", { ascending: false })
        .limit(1),
    ]);

    for (const [label, res] of [
      ["business timezone", bizRes],
      ["branch", branchRes],
      ["location rules", ruleRes],
      ["branch assignment", assignRes],
      ["NFC tag", tagRes],
      ["challenge token", tokRes],
      ["previous verification event", prevRes],
    ] as const) {
      if (res.error) throw new Error(`Couldn't load ${label}: ${res.error.message}`);
    }

    const biz = bizRes.data;
    const _branch = branchRes.data;
    const rule = ruleRes.data;
    const assign = assignRes.data;
    const tag = tagRes.data as AttendanceNfcTagDbRow | null;
    const tok = tokRes.data;
    const prev = (prevRes.data ?? [])[0] as
      { latitude: number | null; longitude: number | null; occurred_at: string } | undefined;
    void _branch;

    const suppliedSecret = data.tagSecret?.trim() ?? "";
    if (tag?.token_secret_hash) {
      if (!suppliedSecret || !timingSafeSha256Match(suppliedSecret, tag.token_secret_hash)) {
        const rejectionReason =
          "Attendance rejected: NFC tag provisioning secret verification failed.";
        const { error: verLogErr } = await db.from("attendance_verification_events").insert({
          business_id: data.businessId,
          branch_id: data.branchId,
          staff_id: data.staffId,
          nfc_tag_id: tag.id,
          token_id: null,
          action_kind: data.actionKind,
          verification_method: rule && !rule.require_nfc ? "gps_field_only" : "nfc_and_gps",
          decision: "rejected",
          rejection_reason: rejectionReason,
          distance_meters: null,
          gps_accuracy_m: data.gpsAccuracyM != null ? Math.round(data.gpsAccuracyM) : null,
          nfc_verified: false,
          gps_verified: false,
          latitude: data.latitude,
          longitude: data.longitude,
          risk_flags: ["unregistered_nfc"],
          idempotency_key: `att:${crypto.randomUUID()}`,
        });
        if (verLogErr) {
          throw new Error(`Couldn't record attendance verification audit event: ${verLogErr.message}`);
        }
        const { error: riskLogErr } = await db.from("attendance_risk_events").insert({
          business_id: data.businessId,
          branch_id: data.branchId,
          staff_id: data.staffId,
          flag_type: "unregistered_nfc",
          severity: "high",
          detail: "NFC tag provisioning secret mismatch during verification.",
        });
        if (riskLogErr) {
          throw new Error(`Couldn't record attendance risk event: ${riskLogErr.message}`);
        }
        return {
          decision: "rejected" as const,
          nfcVerified: false,
          gpsVerified: false,
          distanceMeters: null,
          rejectionReason,
          riskFlags: ["unregistered_nfc"],
          attendanceSynced: false,
          attendanceSyncNote: "Not written to attendance ledger (tag secret mismatch).",
        };
      }
    }

    // HARD RULE: Attendance geofencing strictly uses Business Setup Location premises ONLY.
    if (premises.latitude == null || premises.longitude == null) {
      const rejectionReason =
        "Attendance rejected: Business Setup location premises coordinates are not pinned yet. Set them in Business Setup first.";
      const { error: verLogErr } = await db.from("attendance_verification_events").insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        staff_id: data.staffId,
        nfc_tag_id: tag?.id ?? null,
        token_id: null,
        action_kind: data.actionKind,
        verification_method: rule && !rule.require_nfc ? "gps_field_only" : "nfc_and_gps",
        decision: "rejected",
        rejection_reason: rejectionReason,
        distance_meters: null,
        gps_accuracy_m: data.gpsAccuracyM != null ? Math.round(data.gpsAccuracyM) : null,
        nfc_verified: false,
        gps_verified: false,
        latitude: data.latitude,
        longitude: data.longitude,
        risk_flags: [],
        idempotency_key: `att:${crypto.randomUUID()}`,
      });
      if (verLogErr) {
        throw new Error(`Couldn't record attendance verification audit event: ${verLogErr.message}`);
      }
      return {
        decision: "rejected" as const,
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason,
        riskFlags: [] as string[],
        attendanceSynced: false,
        attendanceRecordId: null,
        attendanceSyncNote: "Not written to attendance ledger (Business Setup premises coordinates not configured).",
      };
    }

    const workDate = safeLocalDate(biz?.timezone || "Asia/Kolkata", nowDate);
    const assignmentValidToday =
      !!assign &&
      (!assign.valid_from || assign.valid_from <= workDate) &&
      (!assign.valid_until || assign.valid_until >= workDate);
    const tagStatus: "active" | "revoked" | "expired" | "missing" = !tag
      ? "missing"
      : tag.status === "revoked"
        ? "revoked"
        : tag.expires_at && new Date(tag.expires_at).getTime() <= nowDate.getTime()
          ? "expired"
          : "active";

    const result = verifyAttendancePresence({
      branchLat: premises.latitude,
      branchLng: premises.longitude,
      radiusMeters: premises.radiusMeters,
      maxGpsAccuracyM: Number(rule?.max_gps_accuracy_m ?? 30),
      maxReadingAgeSec: Number(rule?.max_reading_age_sec ?? 120),
      requireNfc: rule ? Boolean(rule.require_nfc) : true,
      requireGps: true,
      branchAssigned: !!assign,
      assignmentValidToday,
      gpsGranted: data.gpsGranted,
      empLat: data.latitude,
      empLng: data.longitude,
      gpsAccuracyM: data.gpsAccuracyM,
      readingAgeSec: data.readingAgeSec,
      mockGpsFlag: data.mockGpsFlag,
      nfcTagRegistered: !!tag,
      nfcTagStatus: tagStatus,
      tokenValid: !!tok && tok.status === "issued",
      tokenExpired: !!tok && new Date(tok.expires_at).getTime() <= nowDate.getTime(),
      tokenAlreadyConsumed: !!tok && tok.status === "consumed",
      prevLat: prev?.latitude != null ? Number(prev.latitude) : null,
      prevLng: prev?.longitude != null ? Number(prev.longitude) : null,
      minutesSincePrevCheckIn: prev
        ? (nowDate.getTime() - new Date(prev.occurred_at).getTime()) / 60_000
        : null,
    });

    // Atomically consume valid challenge token & touch NFC tag last_used_at
    if (tok && result.decision !== "rejected") {
      const consumed = await db
        .from<{ id: string }>("attendance_tokens")
        .update({ status: "consumed", consumed_at: nowIso })
        .eq("id", tok.id)
        .eq("business_id", data.businessId)
        .eq("status", "issued")
        .gt("expires_at", nowIso)
        .select("id")
        .maybeSingle();
      if (consumed.error) throw new Error(`Token verification failed: ${consumed.error.message}`);
      if (!consumed.data) {
        throw new Error("This challenge token expired or was already used. Please tap again.");
      }
    }
    if (tag && result.nfcVerified) {
      const { error: tagTouchErr } = await db
        .from("attendance_nfc_tags")
        .update({ last_used_at: nowIso })
        .eq("id", tag.id)
        .eq("business_id", data.businessId);
      if (tagTouchErr) console.error("[verifyAndLogAttendance] tag touch failed", tagTouchErr.message);
    }

    const { error: verInsErr } = await db.from("attendance_verification_events").insert({
      business_id: data.businessId,
      branch_id: data.branchId,
      staff_id: data.staffId,
      nfc_tag_id: tag?.id ?? null,
      token_id: tok?.id ?? null,
      action_kind: data.actionKind,
      verification_method: rule && !rule.require_nfc ? "gps_field_only" : "nfc_and_gps",
      decision: result.decision,
      rejection_reason: result.rejectionReason,
      distance_meters: result.distanceMeters,
      gps_accuracy_m: data.gpsAccuracyM != null ? Math.round(data.gpsAccuracyM) : null,
      nfc_verified: result.nfcVerified,
      gps_verified: result.gpsVerified,
      latitude: data.latitude,
      longitude: data.longitude,
      risk_flags: result.riskFlags,
      idempotency_key: `att:${crypto.randomUUID()}`,
    });
    if (verInsErr) {
      throw new Error(`Couldn't record attendance verification audit event: ${verInsErr.message}`);
    }

    for (const flag of result.riskFlags) {
      const { error: riskInsErr } = await db.from("attendance_risk_events").insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        staff_id: data.staffId,
        flag_type: flag,
        severity:
          flag === "revoked_nfc" || flag === "replayed_token" || flag === "implausible_travel"
            ? "high"
            : "medium",
        detail: result.rejectionReason || `Flagged during ${data.actionKind}`,
      });
      if (riskInsErr) {
        throw new Error(`Couldn't record attendance risk event: ${riskInsErr.message}`);
      }
    }

    let attendanceSynced = false;
    let attendanceRecordId: string | null = null;
    let attendanceSyncNote = "";

    if (result.decision === "accepted") {
      try {
        if (data.actionKind === "clock_in") {
          const { data: inserted, error: insertErr } = await db
            .from<{ id: string }>("attendance_records")
            .insert({
              business_id: data.businessId,
              staff_id: data.staffId,
              branch_id: data.branchId,
              work_date: workDate,
              check_in_at: nowIso,
              in_lat: data.latitude,
              in_lng: data.longitude,
              in_accuracy_m: data.gpsAccuracyM,
              in_distance_m: result.distanceMeters != null ? Math.round(result.distanceMeters) : null,
              flags: [],
              review_status: "ok",
              review_note: "Verified via Smart NFC + GPS",
              source: "self",
            })
            .select("id")
            .single();
          if (insertErr) {
            const msg = insertErr.message || "";
            attendanceSyncNote =
              insertErr.code === "23505" || /duplicate key|unique/i.test(msg)
                ? "Duplicate clock-in refused by attendance ledger (already clocked in for this date)."
                : `Attendance ledger sync failed: ${msg}`;
          } else {
            attendanceSynced = true;
            attendanceRecordId = inserted?.id ?? null;
            attendanceSyncNote = "Clock-in synced to attendance ledger.";
          }
        } else if (data.actionKind === "clock_out") {
          const { data: openRows, error: findErr } = await db
            .from<{ id: string; check_in_at: string; work_date: string }>("attendance_records")
            .select("id, check_in_at, work_date")
            .eq("business_id", data.businessId)
            .eq("staff_id", data.staffId)
            .is("check_out_at", null)
            .order("check_in_at", { ascending: false })
            .limit(1);
          const openRow = (openRows ?? [])[0];
          if (findErr) {
            attendanceSyncNote = `Attendance ledger lookup failed: ${findErr.message}`;
          } else if (!openRow) {
            attendanceSyncNote = "No open clock-in record found to record clock-out.";
          } else if (new Date(nowIso).getTime() <= new Date(openRow.check_in_at).getTime()) {
            attendanceSyncNote = "Clock-out timestamp must be after clock-in time.";
          } else {
            const { data: closedRow, error: updErr } = await db
              .from("attendance_records")
              .update({
                check_out_at: nowIso,
                out_lat: data.latitude,
                out_lng: data.longitude,
                out_accuracy_m: data.gpsAccuracyM,
                out_distance_m:
                  result.distanceMeters != null ? Math.round(result.distanceMeters) : null,
              })
              .eq("id", openRow.id)
              .eq("business_id", data.businessId)
              .is("check_out_at", null)
              .select("id")
              .maybeSingle();
            if (updErr) {
              attendanceSyncNote = `Attendance ledger clock-out failed: ${updErr.message}`;
            } else if (!closedRow) {
              attendanceSyncNote = "Clock-out was already recorded on another tap.";
            } else {
              attendanceSynced = true;
              attendanceRecordId = openRow.id;
              attendanceSyncNote = "Clock-out synced to attendance ledger.";
            }
          }
        } else {
          // break_start / break_end: attendance_records has no dedicated break columns;
          // append a concise marker on today's record if present and keep exact timeline in verification events.
          const { data: openRows, error: findErr } = await db
            .from<{ id: string; review_note: string | null }>("attendance_records")
            .select("id, review_note")
            .eq("business_id", data.businessId)
            .eq("staff_id", data.staffId)
            .eq("work_date", workDate)
            .limit(1);
          const todayRow = (openRows ?? [])[0];
          if (findErr) {
            attendanceSyncNote = `Attendance ledger lookup failed: ${findErr.message}`;
          } else if (!todayRow) {
            attendanceSyncNote =
              "Break event verified, but no clock-in record exists for today in the attendance ledger.";
          } else {
            const label = data.actionKind === "break_start" ? "Break started" : "Break ended";
            const { error: updErr } = await db
              .from("attendance_records")
              .update({
                review_note: appendAttendanceNote(todayRow.review_note, `${label} ${nowIso.slice(11, 16)}Z`),
              })
              .eq("id", todayRow.id)
              .eq("business_id", data.businessId);
            if (updErr) {
              attendanceSyncNote = `Attendance ledger note update failed: ${updErr.message}`;
            } else {
              attendanceSynced = true;
              attendanceRecordId = todayRow.id;
              attendanceSyncNote = `${label} synced to today's attendance record note.`;
            }
          }
        }
      } catch (e) {
        attendanceSyncNote = `Attendance ledger sync error: ${e instanceof Error ? e.message : "unknown error"}`;
      }
    }

    return {
      ...result,
      attendanceSynced,
      attendanceRecordId,
      attendanceSyncNote,
    };
  });

export const reviewRiskEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ businessId: bizId, eventId: uuid, status: z.enum(["approved", "dismissed"]) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("attendance_risk_events")
      .update({
        review_status: data.status,
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.eventId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
