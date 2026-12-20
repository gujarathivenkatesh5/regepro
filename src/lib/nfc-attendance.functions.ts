// Server functions for Smart NFC Attendance, Location Restriction & Anti-Fraud Verification.
// Secrets/nonces are SHA-256 hashed before storage; never returned in plaintext after creation.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifyAttendancePresence } from "./nfc-attendance-rules";
import { asUntypedDb } from "./untyped-db";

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

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
  ]);
  if (canBiz.data === true || isAdmin.data === true) return userId;
  throw new Error("You don't have permission to manage attendance security for this business.");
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
    const [branchesRes, rulesRes, tagsRes, staffRes, assignRes, eventsRes, risksRes] =
      await Promise.all([
        db
          .from<AttendanceBranchRow>("branches")
          .select("id, name, city, latitude, longitude, geofence_m")
          .eq("business_id", data.businessId)
          .is("deleted_at", null)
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
    return {
      branches: branchesRes.data ?? [],
      rules: rulesRes.data ?? [],
      tags: tagsRes.data ?? [],
      staff: staffRes.data ?? [],
      assignments: assignRes.data ?? [],
      events: eventsRes.data ?? [],
      risks: risksRes.data ?? [],
    };
  });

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
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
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
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const today = new Date().toISOString().slice(0, 10);

    const [branchRes, ruleRes, assignRes, tagRes, tokRes, prevRes] = await Promise.all([
      db
        .from<AttendanceBranchRow>("branches")
        .select("id, latitude, longitude, geofence_m")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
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
            .from<AttendanceNfcTagRow>("attendance_nfc_tags")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("tag_uid", data.tagUid.toUpperCase())
            .maybeSingle()
        : Promise.resolve({ data: null }),
      data.challengeNonce
        ? db
            .from<{ id: string; status: string; expires_at: string }>("attendance_tokens")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("nonce_hash", sha256(data.challengeNonce))
            .maybeSingle()
        : Promise.resolve({ data: null }),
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

    const branch = branchRes.data;
    const rule = ruleRes.data;
    const assign = assignRes.data;
    const tag = tagRes.data;
    const tok = tokRes.data;
    const prev = (prevRes.data ?? [])[0] as
      { latitude: number | null; longitude: number | null; occurred_at: string } | undefined;

    const assignmentValidToday = !!assign && (!assign.valid_until || assign.valid_until >= today);
    const tagStatus: "active" | "revoked" | "expired" | "missing" = !tag
      ? "missing"
      : tag.status === "revoked"
        ? "revoked"
        : tag.expires_at && new Date(tag.expires_at).getTime() <= Date.now()
          ? "expired"
          : "active";

    const result = verifyAttendancePresence({
      branchLat: branch?.latitude != null ? Number(branch.latitude) : null,
      branchLng: branch?.longitude != null ? Number(branch.longitude) : null,
      radiusMeters: Number(rule?.radius_meters ?? branch?.geofence_m ?? 50),
      maxGpsAccuracyM: Number(rule?.max_gps_accuracy_m ?? 30),
      maxReadingAgeSec: Number(rule?.max_reading_age_sec ?? 120),
      requireNfc: rule ? Boolean(rule.require_nfc) : true,
      requireGps: rule ? Boolean(rule.require_gps) : true,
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
      tokenExpired: !!tok && new Date(tok.expires_at).getTime() <= Date.now(),
      tokenAlreadyConsumed: !!tok && tok.status === "consumed",
      prevLat: prev?.latitude != null ? Number(prev.latitude) : null,
      prevLng: prev?.longitude != null ? Number(prev.longitude) : null,
      minutesSincePrevCheckIn: prev
        ? (Date.now() - new Date(prev.occurred_at).getTime()) / 60_000
        : null,
    });

    // Atomically consume valid challenge token & touch NFC tag last_used_at
    if (tok && result.decision !== "rejected") {
      await db
        .from("attendance_tokens")
        .update({ status: "consumed", consumed_at: new Date().toISOString() })
        .eq("id", tok.id);
    }
    if (tag && result.nfcVerified) {
      await db
        .from("attendance_nfc_tags")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", tag.id);
    }

    await db.from("attendance_verification_events").insert({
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

    for (const flag of result.riskFlags) {
      await db.from("attendance_risk_events").insert({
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
    }

    return result;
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
