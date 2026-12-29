// Server functions for Loyalty Counter Live Rotating QR terminals.
// Manager actions require auth + can_manage_business; public display & customer claim
// run strictly through service-role with SHA-256 key lookup, rolling HMAC verification,
// cooldown checks, and unique bucket claim anti-replay index.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOYALTY_KEYS } from "@/lib/loyalty-access";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { asUntypedDb } from "@/lib/untyped-db";
import {
  cleanCounterPhoneKey,
  COUNTER_DISPLAY_KEY_RE,
  parseCounterScanCode,
  timeBucket,
  type CounterDisplayCode,
  type CounterProgramKind,
} from "@/lib/loyalty-counter-qr";
import { reviewChallengeStreak, type ChallengeProgress } from "@/lib/stamppass-rules";
import { decryptSecret, encryptSecret } from "@/lib/ai-crypto";
import { callerCoordsSchema } from "@/lib/premises-geofence";

const ENCRYPTED_KEY_PREFIX = "enc:v1:";

function displayKeySecret(): string {
  const s = (process.env["AI_KEYS_SECRET"] ?? "").trim();
  return s.length >= 32 ? s : "";
}

async function sealDisplayKey(rawKey: string): Promise<string> {
  const secret = displayKeySecret();
  if (!secret) return rawKey;
  const sealed = await encryptSecret(rawKey, secret);
  return `${ENCRYPTED_KEY_PREFIX}${sealed.iv}:${sealed.ciphertext}`;
}

async function unsealDisplayKey(stored: string): Promise<string> {
  if (!stored.startsWith(ENCRYPTED_KEY_PREFIX)) return stored;
  const secret = displayKeySecret();
  if (!secret) throw new Error("Server encryption secret is unavailable to reveal this display link.");
  const rest = stored.slice(ENCRYPTED_KEY_PREFIX.length);
  const sep = rest.indexOf(":");
  if (sep <= 0) throw new Error("Stored counter display link is malformed. Regenerate it.");
  return decryptSecret(rest.slice(sep + 1), rest.slice(0, sep), secret);
}

const bidSchema = z.string().regex(BUSINESS_ID_RE);
const kindSchema = z.enum(["stamp", "spin", "challenge"]);

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function requireManager(
  supabase: unknown,
  userId: string,
  businessId: string,
  perm: string = "loyalty.manage",
) {
  const isWrite = perm !== "loyalty.view";
  const client = supabase as RpcCaller;
  const [adminRes, mgrRes, permRes, loyaltyManageRes, viewAsRes] = await Promise.all([
    client.rpc("has_role", { _user_id: userId, _role: "admin" }),
    client.rpc("can_manage_business", { _business_id: businessId }),
    perm === "loyalty.view"
      ? client.rpc("has_any_business_permission", {
          _business_id: businessId,
          _permissions: [...LOYALTY_KEYS],
        })
      : client.rpc("has_business_permission", { _business_id: businessId, _permission: perm }),
    perm !== "loyalty.manage" && perm !== "loyalty.view"
      ? client.rpc("has_business_permission", {
          _business_id: businessId,
          _permission: "loyalty.manage",
        })
      : Promise.resolve({ data: false, error: null }),
    isWrite
      ? client.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (isWrite && viewAsRes.error) {
    throw new Error(`Couldn't verify View-As status: ${viewAsRes.error.message}`);
  }
  if (isWrite && viewAsRes.data === true && adminRes.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (
    adminRes.data !== true &&
    mgrRes.data !== true &&
    permRes.data !== true &&
    loyaltyManageRes.data !== true
  ) {
    throw new Error("You don't have permission to manage loyalty counters for this business.");
  }
}

async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function signBucket(secret: string, terminalId: string, bucket: number): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${terminalId}:${bucket}`)
    .digest("hex")
    .slice(0, 16);
}

function makeCode(secret: string, terminalId: string, bucket: number): string {
  return `${terminalId}.${bucket}.${signBucket(secret, terminalId, bucket)}`;
}

function makeDisplayKey(): { raw: string; hash: string } {
  const raw = crypto.randomBytes(28).toString("base64url");
  return { raw, hash: sha256Hex(raw) };
}

function makeCardCode(len = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

function localDateAndWeekday(now: Date, timeZone?: string | null): { dateStr: string; weekday: number } {
  const tz = timeZone?.trim() || "Asia/Kolkata";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const dateStr = `${get("year")}-${get("month")}-${get("day")}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return { dateStr, weekday: new Date(`${dateStr}T00:00:00.000Z`).getUTCDay() };
    }
  } catch {
    // Fall back to UTC on invalid timezone identifier.
  }
  const dateStr = now.toISOString().slice(0, 10);
  return { dateStr, weekday: now.getUTCDay() };
}

function isUniqueViolation(err: { code?: string; message?: string } | null | undefined): boolean {
  return err?.code === "23505" || (err?.message ?? "").toLowerCase().includes("duplicate key");
}

function isBusinessOpen(
  biz: { deleted_at?: string | null; account_status?: string | null } | null | undefined,
): boolean {
  if (!biz) return false;
  if (biz.deleted_at) return false;
  const status = (biz.account_status ?? "").toLowerCase();
  return status !== "suspended" && status !== "archived" && status !== "inactive";
}

async function insertCardWithUniqueCode(
  db: ReturnType<typeof asUntypedDb>,
  table: "loyalty_cards" | "loyalty_spin_cards" | "loyalty_challenge_cards",
  payload: Record<string, unknown>,
  selectCols: string,
  maxAttempts = 6,
): Promise<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }> {
  let lastError: { code?: string; message: string } | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const code = makeCardCode();
    const res = await db
      .from(table)
      .insert({ ...payload, code })
      .select(selectCols)
      .single();
    if (!res.error && res.data) {
      return { data: res.data as unknown as Record<string, unknown>, error: null };
    }
    lastError = res.error;
    const msg = (res.error?.message ?? "").toLowerCase();
    // Only retry code collisions; surface phone_key or other constraint failures.
    if (isUniqueViolation(res.error) && (msg.includes("code") || !msg.includes("phone"))) {
      continue;
    }
    return { data: null, error: res.error };
  }
  return { data: null, error: lastError ?? { message: "Could not allocate a unique card code." } };
}

export type LoyaltyCounterTerminal = {
  id: string;
  business_id: string;
  branch_id: string | null;
  name: string;
  program_kind: CounterProgramKind;
  program_id: string | null;
  rotation_seconds: number;
  cooldown_hours: number;
  is_active: boolean;
  archived_at: string | null;
  last_seen_at: string | null;
  created_at: string;
};

export type LoyaltyCounterDisplay = {
  active: boolean;
  business: string;
  location: string;
  counterName: string;
  programKind: CounterProgramKind;
  programLabel: string;
  rotationSeconds: number;
  cooldownHours: number;
  timezone: string;
  serverMs: number;
  codes: CounterDisplayCode[];
};

export const listLoyaltyCounters = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bidSchema }).parse(d))
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, context.userId, data.businessId, "loyalty.view");
    const db = await adminDb();
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();

    const [terminals, branches, stampProgs, spinProgs, challengeProgs, accepted, rejected] =
      await Promise.all([
        db
          .from("loyalty_counter_terminals")
          .select(
            "id, business_id, branch_id, name, program_kind, program_id, rotation_seconds, cooldown_hours, is_active, archived_at, last_seen_at, created_at",
          )
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false })
          .limit(100),
        db
          .from("branches")
          .select("id, name, display_name")
          .eq("business_id", data.businessId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position"),
        db
          .from("loyalty_programs")
          .select("id, name, active")
          .eq("business_id", data.businessId)
          .eq("card_type", "stamp")
          .is("archived_at", null)
          .order("created_at", { ascending: false }),
        db
          .from("loyalty_spin_programs")
          .select("id, name, active")
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false }),
        db
          .from("loyalty_challenge_programs")
          .select("id, name, active")
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false }),
        db
          .from("loyalty_counter_scans")
          .select("id", { count: "exact", head: true })
          .eq("business_id", data.businessId)
          .eq("outcome", "accepted")
          .gte("created_at", since),
        db
          .from("loyalty_counter_scans")
          .select("id", { count: "exact", head: true })
          .eq("business_id", data.businessId)
          .neq("outcome", "accepted")
          .gte("created_at", since),
      ]);

    if (terminals.error) throw new Error(terminals.error.message);
    if (branches.error) throw new Error(branches.error.message);
    if (stampProgs.error) throw new Error(stampProgs.error.message);
    if (spinProgs.error) throw new Error(spinProgs.error.message);
    if (challengeProgs.error) throw new Error(challengeProgs.error.message);
    if (accepted.error) throw new Error(accepted.error.message);
    if (rejected.error) throw new Error(rejected.error.message);

    return {
      terminals: (terminals.data ?? []) as LoyaltyCounterTerminal[],
      branches: (branches.data ?? []) as { id: string; name: string; display_name: string | null }[],
      stampPrograms: ((stampProgs.data ?? []) as { id: string; name: string; active?: boolean }[]).map((p) => ({
        id: p.id,
        label: p.active === false ? `${p.name} (paused)` : p.name,
      })),
      spinPrograms: ((spinProgs.data ?? []) as { id: string; name: string; active?: boolean }[]).map((p) => ({
        id: p.id,
        label: p.active === false ? `${p.name} (paused)` : p.name,
      })),
      challengePrograms: ((challengeProgs.data ?? []) as { id: string; name: string; active?: boolean }[]).map(
        (p) => ({ id: p.id, label: p.active === false ? `${p.name} (paused)` : p.name }),
      ),
      accepted7d: accepted.count ?? 0,
      rejected7d: rejected.count ?? 0,
    };
  });

export const saveLoyaltyCounter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bidSchema,
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(80),
        branchId: z.string().uuid().nullable().default(null),
        programKind: kindSchema.default("stamp"),
        programId: z.string().uuid().nullable().default(null),
        rotationSeconds: z.union([z.literal(15), z.literal(30), z.literal(60)]).default(30),
        cooldownHours: z.number().int().min(0).max(168).default(6),
        isActive: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, context.userId, data.businessId);
    const db = await adminDb();
    if (data.branchId) {
      const { data: br, error: brErr } = await db
        .from("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (brErr) throw new Error(brErr.message);
      if (!br) throw new Error("Selected branch does not belong to this business.");
    }
    if (data.programId) {
      const progTable =
        data.programKind === "stamp"
          ? "loyalty_programs"
          : data.programKind === "spin"
            ? "loyalty_spin_programs"
            : "loyalty_challenge_programs";
      let pq = db
        .from(progTable)
        .select("id")
        .eq("id", data.programId)
        .eq("business_id", data.businessId);
      if (data.programKind === "stamp") {
        pq = pq.eq("card_type", "stamp").is("archived_at", null);
      }
      const { data: pr, error: prErr } = await pq.maybeSingle();
      if (prErr) throw new Error(prErr.message);
      if (!pr) throw new Error("Selected loyalty program does not belong to this business.");
    }
    const basePatch = {
      name: data.name,
      branch_id: data.branchId,
      program_kind: data.programKind,
      program_id: data.programId,
      rotation_seconds: data.rotationSeconds,
      cooldown_hours: data.cooldownHours,
      is_active: data.isActive,
      updated_at: new Date().toISOString(),
    };

    if (data.id) {
      const { data: updated, error } = await db
        .from("loyalty_counter_terminals")
        .update(basePatch)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("id")
        .maybeSingle();
      if (error) {
        console.error("[saveLoyaltyCounter] update failed", error);
        throw new Error("Could not update counter terminal. Please try again.");
      }
      if (!updated) throw new Error("Counter terminal not found for this business.");
      return { id: data.id };
    }

    const dk = makeDisplayKey();
    const sealedDisplayKey = await sealDisplayKey(dk.raw);
    const { data: inserted, error } = await db
      .from("loyalty_counter_terminals")
      .insert({
        ...basePatch,
        business_id: data.businessId,
        display_key: sealedDisplayKey,
        display_key_hash: dk.hash,
      })
      .select("id")
      .single();
    if (error || !inserted) {
      console.error("[saveLoyaltyCounter] insert failed", error);
      throw new Error("Could not create counter terminal.");
    }
    return { id: (inserted as { id: string }).id };
  });

export const loyaltyCounterAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bidSchema,
        id: z.string().uuid(),
        action: z.enum(["link", "regenerate", "archive", "restore"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireManager(
      context.supabase,
      context.userId,
      data.businessId,
      "loyalty.manage",
    );
    const db = await adminDb();

    if (data.action === "link") {
      const { data: row, error } = await db
        .from("loyalty_counter_terminals")
        .select("display_key")
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (error || !row) throw new Error("Counter terminal not found.");
      const rawKey = await unsealDisplayKey((row as { display_key: string }).display_key);
      return { key: rawKey };
    }

    if (data.action === "regenerate") {
      const dk = makeDisplayKey();
      const sealedDisplayKey = await sealDisplayKey(dk.raw);
      const { error } = await db
        .from("loyalty_counter_terminals")
        .update({
          display_key: sealedDisplayKey,
          display_key_hash: dk.hash,
          signing_secret: crypto.randomBytes(32).toString("hex"),
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id)
        .eq("business_id", data.businessId);
      if (error) {
        console.error("[loyaltyCounterAction] regenerate failed", error);
        throw new Error("Could not regenerate counter link. Please try again.");
      }
      return { key: dk.raw };
    }

    const patch =
      data.action === "archive"
        ? { archived_at: new Date().toISOString(), is_active: false, updated_at: new Date().toISOString() }
        : { archived_at: null, updated_at: new Date().toISOString() };
    const { error } = await db
      .from("loyalty_counter_terminals")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) {
      console.error("[loyaltyCounterAction] status update failed", error);
      throw new Error("Could not update counter terminal status. Please try again.");
    }
    return { key: null };
  });

async function resolveProgramLabel(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  kind: CounterProgramKind,
  programId: string | null,
): Promise<{ id: string | null; label: string }> {
  if (kind === "stamp") {
    let q = db
      .from("loyalty_programs")
      .select("id, name")
      .eq("business_id", businessId)
      .eq("card_type", "stamp")
      .eq("active", true)
      .is("archived_at", null);
    if (programId) q = q.eq("id", programId);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) {
      console.error("[resolveProgramLabel] stamp lookup failed", error);
      throw new Error("Could not load loyalty program.");
    }
    const row = data as { id: string; name: string } | null;
    return { id: row?.id ?? null, label: row?.name ?? "Stamp card" };
  }
  const table = kind === "spin" ? "loyalty_spin_programs" : "loyalty_challenge_programs";
  let q = db.from(table).select("id, name").eq("business_id", businessId).eq("active", true);
  if (programId) q = q.eq("id", programId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error("[resolveProgramLabel] program lookup failed", error);
    throw new Error("Could not load loyalty program.");
  }
  const row = data as { id: string; name: string } | null;
  return {
    id: row?.id ?? null,
    label: row?.name ?? (kind === "spin" ? "Spin-to-Win" : "Challenge streak"),
  };
}

/** Public kiosk endpoint — never returns signing_secret or display_key. */
export const getLoyaltyCounterDisplay = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ key: z.string().max(100) }).parse(d))
  .handler(async ({ data }): Promise<LoyaltyCounterDisplay | null> => {
    if (!COUNTER_DISPLAY_KEY_RE.test(data.key)) return null;
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = sha256Hex(`counter-display:${ip}`);
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "counter-display",
      _limit: 120,
      _minutes: 10,
    });
    if (allowed.error) {
      console.error("[getLoyaltyCounterDisplay] rate limit error", allowed.error);
      throw new Error("Counter display is temporarily unavailable. Please try again.");
    }
    if (!allowed.data) throw new Error("Too many display requests. Please wait a moment.");
    const db = await adminDb();
    const { data: row, error: rowErr } = await db
      .from("loyalty_counter_terminals")
      .select(
        "id, business_id, branch_id, name, program_kind, program_id, signing_secret, rotation_seconds, cooldown_hours, is_active, archived_at",
      )
      .eq("display_key_hash", sha256Hex(data.key))
      .is("archived_at", null)
      .maybeSingle();
    if (rowErr) {
      console.error("[getLoyaltyCounterDisplay] terminal lookup failed", rowErr.message);
      throw new Error("Counter display is temporarily unavailable. Please try again.");
    }
    if (!row) return null;

    const t = row as {
      id: string;
      business_id: string;
      branch_id: string | null;
      name: string;
      program_kind: CounterProgramKind;
      program_id: string | null;
      signing_secret: string;
      rotation_seconds: number;
      cooldown_hours: number;
      is_active: boolean;
    };

    const [bizRes, branchRes, prog] = await Promise.all([
      db
        .from("businesses")
        .select("name, timezone, deleted_at, account_status")
        .eq("id", t.business_id)
        .maybeSingle(),
      t.branch_id
        ? db
            .from("branches")
            .select("name, display_name")
            .eq("id", t.branch_id)
            .eq("business_id", t.business_id)
            .is("deleted_at", null)
            .is("archived_at", null)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      resolveProgramLabel(db, t.business_id, t.program_kind, t.program_id),
    ]);

    if (bizRes.error) {
      console.error("[getLoyaltyCounterDisplay] business lookup failed", bizRes.error.message);
      throw new Error("Counter display is temporarily unavailable. Please try again.");
    }
    if (branchRes.error) {
      console.error("[getLoyaltyCounterDisplay] branch lookup failed", branchRes.error.message);
    }

    const biz = bizRes.data as {
      name?: string;
      timezone?: string;
      deleted_at?: string | null;
      account_status?: string | null;
    } | null;
    if (!isBusinessOpen(biz)) return null;

    const { error: seenErr } = await db
      .from("loyalty_counter_terminals")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", t.id);
    if (seenErr) console.error("[getLoyaltyCounterDisplay] last_seen_at update failed", seenErr.message);

    const serverMs = Date.now();
    const stepMs = t.rotation_seconds * 1000;
    const currentBucket = timeBucket(serverMs, t.rotation_seconds);
    const codes: CounterDisplayCode[] = t.is_active
      ? [0, 1, 2, 3].map((i) => {
          const b = currentBucket + i;
          return {
            code: makeCode(t.signing_secret, t.id, b),
            startsAt: b * stepMs,
            endsAt: (b + 1) * stepMs,
          };
        })
      : [];

    const br = branchRes.data as { name?: string; display_name?: string | null } | null;
    return {
      active: t.is_active,
      business: biz?.name ?? "Loyalty Counter",
      location: br ? br.display_name?.trim() || br.name || "" : "",
      counterName: t.name,
      programKind: t.program_kind,
      programLabel: prog.label,
      rotationSeconds: t.rotation_seconds,
      cooldownHours: t.cooldown_hours,
      timezone: biz?.timezone || "Asia/Kolkata",
      serverMs,
      codes,
    };
  });

/** Public customer claim endpoint after scanning a rotating counter QR code. */
export const claimLoyaltyCounterQr = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code: z.string().min(10).max(160),
        phone: z.string().trim().min(6).max(30),
        name: z.string().trim().max(80).default(""),
        coords: callerCoordsSchema.nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = sha256Hex(`counter-claim:${ip}`);
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "counter-claim",
      _limit: 30,
      _minutes: 10,
    });
    if (allowed.error) {
      console.error("[claimLoyaltyCounterQr] rate limit error", allowed.error);
      throw new Error("Loyalty check-in is temporarily unavailable. Please try again.");
    }
    if (!allowed.data) throw new Error("Too many check-in attempts. Please wait a few minutes.");

    const parsed = parseCounterScanCode(data.code);
    if (!parsed) {
      throw new Error("This QR code is invalid. Please scan the live screen again.");
    }
    const phoneKey = cleanCounterPhoneKey(data.phone);
    if (phoneKey.length < 6) {
      throw new Error("Enter a valid mobile number.");
    }

    const db = await adminDb();
    const { data: row, error: termErr } = await db
      .from("loyalty_counter_terminals")
      .select(
        "id, business_id, branch_id, name, program_kind, program_id, signing_secret, rotation_seconds, cooldown_hours, is_active, archived_at",
      )
      .eq("id", parsed.terminalId)
      .maybeSingle();
    if (termErr) {
      console.error("[claimLoyaltyCounterQr] terminal lookup failed", termErr.message);
      throw new Error("Loyalty check-in is temporarily unavailable. Please try again.");
    }
    if (!row) throw new Error("Counter terminal not found.");

    const t = row as {
      id: string;
      business_id: string;
      branch_id: string | null;
      name: string;
      program_kind: CounterProgramKind;
      program_id: string | null;
      signing_secret: string;
      rotation_seconds: number;
      cooldown_hours: number;
      is_active: boolean;
      archived_at: string | null;
    };

    const logScan = async (
      outcome: "accepted" | "rejected" | "duplicate",
      reason: string,
      resolvedProgramId: string | null = t.program_id,
    ) => {
      const { error: logErr } = await db.from("loyalty_counter_scans").insert({
        terminal_id: t.id,
        business_id: t.business_id,
        branch_id: t.branch_id,
        phone_key: phoneKey,
        customer_name: data.name.trim() || `Guest ${phoneKey.slice(-4)}`,
        program_kind: t.program_kind,
        program_id: resolvedProgramId,
        token_bucket: parsed.bucket,
        outcome,
        reason,
      });
      if (logErr) console.error("[claimLoyaltyCounterQr] scan log failed", logErr.message);
    };

    const recordCounterVisit = async (opts: {
      customerId: string | null;
      customerName: string;
      loyaltyRef: string;
      notes: string;
    }) => {
      const { error: visitErr } = await db.from("customer_visits").insert({
        business_id: t.business_id,
        branch_id: t.branch_id,
        customer_id: opts.customerId,
        customer_name: opts.customerName.slice(0, 100),
        verification_method: "customer_qr",
        loyalty_ref: opts.loyaltyRef.slice(0, 80),
        notes: opts.notes.slice(0, 240),
        visited_at: new Date().toISOString(),
      });
      if (visitErr) console.error("[claimLoyaltyCounterQr] customer_visits insert failed", visitErr.message);
    };

    if (t.archived_at || !t.is_active) {
      await logScan("rejected", "terminal_inactive");
      throw new Error("This loyalty counter is currently paused.");
    }

    const { data: bizRow, error: bizErr } = await db
      .from("businesses")
      .select("name, timezone, deleted_at, account_status")
      .eq("id", t.business_id)
      .maybeSingle();
    if (bizErr) {
      console.error("[claimLoyaltyCounterQr] business lookup failed", bizErr.message);
      throw new Error("Loyalty check-in is temporarily unavailable. Please try again.");
    }
    const biz = bizRow as {
      name?: string;
      timezone?: string;
      deleted_at?: string | null;
      account_status?: string | null;
    } | null;
    if (!isBusinessOpen(biz)) {
      await logScan("rejected", "business_inactive");
      throw new Error("This loyalty counter is currently unavailable.");
    }

    const nowBucket = timeBucket(Date.now(), t.rotation_seconds);
    if (parsed.bucket > nowBucket || nowBucket - parsed.bucket > 1) {
      await logScan("rejected", "expired_qr");
      throw new Error("This QR code expired. Scan the fresh code on the counter screen.");
    }

    const expected = Buffer.from(signBucket(t.signing_secret, t.id, parsed.bucket), "utf8");
    const provided = Buffer.from(parsed.sig, "utf8");
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      await logScan("rejected", "invalid_signature");
      throw new Error("Invalid QR signature. Please scan directly from the counter screen.");
    }

    if (t.cooldown_hours > 0) {
      const since = new Date(Date.now() - t.cooldown_hours * 3_600_000).toISOString();
      const { data: recent, error: recentErr } = await db
        .from("loyalty_counter_scans")
        .select("id")
        .eq("terminal_id", t.id)
        .eq("phone_key", phoneKey)
        .eq("outcome", "accepted")
        .gte("created_at", since)
        .limit(1)
        .maybeSingle();
      if (recentErr) {
        console.error("[claimLoyaltyCounterQr] cooldown check failed", recentErr);
        throw new Error("Could not verify check-in cooldown. Please try again.");
      }
      if (recent) {
        await logScan("duplicate", `cooldown_${t.cooldown_hours}h`);
        throw new Error(
          `You already checked in here recently. Please try again after ${t.cooldown_hours} hour(s).`,
        );
      }
    }

    const prog = await resolveProgramLabel(db, t.business_id, t.program_kind, t.program_id);
    if (!prog.id) {
      await logScan("rejected", "no_active_program");
      throw new Error("No active loyalty program is linked to this counter yet.");
    }

    try {
      const { requireCallerWithinBusinessPremises } = await import("@/lib/premises-geofence.server");
      await requireCallerWithinBusinessPremises({
        businessId: t.business_id,
        feature: "loyalty",
        coords: data.coords,
      });
    } catch (err) {
      await logScan("rejected", "outside_business_premises", prog.id);
      throw err;
    }

    const customerName = data.name.trim() || `Guest ${phoneKey.slice(-4)}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const localDay = localDateAndWeekday(now, biz?.timezone);

    // Reserve the accepted scan row atomically BEFORE mutating any card to eliminate TOCTOU races.
    const reserveAcceptedScan = async (reason: string) => {
      const res = await db
        .from("loyalty_counter_scans")
        .insert({
          terminal_id: t.id,
          business_id: t.business_id,
          branch_id: t.branch_id,
          phone_key: phoneKey,
          customer_name: customerName,
          program_kind: t.program_kind,
          program_id: prog.id,
          token_bucket: parsed.bucket,
          outcome: "accepted",
          reason,
        })
        .select("id")
        .single();
      if (res.error) {
        if (isUniqueViolation(res.error)) return { conflict: true as const, id: null };
        console.error("[claimLoyaltyCounterQr] reserve scan failed", res.error);
        throw new Error("Could not record check-in. Please try again.");
      }
      const reservedId = (res.data as { id?: string } | null)?.id ?? null;
      // Post-insert cooldown re-check catches concurrent claims in adjacent time buckets.
      if (t.cooldown_hours > 0 && reservedId) {
        const since = new Date(Date.now() - t.cooldown_hours * 3_600_000).toISOString();
        const { data: dupRow, error: dupErr } = await db
          .from("loyalty_counter_scans")
          .select("id")
          .eq("terminal_id", t.id)
          .eq("phone_key", phoneKey)
          .eq("outcome", "accepted")
          .neq("id", reservedId)
          .gte("created_at", since)
          .limit(1)
          .maybeSingle();
        if (dupErr || dupRow) {
          await db.from("loyalty_counter_scans").delete().eq("id", reservedId);
          if (dupErr) throw new Error("Could not verify check-in cooldown. Please try again.");
          return { conflict: true as const, id: null };
        }
      }
      return { conflict: false as const, id: reservedId };
    };

    const rollbackAcceptedScan = async (scanId: string | null) => {
      if (scanId) {
        await db.from("loyalty_counter_scans").delete().eq("id", scanId);
      } else {
        await db
          .from("loyalty_counter_scans")
          .delete()
          .eq("terminal_id", t.id)
          .eq("phone_key", phoneKey)
          .eq("token_bucket", parsed.bucket)
          .eq("outcome", "accepted");
      }
    };

    const finalizeScanReason = async (scanId: string | null, reason: string) => {
      if (!scanId) return;
      await db.from("loyalty_counter_scans").update({ reason }).eq("id", scanId);
    };

    if (t.program_kind === "stamp") {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const limitsRes = await supabaseAdmin.rpc("loyalty_limits_for", {
        _business_id: t.business_id,
      });
      if (limitsRes.error) {
        console.error("[claimLoyaltyCounterQr] limits check failed", limitsRes.error.message);
        throw new Error("Could not verify loyalty plan limits. Please try again.");
      }
      const limits = limitsRes.data as {
        stamp_cards_disabled?: boolean;
        stamp_cards_enabled?: boolean;
        max_stamps_required?: number;
        max_stamps_per_action?: number;
        referrals_enabled?: boolean;
        max_friend_bonus?: number;
        max_referrer_bonus?: number;
        referral_valid_days?: number;
      } | null;
      if (limits?.stamp_cards_disabled === true || limits?.stamp_cards_enabled === false) {
        await logScan("rejected", "stamp_cards_disabled", prog.id);
        throw new Error("Stamp cards are currently paused for this business.");
      }

      const [{ data: pRow, error: pErr }, { data: enhRow, error: enhErr }] = await Promise.all([
        db
          .from("loyalty_programs")
          .select("id, name, stamps_required, reward, referral_enabled, referrer_bonus_stamps, friend_bonus_stamps")
          .eq("id", prog.id)
          .maybeSingle(),
        db
          .from("loyalty_card_enhancements")
          .select("double_days, welcome_bonus")
          .eq("program_id", prog.id)
          .eq("business_id", t.business_id)
          .maybeSingle(),
      ]);
      if (pErr) {
        console.error("[claimLoyaltyCounterQr] stamp program lookup failed", pErr);
        throw new Error("Could not load loyalty program. Please try again.");
      }
      if (enhErr) {
        console.error("[claimLoyaltyCounterQr] stamp enhancements lookup failed", enhErr.message);
      }
      const pMeta = pRow as {
        stamps_required?: number;
        referral_enabled?: boolean;
        referrer_bonus_stamps?: number;
        friend_bonus_stamps?: number;
      } | null;
      const required = Math.max(1, Number(pMeta?.stamps_required ?? 10));
      const maxStampsRequired = Number(limits?.max_stamps_required ?? 50);
      if (required > maxStampsRequired) {
        await logScan("rejected", "loyalty_stamps_required_limit", prog.id);
        throw new Error("This stamp card exceeds the platform's stamps limit right now.");
      }
      const maxStampsPerAction = Math.max(1, Number(limits?.max_stamps_per_action ?? 10));
      const enh = enhRow as { double_days?: number[] | null; welcome_bonus?: number | null } | null;
      const doubled =
        Array.isArray(enh?.double_days) && enh.double_days.includes(localDay.weekday);
      const stampDelta = Math.min(maxStampsPerAction, doubled ? 2 : 1);
      const rawWelcomeBonus = Math.max(0, Number(enh?.welcome_bonus ?? 0));
      const welcomeBonus = Math.min(Math.max(0, maxStampsPerAction - stampDelta), rawWelcomeBonus);
      const { data: matchedCustomer, error: mcErr } = await db
        .from("customers")
        .select("id")
        .eq("business_id", t.business_id)
        .eq("phone_key", phoneKey)
        .limit(1)
        .maybeSingle();
      if (mcErr) console.error("[claimLoyaltyCounterQr] customer match failed", mcErr.message);
      const matchedCustomerId = (matchedCustomer as { id?: string } | null)?.id ?? null;

      const { data: existing, error: exErr } = await db
        .from("loyalty_cards")
        .select("id, code, stamps, total_stamps, rewards_available, customer_id, frozen_at")
        .eq("program_id", prog.id)
        .eq("phone_key", phoneKey)
        .maybeSingle();
      if (exErr) {
        console.error("[claimLoyaltyCounterQr] stamp card lookup failed", exErr);
        throw new Error("Could not load loyalty card. Please try again.");
      }

      const card = existing as {
        id: string;
        code: string;
        stamps: number;
        total_stamps: number;
        rewards_available: number;
        customer_id: string | null;
        frozen_at: string | null;
      } | null;

      if (card?.frozen_at) {
        await logScan("rejected", "card_frozen", prog.id);
        throw new Error("This card is currently on hold. Please speak with the counter staff.");
      }

      const reserved = await reserveAcceptedScan("stamp_pending");
      if (reserved.conflict) {
        return { ok: false as const, reason: "already_claimed" as const };
      }

      let code = card?.code ?? "";
      let cardId = card?.id ?? "";
      const beforeRewards = card?.rewards_available ?? 0;
      const addedTotal = card ? stampDelta : stampDelta + welcomeBonus;
      let newStamps = (card?.stamps ?? 0) + addedTotal;
      const newTotal = (card?.total_stamps ?? 0) + addedTotal;
      let newRewards = beforeRewards;
      let rewardsGained = 0;
      while (newStamps >= required) {
        newStamps -= required;
        newRewards += 1;
        rewardsGained += 1;
      }
      const rewardUnlocked = rewardsGained > 0;

      try {
        if (card) {
          const { data: updated, error } = await db
            .from("loyalty_cards")
            .update({
              stamps: newStamps,
              total_stamps: newTotal,
              rewards_available: newRewards,
              last_stamp_at: nowIso,
              ...(data.name.trim() ? { name: data.name.trim() } : {}),
              ...(!card.customer_id && matchedCustomerId ? { customer_id: matchedCustomerId } : {}),
            })
            .eq("id", card.id)
            .eq("business_id", t.business_id)
            .eq("total_stamps", card.total_stamps)
            .is("frozen_at", null)
            .select("id")
            .maybeSingle();
          if (error) {
            console.error("[claimLoyaltyCounterQr] stamp card update failed", error);
            throw new Error("Could not update stamp card. Please try again.");
          }
          if (!updated) throw new Error("Card balance changed during check-in. Please scan again.");
        } else {
          const { data: created, error } = await insertCardWithUniqueCode(
            db,
            "loyalty_cards",
            {
              business_id: t.business_id,
              program_id: prog.id,
              name: customerName,
              phone: data.phone,
              phone_key: phoneKey,
              stamps: newStamps,
              total_stamps: newTotal,
              rewards_available: newRewards,
              last_stamp_at: nowIso,
              ...(matchedCustomerId ? { customer_id: matchedCustomerId } : {}),
            },
            "id, code",
          );
          if (error || !created) {
            console.error("[claimLoyaltyCounterQr] stamp card create failed", error);
            throw new Error("Could not create stamp card. Please try again.");
          }
          cardId = String(created["id"]);
          code = String(created["code"]);
        }
      } catch (err) {
        await rollbackAcceptedScan(reserved.id);
        throw err;
      }

      if (cardId) {
        if (!card) {
          const { error: enrollEvErr } = await db.from("loyalty_card_events").insert({
            business_id: t.business_id,
            card_id: cardId,
            kind: "enroll",
            amount: 0,
            note: `Counter QR: ${t.name}`,
          });
          if (enrollEvErr) console.error("[claimLoyaltyCounterQr] enroll event failed", enrollEvErr.message);
        }
        const { error: ev1Err } = await db.from("loyalty_card_events").insert({
          business_id: t.business_id,
          card_id: cardId,
          kind: "stamp",
          amount: addedTotal,
          note: doubled
            ? `Double-day Counter QR: ${t.name}`
            : !card && welcomeBonus > 0
              ? `Counter QR (+${welcomeBonus} welcome bonus): ${t.name}`
              : `Counter QR: ${t.name}`,
        });
        if (ev1Err) console.error("[claimLoyaltyCounterQr] stamp event failed", ev1Err.message);
        if (rewardUnlocked) {
          const { error: ev2Err } = await db.from("loyalty_card_events").insert({
            business_id: t.business_id,
            card_id: cardId,
            kind: "reward",
            amount: rewardsGained,
            note: `Reward unlocked via Counter QR: ${t.name}`,
          });
          if (ev2Err) console.error("[claimLoyaltyCounterQr] reward event failed", ev2Err.message);
        }

        // Award pending loyalty_referrals bonuses on friend's first visit (matching loyalty_stamp rules).
        try {
          const { data: refRow } = await db
            .from("loyalty_referrals")
            .select("id, referrer_card_id, created_at")
            .eq("referred_card_id", cardId)
            .eq("status", "pending")
            .maybeSingle();
          const ref = refRow as { id: string; referrer_card_id: string; created_at: string } | null;
          if (ref) {
            const validDays = Math.max(1, Number(limits?.referral_valid_days ?? 90));
            const expiredRef = Date.now() - Date.parse(ref.created_at) > validDays * 86_400_000;
            if (expiredRef) {
              await db
                .from("loyalty_referrals")
                .update({ status: "expired" })
                .eq("id", ref.id)
                .eq("status", "pending");
            } else if (!pMeta?.referral_enabled || limits?.referrals_enabled === false) {
              await db
                .from("loyalty_referrals")
                .update({ status: "rejected", reject_reason: "referrals_off" })
                .eq("id", ref.id)
                .eq("status", "pending");
            } else {
              const { data: claimedRef } = await db
                .from("loyalty_referrals")
                .update({ status: "rewarded", rewarded_at: nowIso })
                .eq("id", ref.id)
                .eq("status", "pending")
                .select("id")
                .maybeSingle();
              if (claimedRef) {
                const maxFriend = Number(limits?.max_friend_bonus ?? 10);
                const maxReferrer = Number(limits?.max_referrer_bonus ?? 10);
                const fbTarget = Math.min(Math.max(0, Number(pMeta?.friend_bonus_stamps ?? 0)), maxFriend);
                const rbTarget = Math.min(Math.max(0, Number(pMeta?.referrer_bonus_stamps ?? 0)), maxReferrer);
                const [fbRes, rbRes] = await Promise.all([
                  fbTarget > 0
                    ? supabaseAdmin.rpc("loyalty_bonus_stamps", {
                        _card_id: cardId,
                        _n: fbTarget,
                        _note: "Welcome bonus for joining through a friend",
                      })
                    : Promise.resolve({ data: 0, error: null }),
                  rbTarget > 0
                    ? supabaseAdmin.rpc("loyalty_bonus_stamps", {
                        _card_id: ref.referrer_card_id,
                        _n: rbTarget,
                        _note: "Thanks for sharing with a friend",
                      })
                    : Promise.resolve({ data: 0, error: null }),
                ]);
                const fb = fbRes.error ? 0 : Number(fbRes.data ?? 0);
                const rb = rbRes.error ? 0 : Number(rbRes.data ?? 0);
                await db
                  .from("loyalty_referrals")
                  .update({ referrer_bonus: rb, friend_bonus: fb })
                  .eq("id", ref.id);
                const { data: latestCard } = await db
                  .from("loyalty_cards")
                  .select("stamps, rewards_available")
                  .eq("id", cardId)
                  .maybeSingle();
                if (latestCard) {
                  const lc = latestCard as { stamps?: number; rewards_available?: number };
                  if (typeof lc.stamps === "number") newStamps = lc.stamps;
                  if (typeof lc.rewards_available === "number") newRewards = lc.rewards_available;
                }
              }
            }
          }
        } catch (refErr) {
          console.error("[claimLoyaltyCounterQr] referral bonus error", refErr instanceof Error ? refErr.message : refErr);
        }

        // Best-effort wallet push (Apple APNs + Google if queued).
        void (async () => {
          try {
            const { pushAppleCardUpdates, syncGoogleCard } = await import("./wallet.server");
            const { googleConfig } = await import("./wallet-config.server");
            const g = googleConfig();
            if (g) await syncGoogleCard(supabaseAdmin as never, g, cardId).catch(() => undefined);
            await pushAppleCardUpdates(supabaseAdmin as never, cardId).catch(() => undefined);
          } catch {
            // Best-effort only.
          }
        })();
      }

      await recordCounterVisit({
        customerId: card?.customer_id ?? matchedCustomerId,
        customerName,
        loyaltyRef: code || cardId,
        notes: `Stamp QR check-in (${t.name})${doubled ? " · Double day" : ""}`,
      });
      await finalizeScanReason(
        reserved.id,
        rewardUnlocked ? "reward_unlocked" : doubled ? "stamp_double_added" : "stamp_added",
      );
      return {
        ok: true as const,
        kind: "stamp" as const,
        programLabel: prog.label,
        rewardUnlocked,
        stamps: newStamps,
        required,
        rewardsAvailable: newRewards,
        cardUrl: `/stamp-card/${code}`,
        message: rewardUnlocked
          ? `Congratulations! You unlocked a reward on ${prog.label}!`
          : `+${addedTotal} stamp${addedTotal > 1 ? "s" : ""}${doubled ? " (double day!)" : ""} added! (${newStamps} / ${required} toward your reward)`,
      };
    }

    if (t.program_kind === "spin") {
      const [spinProgRes, existingRes, mcRes] = await Promise.all([
        db
          .from("loyalty_spin_programs")
          .select("id, double_days")
          .eq("id", prog.id)
          .maybeSingle(),
        db
          .from("loyalty_spin_cards")
          .select("id, code, visits_balance, frozen")
          .eq("program_id", prog.id)
          .eq("phone_key", phoneKey)
          .maybeSingle(),
        db
          .from("customers")
          .select("id")
          .eq("business_id", t.business_id)
          .eq("phone_key", phoneKey)
          .limit(1)
          .maybeSingle(),
      ]);
      if (spinProgRes.error) {
        console.error("[claimLoyaltyCounterQr] spin program lookup failed", spinProgRes.error.message);
        throw new Error("Could not load spin programme. Please try again.");
      }
      if (existingRes.error) {
        console.error("[claimLoyaltyCounterQr] spin card lookup failed", existingRes.error.message);
        throw new Error("Could not load spin card. Please try again.");
      }
      if (mcRes.error) console.error("[claimLoyaltyCounterQr] spin customer match failed", mcRes.error.message);
      const matchedCustomerId = (mcRes.data as { id?: string } | null)?.id ?? null;
      const spinProg = spinProgRes.data;
      const card = existingRes.data as {
        id: string;
        code: string;
        visits_balance: number;
        frozen?: boolean;
      } | null;
      if (card?.frozen === true) {
        await logScan("rejected", "card_frozen", prog.id);
        throw new Error("This card is currently on hold. Please speak with the counter staff.");
      }

      const doubleDays = (spinProg as { double_days?: number[] } | null)?.double_days;
      const doubled = Array.isArray(doubleDays) && doubleDays.includes(localDay.weekday);
      const delta = doubled ? 2 : 1;

      const reserved = await reserveAcceptedScan("spin_pending");
      if (reserved.conflict) {
        return { ok: false as const, reason: "already_claimed" as const };
      }

      const newVisits = (card?.visits_balance ?? 0) + delta;
      let cardCode = card?.code ?? "";
      try {
        if (card) {
          const { data: updated, error } = await db
            .from("loyalty_spin_cards")
            .update({ visits_balance: newVisits, last_visit_at: nowIso, updated_at: nowIso })
            .eq("id", card.id)
            .eq("business_id", t.business_id)
            .eq("visits_balance", card.visits_balance)
            .neq("frozen", true)
            .select("id")
            .maybeSingle();
          if (error) {
            console.error("[claimLoyaltyCounterQr] spin card update failed", error);
            throw new Error("Could not update spin card. Please try again.");
          }
          if (!updated) throw new Error("Card balance changed during check-in. Please scan again.");
        } else {
          const { data: created, error } = await insertCardWithUniqueCode(
            db,
            "loyalty_spin_cards",
            {
              program_id: prog.id,
              business_id: t.business_id,
              customer_name: customerName,
              phone_key: phoneKey,
              visits_balance: delta,
              last_visit_at: nowIso,
            },
            "id, code",
          );
          if (error || !created) {
            console.error("[claimLoyaltyCounterQr] spin card create failed", error);
            throw new Error("Could not create spin card. Please try again.");
          }
          cardCode = String(created["code"]);
        }
      } catch (err) {
        await rollbackAcceptedScan(reserved.id);
        throw err;
      }

      const { error: spinTxErr } = await db.from("loyalty_transactions_ext").insert({
        business_id: t.business_id,
        card_kind: "spin",
        card_code: cardCode,
        tx_type: "earn",
        amount: delta,
        balance_after: newVisits,
        title: doubled ? `Double-day counter QR: ${t.name}` : `Counter QR visit: ${t.name}`,
        idempotency_key: `counter-spin:${t.id}:${phoneKey}:${parsed.bucket}`,
        meta: { terminal_id: t.id, doubled },
      });
      if (spinTxErr) console.error("[claimLoyaltyCounterQr] spin tx insert failed", spinTxErr.message);
      await recordCounterVisit({
        customerId: matchedCustomerId,
        customerName,
        loyaltyRef: cardCode,
        notes: `Spin-to-Win QR check-in (${t.name})${doubled ? " · Double day" : ""}`,
      });
      await finalizeScanReason(reserved.id, doubled ? "spin_double_visit_added" : "spin_visit_added");
      return {
        ok: true as const,
        kind: "spin" as const,
        programLabel: prog.label,
        visits: newVisits,
        cardUrl: `/spin/${cardCode}`,
        message: `+${delta} visit${delta > 1 ? "s" : ""}${doubled ? " (double day!)" : ""} added to ${prog.label}! Total balance: ${newVisits} visit(s).`,
      };
    }

    // challenge
    const [chalProgRes, existingRes, mcRes] = await Promise.all([
      db
        .from("loyalty_challenge_programs")
        .select("id, days, rest_per, rest_days, closed_days, count_after_minutes")
        .eq("id", prog.id)
        .maybeSingle(),
      db
        .from("loyalty_challenge_cards")
        .select("id, code, balance, progress, counts_at, frozen")
        .eq("program_id", prog.id)
        .eq("phone_key", phoneKey)
        .maybeSingle(),
      db
        .from("customers")
        .select("id")
        .eq("business_id", t.business_id)
        .eq("phone_key", phoneKey)
        .limit(1)
        .maybeSingle(),
    ]);
    if (chalProgRes.error) {
      console.error("[claimLoyaltyCounterQr] challenge program lookup failed", chalProgRes.error.message);
      throw new Error("Could not load challenge programme. Please try again.");
    }
    if (existingRes.error) {
      console.error("[claimLoyaltyCounterQr] challenge card lookup failed", existingRes.error.message);
      throw new Error("Could not load challenge card. Please try again.");
    }
    if (mcRes.error) console.error("[claimLoyaltyCounterQr] challenge customer match failed", mcRes.error.message);
    const matchedCustomerId = (mcRes.data as { id?: string } | null)?.id ?? null;
    const chalProg = chalProgRes.data;
    const card = existingRes.data as {
      id: string;
      code: string;
      balance: number;
      progress: ChallengeProgress | null;
      counts_at?: string | null;
      frozen?: boolean;
    } | null;
    if (card?.frozen === true) {
      await logScan("rejected", "card_frozen", prog.id);
      throw new Error("This card is currently on hold. Please speak with the counter staff.");
    }

    const cp = chalProg as {
      days?: number;
      rest_per?: "week" | "total";
      rest_days?: number;
      closed_days?: number[];
      count_after_minutes?: number;
    } | null;
    const challengeDays = Math.max(1, Number(cp?.days ?? 14));
    const countAfterMinutes = Math.max(0, Number(cp?.count_after_minutes ?? 0));
    const caught = reviewChallengeStreak({
      rules: {
        days: challengeDays,
        restPer: cp?.rest_per === "total" ? "total" : "week",
        restDays: Number(cp?.rest_days ?? 1),
        closedDays: Array.isArray(cp?.closed_days) ? cp.closed_days : [],
      },
      progress: (card?.progress ?? {}) as ChallengeProgress,
      balance: Number(card?.balance ?? 0),
      todayStr: localDay.dateStr,
    });

    if (caught.balance >= challengeDays) {
      await logScan("duplicate", "challenge_already_complete", prog.id);
      throw new Error("You've already completed this challenge! Please redeem your reward first.");
    }

    if (caught.progress.log?.[localDay.dateStr] === "c") {
      await logScan("duplicate", "already_checked_in_today", prog.id);
      throw new Error("Today already counts toward your streak. Come back tomorrow!");
    }

    const pendingCountsAtMs = card?.counts_at ? Date.parse(card.counts_at) : NaN;
    if (Number.isFinite(pendingCountsAtMs) && pendingCountsAtMs > now.getTime()) {
      const minsLeft = Math.max(1, Math.ceil((pendingCountsAtMs - now.getTime()) / 60_000));
      await logScan("duplicate", "check_in_timer_pending", prog.id);
      throw new Error(`Your check-in is cooling down — please scan again in ${minsLeft} minute(s) to confirm it.`);
    }

    if (countAfterMinutes > 0 && !Number.isFinite(pendingCountsAtMs)) {
      const reserved = await reserveAcceptedScan("challenge_timer_started");
      if (reserved.conflict) return { ok: false as const, reason: "already_claimed" as const };
      const countsAtIso = new Date(now.getTime() + countAfterMinutes * 60_000).toISOString();
      let cardCode = card?.code ?? "";
      try {
        if (card) {
          const { error } = await db
            .from("loyalty_challenge_cards")
            .update({ counts_at: countsAtIso, updated_at: nowIso })
            .eq("id", card.id)
            .eq("business_id", t.business_id)
            .is("counts_at", null)
            .neq("frozen", true);
          if (error) throw new Error("Could not start check-in timer. Please try again.");
        } else {
          const { data: created, error } = await insertCardWithUniqueCode(
            db,
            "loyalty_challenge_cards",
            {
              program_id: prog.id,
              business_id: t.business_id,
              customer_name: customerName,
              phone_key: phoneKey,
              balance: 0,
              counts_at: countsAtIso,
              progress: {},
            },
            "id, code",
          );
          if (error || !created) throw new Error("Could not create challenge card. Please try again.");
          cardCode = String(created["code"]);
        }
      } catch (err) {
        await rollbackAcceptedScan(reserved.id);
        throw err;
      }
      return {
        ok: true as const,
        kind: "challenge" as const,
        programLabel: prog.label,
        streak: caught.balance,
        cardUrl: `/challenge/${cardCode}`,
        message: `Check-in started! It will count in ${countAfterMinutes} minute(s) — scan again after then to lock in today.`,
      };
    }

    const reserved = await reserveAcceptedScan("challenge_pending");
    if (reserved.conflict) {
      return { ok: false as const, reason: "already_claimed" as const };
    }

    const nextProgress: ChallengeProgress = {
      ...caught.progress,
      start: caught.progress.start ?? localDay.dateStr,
      log: { ...(caught.progress.log ?? {}), [localDay.dateStr]: "c" },
    };
    const newStreak = Math.min(challengeDays, caught.balance + 1);
    let cardCode = card?.code ?? "";
    let cardId = card?.id ?? "";
    try {
      if (card) {
        const { data: updated, error } = await db
          .from("loyalty_challenge_cards")
          .update({
            balance: newStreak,
            counts_at: null,
            progress: nextProgress,
            last_check_in_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", card.id)
          .eq("business_id", t.business_id)
          .eq("balance", Number(card.balance ?? 0))
          .neq("frozen", true)
          .select("id")
          .maybeSingle();
        if (error) {
          console.error("[claimLoyaltyCounterQr] challenge card update failed", error);
          throw new Error("Could not update challenge card. Please try again.");
        }
        if (!updated) throw new Error("Challenge streak changed during check-in. Please scan again.");
      } else {
        const { data: created, error } = await insertCardWithUniqueCode(
          db,
          "loyalty_challenge_cards",
          {
            program_id: prog.id,
            business_id: t.business_id,
            customer_name: customerName,
            phone_key: phoneKey,
            balance: newStreak,
            progress: nextProgress,
            last_check_in_at: nowIso,
          },
          "id, code",
        );
        if (error || !created) {
          console.error("[claimLoyaltyCounterQr] challenge card create failed", error);
          throw new Error("Could not create challenge card. Please try again.");
        }
        cardId = String(created["id"]);
        cardCode = String(created["code"]);
      }
    } catch (err) {
      await rollbackAcceptedScan(reserved.id);
      throw err;
    }

    const { error: chalTxErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: t.business_id,
      card_kind: "challenge",
      card_code: cardCode,
      tx_type: "check_in",
      amount: 1,
      balance_after: newStreak,
      title:
        newStreak >= challengeDays
          ? `Challenge complete! (${t.name})`
          : `Day ${newStreak} checked in (${t.name})`,
      idempotency_key: `chal-day:${cardId}:${localDay.dateStr}`,
      meta: { terminal_id: t.id, lost_streak: caught.lostStreak },
    });
    if (chalTxErr) console.error("[claimLoyaltyCounterQr] challenge tx insert failed", chalTxErr.message);
    await recordCounterVisit({
      customerId: matchedCustomerId,
      customerName,
      loyaltyRef: cardCode,
      notes: `Challenge QR check-in (${t.name}) · Day ${newStreak}/${challengeDays}`,
    });
    await finalizeScanReason(
      reserved.id,
      newStreak >= challengeDays ? "challenge_completed" : "challenge_checkin",
    );
    return {
      ok: true as const,
      kind: "challenge" as const,
      programLabel: prog.label,
      streak: newStreak,
      cardUrl: `/challenge/${cardCode}`,
      message:
        newStreak >= challengeDays
          ? `Amazing! You completed ${prog.label} (${newStreak}/${challengeDays})!`
          : `Streak check-in recorded on ${prog.label}! Current progress: ${newStreak} / ${challengeDays}.`,
    };
  });
