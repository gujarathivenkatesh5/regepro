// Server functions for the complete native StampPass 1.4.2 loyalty suite:
// Spin-to-Win wheels, Challenge streak cards, Gifts/Prizes queue, CSV Customer Import,
// Card Enhancements (treats, earn_by, double days, style, pattern, expiry, station token),
// and Loyalty Automations (birthday, win-back, quiet hours, weekly cap).
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOYALTY_KEYS } from "@/lib/loyalty-access";
import {
  generateLoyaltyCode,
  guessCsvMapping,
  isBlankPrize,
  parseCsvText,
  parseWholeBalance,
  reviewChallengeStreak,
  selectWeightedPrize,
  type ChallengeProgress,
  type SpinPrize,
} from "./stamppass-rules";
import { asUntypedDb } from "./untyped-db";
import { readAllPages } from "./complete-read";
import { countryLocale } from "./world-locale";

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
    // Fallback to UTC when timezone identifier is invalid.
  }
  const dateStr = now.toISOString().slice(0, 10);
  return { dateStr, weekday: now.getUTCDay() };
}

async function getBusinessTimezone(db: ReturnType<typeof asUntypedDb>, businessId: string): Promise<string> {
  const { data, error } = await db
    .from<{ timezone?: string | null; country?: string | null }>("businesses")
    .select("timezone, country")
    .eq("id", businessId)
    .maybeSingle();
  if (error) console.error("[stamppass] business timezone lookup failed", error.message);
  return data?.timezone?.trim() || countryLocale(data?.country).timezone;
}

async function ensureLinkedCustomerId(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  name: string,
  phone: string,
  phoneKey: string,
): Promise<string | null> {
  if (phoneKey.length < 6) return null;
  try {
    const existing = await db
      .from<{ id: string }>("customers")
      .select("id")
      .eq("business_id", businessId)
      .eq("phone_key", phoneKey)
      .limit(1)
      .maybeSingle();
    if (existing.error) {
      console.error("[stamppass] customer lookup failed", existing.error.message);
      return null;
    }
    if (existing.data?.id) return existing.data.id;
    const ins = await db
      .from<{ id: string }>("customers")
      .insert({
        business_id: businessId,
        name: name.slice(0, 80),
        phone: phone.slice(0, 30),
        notes: "Added via Stamp & Pass Suite",
      })
      .select("id")
      .maybeSingle();
    if (ins.error) {
      console.error("[stamppass] customer auto-create failed", ins.error.message);
      return null;
    }
    return ins.data?.id ?? null;
  } catch (err) {
    console.error("[stamppass] ensureLinkedCustomerId failed", err instanceof Error ? err.message : err);
    return null;
  }
}

async function recordStaffLoyaltyVisit(
  db: ReturnType<typeof asUntypedDb>,
  opts: {
    businessId: string;
    phoneKey: string;
    customerName: string;
    loyaltyRef: string;
    notes: string;
  },
) {
  try {
    let customerId: string | null = null;
    if (opts.phoneKey.length >= 6) {
      const custRes = await db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("business_id", opts.businessId)
        .eq("phone_key", opts.phoneKey)
        .limit(1)
        .maybeSingle();
      if (custRes.error) console.error("[stamppass] visit customer match failed", custRes.error.message);
      customerId = custRes.data?.id ?? null;
    }
    const { error } = await db.from("customer_visits").insert({
      business_id: opts.businessId,
      customer_id: customerId,
      customer_name: opts.customerName.slice(0, 100),
      verification_method: "staff_scan",
      loyalty_ref: opts.loyaltyRef.slice(0, 80),
      notes: opts.notes.slice(0, 240),
      visited_at: new Date().toISOString(),
    });
    if (error) console.error("[stamppass] customer_visits insert failed", error.message);
  } catch (err) {
    console.error("[stamppass] recordStaffLoyaltyVisit failed", err instanceof Error ? err.message : err);
  }
}

export interface SpinProgramRow {
  id: string;
  business_id: string;
  name: string;
  description: string;
  visits_per_spin: number;
  prizes: SpinPrize[];
  color: string;
  allow_phone_spin: boolean;
  double_days: number[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SpinCardRow {
  id: string;
  program_id: string;
  business_id: string;
  code: string;
  customer_name: string;
  phone_key: string;
  visits_balance: number;
  total_spins: number;
  last_visit_at: string | null;
  frozen: boolean;
  created_at: string;
  updated_at: string;
}

export interface LoyaltyGiftRow {
  id: string;
  business_id: string;
  card_kind: string;
  card_code: string;
  customer_name: string;
  title: string;
  source: string;
  expires_at: string;
  redeemed_at: string | null;
  redeemed_by_phone: boolean;
  created_at: string;
}

export interface ChallengeProgramRow {
  id: string;
  business_id: string;
  name: string;
  reward: string;
  days: number;
  layout: "weeks" | "calendar" | "count" | "ring" | "stamps";
  count_after_minutes: number;
  rest_per: "week" | "total";
  rest_days: number;
  closed_days: number[];
  reminder_hour: number | null;
  finish_label: string | null;
  finish_url: string | null;
  color: string;
  allow_phone_redeem: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ChallengeCardRow {
  id: string;
  program_id: string;
  business_id: string;
  code: string;
  customer_name: string;
  phone_key: string;
  balance: number;
  completed_count: number;
  counts_at: string | null;
  progress: ChallengeProgress;
  last_check_in_at: string | null;
  frozen: boolean;
  created_at: string;
  updated_at: string;
}

export interface LoyaltyAutomationSettingsRow {
  business_id: string;
  birthday_enabled: boolean;
  birthday_gift: string;
  birthday_message: string;
  win_back_enabled: boolean;
  win_back_days: number;
  win_back_message: string;
  challenge_reminder_enabled: boolean;
  quiet_start_hour: number;
  quiet_end_hour: number;
  weekly_message_limit: number;
  expire_warning_days: number;
  station_enabled: boolean;
}

export interface StampProgramSummaryRow {
  id: string;
  name: string;
  reward?: string;
  color?: string;
  stamps_required: number;
  active: boolean;
}

export interface JoinQuestionItem {
  label: string;
  type: "text" | "choice";
  required: boolean;
  options: string;
}

export interface CardEnhancementRow {
  program_id: string;
  business_id: string;
  treat_at: number | null;
  treat: string | null;
  earn_by: "visit" | "item" | "amount";
  amount_per_stamp: number;
  double_days: number[];
  stamp_style: "ink_seal" | "badge" | "postage";
  bg_pattern: "none" | "rings" | "grid" | "dots" | "stripes" | "waves";
  allow_phone_redeem: boolean;
  stamp_again: "owners" | "anyone";
  expire_after_days: number;
  icon?: string;
  shape?: "circle" | "square" | "none";
  watermark?: boolean;
  palette_json?: Record<string, string>;
  cover_image_url?: string;
  terms_text?: string;
  join_headline?: string;
  join_welcome?: string;
  welcome_bonus?: number;
  phone_mode?: "required" | "optional" | "hidden";
  phone_label?: "phone" | "whatsapp";
  email_mode?: "required" | "optional" | "hidden";
  birthday_mode?: "optional" | "hidden";
  extra_questions_json?: JoinQuestionItem[];
  updated_at?: string;
}

export interface RetentionMetrics {
  newRegulars: number;
  slippingAway: number;
  goneQuiet: number;
  phoneRedemptions15m: number;
}

export interface LoyaltyTxExtRow {
  id: string;
  business_id: string;
  card_kind: string;
  card_code: string;
  tx_type: string;
  amount: number;
  balance_after: number;
  title: string;
  note: string;
  by_customer_phone: boolean;
  created_at: string;
}

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

async function requireBusinessManager(
  supabase: SupabaseClient<Database>,
  businessId: string,
  perm: string = "loyalty.manage",
  knownUserId?: string,
) {
  const isWrite = perm !== "loyalty.view";
  const userId = knownUserId || (await supabase.auth.getUser()).data.user?.id || "";
  const [canBiz, isAdmin, hasPerm, hasManage, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    perm === "loyalty.view"
      ? supabase.rpc("has_any_business_permission", {
          _business_id: businessId,
          _permissions: [...LOYALTY_KEYS],
        })
      : supabase.rpc("has_business_permission", { _business_id: businessId, _permission: perm }),
    perm !== "loyalty.manage" && perm !== "loyalty.view"
      ? supabase.rpc("has_business_permission", {
          _business_id: businessId,
          _permission: "loyalty.manage",
        })
      : Promise.resolve({ data: false }),
    isWrite
      ? supabase.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (isWrite && viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (isWrite && viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (
    canBiz.data === true ||
    isAdmin.data === true ||
    hasPerm.data === true ||
    hasManage.data === true
  ) {
    return;
  }
  throw new Error("You don't have permission to manage loyalty for this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

function csprngInt(maxInclusive: number): number {
  return crypto.randomInt(1, Math.max(2, maxInclusive + 1));
}

export const getStampPassSuite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.view", context.userId);
    const db = await dbAdmin();
    const initAuto = await db
      .from("loyalty_automation_settings")
      .upsert(
        { business_id: data.businessId },
        { onConflict: "business_id", ignoreDuplicates: true },
      );
    if (initAuto.error) {
      console.error("[getStampPassSuite] automation init failed", initAuto.error.message);
    }

    const [stampProgs, spinProgs, spinCards, chalProgs, chalCards, gifts, auto, tx, enhRes, bizRes, allCards] =
      await Promise.all([
        db
          .from<StampProgramSummaryRow>("loyalty_programs")
          .select("id, name, reward, color, stamps_required, active")
          .eq("business_id", data.businessId)
          .eq("card_type", "stamp")
          .is("archived_at", null)
          .order("created_at", { ascending: false }),
        db
          .from<SpinProgramRow>("loyalty_spin_programs")
          .select("*")
          .eq("business_id", data.businessId)
          .order("created_at", { ascending: false }),
      db
        .from<SpinCardRow>("loyalty_spin_cards")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from<ChallengeProgramRow>("loyalty_challenge_programs")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false }),
      db
        .from<ChallengeCardRow>("loyalty_challenge_cards")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from<LoyaltyGiftRow>("loyalty_gifts")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(150),
      db
        .from<LoyaltyAutomationSettingsRow>("loyalty_automation_settings")
        .select("*")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<LoyaltyTxExtRow>("loyalty_transactions_ext")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(80),
      db
        .from<CardEnhancementRow>("loyalty_card_enhancements")
        .select("*")
        .eq("business_id", data.businessId),
      db
        .from<{ name?: string | null; logo_url?: string | null }>("businesses")
        .select("name, logo_url")
        .eq("id", data.businessId)
        .maybeSingle(),
      readAllPages<{ total_stamps?: number; last_stamp_at?: string | null; created_at?: string }>(
        (from, to) =>
          db
            .from<{ total_stamps?: number; last_stamp_at?: string | null; created_at?: string }>("loyalty_cards")
            .select("total_stamps, last_stamp_at, created_at")
            .eq("business_id", data.businessId)
            .order("id")
            .range(from, to),
      ),
    ]);

    const firstErr = [
      stampProgs.error,
      spinProgs.error,
      spinCards.error,
      chalProgs.error,
      chalCards.error,
      gifts.error,
      auto.error,
      tx.error,
      enhRes.error,
      bizRes.error,
    ].find(Boolean);
    if (firstErr) {
      throw new Error(`Couldn't load Stamp & Pass Suite: ${firstErr.message}`);
    }

    const nowMs = Date.now();
    const dayMs = 86_400_000;
    const txRows = tx.data ?? [];
    let newRegulars = 0;
    let slippingAway = 0;
    let goneQuiet = 0;
    for (const c of allCards) {
      if (Number(c.total_stamps ?? 0) >= 4) newRegulars++;
      const lastMs = Date.parse(c.last_stamp_at ?? c.created_at ?? "") || 0;
      if (lastMs > 0) {
        const idleDays = (nowMs - lastMs) / dayMs;
        if (idleDays >= 30) goneQuiet++;
        else if (idleDays >= 14) slippingAway++;
      }
    }
    const phoneRedemptions15m = txRows.filter(
      (t) =>
        t.by_customer_phone &&
        (t.tx_type === "redeem" || t.tx_type === "spin") &&
        nowMs - (Date.parse(t.created_at) || 0) <= 15 * 60_000,
    ).length;

    return {
      stampPrograms: stampProgs.data ?? [],
      spinPrograms: spinProgs.data ?? [],
      spinCards: spinCards.data ?? [],
      challengePrograms: chalProgs.data ?? [],
      challengeCards: chalCards.data ?? [],
      gifts: gifts.data ?? [],
      automation: auto.data ?? null,
      transactions: txRows,
      enhancements: enhRes.data ?? [],
      businessName: bizRes.data?.name?.trim() || null,
      businessLogoUrl: bizRes.data?.logo_url ?? null,
      metrics: { newRegulars, slippingAway, goneQuiet, phoneRedemptions15m } satisfies RetentionMetrics,
    };
  });

/** Saves StampPass 1.4.0/1.4.1 design & earning rules for a stamp card program (all columns of loyalty_card_enhancements). */
export const saveCardEnhancement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        programId: uuid,
        treatAt: z.number().int().min(1).max(49).nullable(),
        treat: z.string().trim().max(60).nullable(),
        earnBy: z.enum(["visit", "item", "amount"]).default("visit"),
        amountPerStamp: z.number().finite().min(0).max(1_000_000).default(100),
        doubleDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
        stampStyle: z.enum(["ink_seal", "badge", "postage"]).default("ink_seal"),
        bgPattern: z.enum(["none", "rings", "grid", "dots", "stripes", "waves"]).default("none"),
        allowPhoneRedeem: z.boolean().default(true),
        stampAgain: z.enum(["owners", "anyone"]).default("owners"),
        expireAfterDays: z.number().int().min(0).max(1825).default(0),
        icon: z.string().trim().max(30).default("coffee"),
        shape: z.enum(["circle", "square", "none"]).default("circle"),
        watermark: z.boolean().default(true),
        paletteJson: z.record(z.string(), z.string().max(20)).default({}),
        coverImageUrl: z.string().trim().max(500).refine((v) => !v || /^https:\/\//.test(v) || /^data:image\/(png|jpeg|webp);base64,/.test(v), "Use an https:// image link or PNG/JPEG/WebP data URL").default(""),
        termsText: z.string().trim().max(2000).default(""),
        joinHeadline: z.string().trim().max(80).default(""),
        joinWelcome: z.string().trim().max(300).default(""),
        welcomeBonus: z.number().int().min(0).max(100).default(0),
        phoneMode: z.enum(["required", "optional", "hidden"]).default("required"),
        phoneLabel: z.enum(["phone", "whatsapp"]).default("phone"),
        emailMode: z.enum(["required", "optional", "hidden"]).default("optional"),
        birthdayMode: z.enum(["optional", "hidden"]).default("optional"),
        extraQuestions: z.array(z.object({
          label: z.string().trim().min(1).max(80),
          type: z.enum(["text", "choice"]).default("text"),
          required: z.boolean().default(false),
          options: z.string().trim().max(400).default(""),
        })).max(5).default([]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const prog = await db
      .from<{ id: string; stamps_required: number }>("loyalty_programs")
      .select("id, stamps_required")
      .eq("id", data.programId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!prog.data) throw new Error("Stamp card programme not found.");
    const reqStamps = Math.max(2, Number(prog.data.stamps_required ?? 8));
    if (data.treatAt !== null && data.treatAt >= reqStamps) {
      throw new Error(`Milestone treat must be before stamp #${reqStamps}.`);
    }
    const cleanTreat = data.treat?.trim() || null;
    const cleanTreatAt = cleanTreat ? data.treatAt : null;
    const { error } = await db.from("loyalty_card_enhancements").upsert(
      {
        program_id: data.programId,
        business_id: data.businessId,
        treat_at: cleanTreatAt,
        treat: cleanTreat,
        earn_by: data.earnBy,
        amount_per_stamp: data.amountPerStamp,
        double_days: [...new Set(data.doubleDays)],
        stamp_style: data.stampStyle,
        bg_pattern: data.bgPattern,
        allow_phone_redeem: data.allowPhoneRedeem,
        stamp_again: data.stampAgain,
        expire_after_days: data.expireAfterDays,
        icon: data.icon,
        shape: data.shape,
        watermark: data.watermark,
        palette_json: data.paletteJson,
        cover_image_url: data.coverImageUrl,
        terms_text: data.termsText,
        join_headline: data.joinHeadline,
        join_welcome: data.joinWelcome,
        welcome_bonus: data.welcomeBonus,
        phone_mode: data.phoneMode,
        phone_label: data.phoneLabel,
        email_mode: data.emailMode,
        birthday_mode: data.birthdayMode,
        extra_questions_json: data.extraQuestions,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "program_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// --- Spin-to-Win ---
export const saveSpinProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(300).default(""),
        visitsPerSpin: z.number().int().min(1).max(50).default(3),
        color: hexColor.default("#26D9E8"),
        allowPhoneSpin: z.boolean().default(true),
        doubleDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
        prizes: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(60),
              weight: z.number().int().min(1).max(1000),
              blank: z.boolean().default(false),
            }),
          )
          .min(2)
          .max(12),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<SpinProgramRow>("loyalty_spin_programs")
      .insert({
        business_id: data.businessId,
        name: data.name,
        description: data.description,
        visits_per_spin: data.visitsPerSpin,
        color: data.color,
        allow_phone_spin: data.allowPhoneSpin,
        double_days: data.doubleDays,
        prizes: data.prizes,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const issueSpinCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        programId: uuid,
        customerName: z.string().trim().min(1).max(80),
        phone: z.string().trim().min(6).max(20),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.enrol");
    const db = await dbAdmin();
    const phoneKey = data.phone.replace(/\D/g, "").slice(-15);
    if (phoneKey.length < 6) throw new Error("Enter a valid phone number.");
    const { data: prog, error: progErr } = await db
      .from<{ id: string }>("loyalty_spin_programs")
      .select("id")
      .eq("id", data.programId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (progErr) throw new Error(progErr.message);
    if (!prog) throw new Error("Spin programme not found in this business.");
    const existing = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .select("*")
      .eq("business_id", data.businessId)
      .eq("program_id", data.programId)
      .eq("phone_key", phoneKey)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    await ensureLinkedCustomerId(db, data.businessId, data.customerName, data.phone, phoneKey);
    if (existing.data) return existing.data;
    const { data: row, error } = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .insert({
        program_id: data.programId,
        business_id: data.businessId,
        code: generateLoyaltyCode(8),
        customer_name: data.customerName,
        phone_key: phoneKey,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const spinCardAddVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        cardId: uuid,
        count: z.number().int().min(1).max(10).default(1),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.earn");
    const db = await dbAdmin();
    const { data: card, error: cardErr } = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .select("*")
      .eq("id", data.cardId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (cardErr) throw new Error(`Could not load spin card: ${cardErr.message}`);
    if (!card) throw new Error("Spin card not found.");
    if (card.frozen === true) throw new Error("This card is on hold right now.");
    const [{ data: prog, error: progErr }, tz] = await Promise.all([
      db
        .from<SpinProgramRow>("loyalty_spin_programs")
        .select("double_days")
        .eq("id", card.program_id)
        .maybeSingle(),
      getBusinessTimezone(db, data.businessId),
    ]);
    if (progErr) throw new Error(`Could not load spin programme: ${progErr.message}`);
    const localDay = localDateAndWeekday(new Date(), tz);
    const doubled =
      Array.isArray(prog?.double_days) && prog.double_days.includes(localDay.weekday);
    const delta = doubled ? data.count * 2 : data.count;
    const prevBal = Number(card.visits_balance);
    const next = prevBal + delta;
    const { data: updated, error: updErr } = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .update({
        visits_balance: next,
        last_visit_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", card.id)
      .eq("business_id", data.businessId)
      .eq("visits_balance", prevBal)
      .neq("frozen", true)
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) throw new Error("Card balance changed. Please retry.");
    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: data.businessId,
      card_kind: "spin",
      card_code: card.code,
      tx_type: "earn",
      amount: delta,
      balance_after: next,
      title: doubled ? "Double-day visit stamp" : "Visit stamp",
      idempotency_key: `spin-visit:${card.id}:${crypto.randomUUID()}`,
      created_by: context.userId,
      meta: doubled ? { double: true } : {},
    });
    if (txErr) console.error("[spinCardAddVisit] tx insert failed", txErr.message);
    await recordStaffLoyaltyVisit(db, {
      businessId: data.businessId,
      phoneKey: card.phone_key,
      customerName: card.customer_name,
      loyaltyRef: card.code,
      notes: doubled ? "Double-day Spin-to-Win visit" : "Spin-to-Win visit",
    });
    return { balance: next, added: delta, doubled };
  });

export const spinWheelDraw = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, cardId: uuid, byPhone: z.boolean().default(false) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.earn");
    const db = await dbAdmin();
    const { data: card, error: cardErr } = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .select("*")
      .eq("id", data.cardId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (cardErr) throw new Error(`Could not load spin card: ${cardErr.message}`);
    if (!card) throw new Error("Spin card not found.");
    if (card.frozen === true) throw new Error("This card is on hold right now.");
    const { data: prog, error: progErr } = await db
      .from<SpinProgramRow>("loyalty_spin_programs")
      .select("*")
      .eq("id", card.program_id)
      .maybeSingle();
    if (progErr) throw new Error(`Could not load spin programme: ${progErr.message}`);
    if (!prog) throw new Error("Spin programme not found.");
    const cost = Math.max(1, Number(prog.visits_per_spin ?? 3));
    const currentBalance = Number(card.visits_balance);
    if (currentBalance < cost)
      throw new Error(`Need ${cost - currentBalance} more visit(s) to spin.`);
    const prizes = (prog.prizes ?? []) as SpinPrize[];
    const totalWeight = prizes.reduce((s, p) => s + Math.max(0, Number(p.weight || 0)), 0);
    if (totalWeight <= 0) throw new Error("This wheel has no prizes configured yet.");
    const picked = selectWeightedPrize(prizes, csprngInt(totalWeight));
    const blank = isBlankPrize(picked.prize);
    const nextBalance = currentBalance - cost;

    const { data: updated, error: updErr } = await db
      .from<SpinCardRow>("loyalty_spin_cards")
      .update({
        visits_balance: nextBalance,
        total_spins: Number(card.total_spins ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", card.id)
      .eq("business_id", data.businessId)
      .eq("visits_balance", currentBalance)
      .gte("visits_balance", cost)
      .neq("frozen", true)
      .select("id")
      .maybeSingle();
    if (updErr) {
      console.error("[spinWheelDraw] update failed", updErr);
      throw new Error("Could not complete spin. Please try again.");
    }
    if (!updated) throw new Error("Card balance or status changed. Please refresh and try again.");

    let giftId: string | null = null;
    if (!blank) {
      const { data: gift, error: giftErr } = await db
        .from<LoyaltyGiftRow>("loyalty_gifts")
        .insert({
          business_id: data.businessId,
          card_kind: "spin",
          card_code: card.code,
          customer_name: card.customer_name,
          title: picked.prize.title,
          source: data.byPhone ? "phone_spin" : "counter_spin",
          expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        })
        .select("id")
        .single();
      if (giftErr) {
        console.error("[spinWheelDraw] gift insert failed", giftErr.message);
        await db
          .from("loyalty_spin_cards")
          .update({
            visits_balance: currentBalance,
            total_spins: Number(card.total_spins ?? 0),
            updated_at: new Date().toISOString(),
          })
          .eq("id", card.id)
          .eq("business_id", data.businessId)
          .eq("visits_balance", nextBalance);
        throw new Error("Could not save your won prize. Your spin visits were refunded — please try again.");
      }
      giftId = gift?.id ?? null;
    }

    const { error: spinTxErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: data.businessId,
      card_kind: "spin",
      card_code: card.code,
      tx_type: "spin",
      amount: -cost,
      balance_after: nextBalance,
      title: picked.prize.title,
      by_customer_phone: data.byPhone,
      idempotency_key: `spin:${card.id}:${crypto.randomUUID()}`,
      created_by: context.userId,
      meta: { prize_index: picked.index, blank, ...(giftId ? { prize_gift: giftId } : {}) },
    });
    if (spinTxErr) console.error("[spinWheelDraw] tx insert failed", spinTxErr.message);

    return { prize: picked.prize, prizeIndex: picked.index, blank, balance: nextBalance, giftId };
  });

// --- Gifts / Prizes Collection Queue ---
export const collectOrUndoGift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, giftId: uuid, undo: z.boolean().default(false) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.redeem");
    const db = await dbAdmin();
    const { data: gift, error: giftErr } = await db
      .from<LoyaltyGiftRow>("loyalty_gifts")
      .select("*")
      .eq("id", data.giftId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (giftErr) throw new Error(`Could not load gift: ${giftErr.message}`);
    if (!gift) throw new Error("Gift not found.");
    const patch = data.undo
      ? { redeemed_at: null, redeemed_by: null }
      : { redeemed_at: new Date().toISOString(), redeemed_by: context.userId };
    let updQ = db
      .from("loyalty_gifts")
      .update(patch)
      .eq("id", gift.id)
      .eq("business_id", data.businessId);
    updQ = data.undo ? updQ.not("redeemed_at", "is", null) : updQ.is("redeemed_at", null);
    const { data: updated, error } = await updQ.select("id").maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) {
      throw new Error(data.undo ? "This gift is not marked collected yet." : "This gift was already handed over.");
    }
    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: data.businessId,
      card_kind: "gift",
      card_code: gift.card_code,
      tx_type: data.undo ? "reversal" : "gift",
      amount: 0,
      balance_after: 0,
      title: data.undo ? `Undo handover: ${gift.title}` : `Handed over: ${gift.title}`,
      idempotency_key: `gift:${gift.id}:${data.undo ? "undo" : "redeem"}:${Date.now()}`,
      created_by: context.userId,
    });
    if (txErr) console.error("[collectOrUndoGift] tx insert failed", txErr.message);
    return { ok: true };
  });

// --- Challenge Streak Cards (9th Card Type) ---
export const saveChallengeProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        reward: z.string().trim().min(1).max(80),
        days: z.number().int().min(3).max(60).default(14),
        layout: z.enum(["weeks", "calendar", "count", "ring", "stamps"]).default("weeks"),
        countAfterMinutes: z
          .union([z.literal(0), z.literal(15), z.literal(30), z.literal(60), z.literal(120)])
          .default(0),
        restPer: z.enum(["week", "total"]).default("week"),
        restDays: z.number().int().min(0).max(10).default(1),
        closedDays: z.array(z.number().int().min(0).max(6)).max(6).default([]),
        reminderHour: z.number().int().min(12).max(22).nullable().default(19),
        finishLabel: z.string().trim().max(40).nullable().default(null),
        finishUrl: z
          .string()
          .trim()
          .max(500)
          .nullable()
          .default(null)
          .refine(
            (v) => !v || /^https?:\/\//i.test(v),
            "Finish link must start with https:// or http://.",
          ),
        color: hexColor.default("#5574FF"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<ChallengeProgramRow>("loyalty_challenge_programs")
      .insert({
        business_id: data.businessId,
        name: data.name,
        reward: data.reward,
        days: data.days,
        layout: data.layout,
        count_after_minutes: data.countAfterMinutes,
        rest_per: data.restPer,
        rest_days: data.restDays,
        closed_days: data.closedDays,
        reminder_hour: data.reminderHour,
        finish_label: data.finishLabel || null,
        finish_url: data.finishUrl || null,
        color: data.color,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const issueChallengeCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        programId: uuid,
        customerName: z.string().trim().min(1).max(80),
        phone: z.string().trim().min(6).max(20),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.enrol");
    const db = await dbAdmin();
    const phoneKey = data.phone.replace(/\D/g, "").slice(-15);
    const { data: prog, error: progErr } = await db
      .from<{ id: string }>("loyalty_challenge_programs")
      .select("id")
      .eq("id", data.programId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (progErr) throw new Error(progErr.message);
    if (!prog) throw new Error("Challenge programme not found in this business.");
    const existing = await db
      .from<ChallengeCardRow>("loyalty_challenge_cards")
      .select("*")
      .eq("business_id", data.businessId)
      .eq("program_id", data.programId)
      .eq("phone_key", phoneKey)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    await ensureLinkedCustomerId(db, data.businessId, data.customerName, data.phone, phoneKey);
    if (existing.data) return existing.data;
    const { data: row, error } = await db
      .from<ChallengeCardRow>("loyalty_challenge_cards")
      .insert({
        program_id: data.programId,
        business_id: data.businessId,
        code: generateLoyaltyCode(8),
        customer_name: data.customerName,
        phone_key: phoneKey,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const challengeCheckIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, cardId: uuid, redeem: z.boolean().default(false) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.earn");
    const db = await dbAdmin();
    const { data: card, error: cardErr } = await db
      .from<ChallengeCardRow>("loyalty_challenge_cards")
      .select("*")
      .eq("id", data.cardId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (cardErr) throw new Error(`Could not load challenge card: ${cardErr.message}`);
    if (!card) throw new Error("Challenge card not found.");
    if (card.frozen === true) throw new Error("This card is on hold right now.");
    const [{ data: prog, error: progErr }, tz] = await Promise.all([
      db
        .from<ChallengeProgramRow>("loyalty_challenge_programs")
        .select("*")
        .eq("id", card.program_id)
        .maybeSingle(),
      getBusinessTimezone(db, data.businessId),
    ]);
    if (progErr) throw new Error(`Could not load challenge programme: ${progErr.message}`);
    if (!prog) throw new Error("Challenge programme not found.");
    const todayStr = localDateAndWeekday(new Date(), tz).dateStr;

    if (data.redeem) {
      if (Number(card.balance) < Number(prog.days))
        throw new Error("Challenge isn't complete yet.");
      const prev = (card.progress ?? {}) as ChallengeProgress;
      const { data: updated, error: updErr } = await db
        .from<ChallengeCardRow>("loyalty_challenge_cards")
        .update({
          balance: 0,
          completed_count: Number(card.completed_count ?? 0) + 1,
          counts_at: null,
          progress: { finished: true, ...(prev.reminded ? { reminded: prev.reminded } : {}) },
          updated_at: new Date().toISOString(),
        })
        .eq("id", card.id)
        .eq("business_id", data.businessId)
        .gte("balance", Number(prog.days))
        .neq("frozen", true)
        .select("id")
        .maybeSingle();
      if (updErr) throw new Error(updErr.message);
      if (!updated) throw new Error("Challenge reward already redeemed or balance changed.");
      const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
        business_id: data.businessId,
        card_kind: "challenge",
        card_code: card.code,
        tx_type: "redeem",
        amount: -Number(prog.days),
        balance_after: 0,
        title: `Challenge reward: ${prog.reward}`,
        idempotency_key: `chal-redeem:${card.id}:${crypto.randomUUID()}`,
        created_by: context.userId,
      });
      if (txErr) console.error("[challengeCheckIn] redeem tx insert failed", txErr.message);
      return { status: "redeemed", balance: 0 };
    }

    const caught = reviewChallengeStreak({
      rules: {
        days: Number(prog.days),
        restPer: prog.rest_per,
        restDays: Number(prog.rest_days),
        closedDays: prog.closed_days ?? [],
      },
      progress: (card.progress ?? {}) as ChallengeProgress,
      balance: Number(card.balance),
      todayStr,
    });

    const targetDays = Math.max(1, Number(prog.days));
    if (caught.balance >= targetDays) {
      throw new Error("Challenge is already complete! Redeem the reward before checking in again.");
    }

    if (caught.progress.log?.[todayStr] === "c") {
      throw new Error("Today already counts. Come back tomorrow.");
    }

    const nowMs = Date.now();
    const countAfterMinutes = Math.max(0, Number(prog.count_after_minutes ?? 0));
    const countsAtMs = card.counts_at ? Date.parse(card.counts_at) : NaN;
    if (Number.isFinite(countsAtMs) && countsAtMs > nowMs) {
      const minsLeft = Math.max(1, Math.ceil((countsAtMs - nowMs) / 60_000));
      throw new Error(`Check-in is cooling down — confirm again in ${minsLeft} minute(s).`);
    }
    if (countAfterMinutes > 0 && !Number.isFinite(countsAtMs)) {
      const countsAt = new Date(nowMs + countAfterMinutes * 60_000).toISOString();
      const { error: pendErr } = await db
        .from("loyalty_challenge_cards")
        .update({ counts_at: countsAt, updated_at: new Date().toISOString() })
        .eq("id", card.id)
        .eq("business_id", data.businessId)
        .is("counts_at", null)
        .neq("frozen", true);
      if (pendErr) throw new Error(pendErr.message);
      return { status: "pending", balance: caught.balance, countsAt, lostStreak: caught.lostStreak };
    }

    const nextProgress: ChallengeProgress = {
      ...caught.progress,
      start: caught.progress.start ?? todayStr,
      log: { ...(caught.progress.log ?? {}), [todayStr]: "c" },
    };
    const nextBalance = Math.min(targetDays, caught.balance + 1);
    const { data: updated, error: updErr } = await db
      .from<ChallengeCardRow>("loyalty_challenge_cards")
      .update({
        balance: nextBalance,
        counts_at: null,
        progress: nextProgress,
        last_check_in_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", card.id)
      .eq("business_id", data.businessId)
      .eq("balance", Number(card.balance))
      .neq("frozen", true)
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) throw new Error("Challenge streak changed. Please retry.");

    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: data.businessId,
      card_kind: "challenge",
      card_code: card.code,
      tx_type: "check_in",
      amount: 1,
      balance_after: nextBalance,
      title:
        nextBalance >= Number(prog.days) ? "Challenge complete!" : `Day ${nextBalance} checked in`,
      idempotency_key: `chal-day:${card.id}:${todayStr}`,
      created_by: context.userId,
    });
    if (txErr) console.error("[challengeCheckIn] tx insert failed", txErr.message);
    await recordStaffLoyaltyVisit(db, {
      businessId: data.businessId,
      phoneKey: card.phone_key,
      customerName: card.customer_name,
      loyaltyRef: card.code,
      notes: `Challenge check-in · Day ${nextBalance}/${prog.days}`,
    });

    return {
      status: nextBalance >= Number(prog.days) ? "completed" : "checked_in",
      balance: nextBalance,
      lostStreak: caught.lostStreak,
    };
  });

// --- Loyalty Automations (Birthday, Win-back, Quiet Hours, Weekly Cap) ---
export const saveLoyaltyAutomations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        birthdayEnabled: z.boolean(),
        birthdayGift: z.string().trim().max(120),
        birthdayMessage: z.string().trim().max(300),
        winBackEnabled: z.boolean(),
        winBackDays: z.number().int().min(7).max(365),
        winBackMessage: z.string().trim().max(300),
        challengeReminderEnabled: z.boolean(),
        quietStartHour: z.number().int().min(0).max(23),
        quietEndHour: z.number().int().min(0).max(23),
        weeklyMessageLimit: z.number().int().min(1).max(3),
        expireWarningDays: z.number().int().min(1).max(30),
        stationEnabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db.from("loyalty_automation_settings").upsert({
      business_id: data.businessId,
      birthday_enabled: data.birthdayEnabled,
      birthday_gift: data.birthdayGift,
      birthday_message: data.birthdayMessage,
      win_back_enabled: data.winBackEnabled,
      win_back_days: data.winBackDays,
      win_back_message: data.winBackMessage,
      challenge_reminder_enabled: data.challengeReminderEnabled,
      quiet_start_hour: data.quietStartHour,
      quiet_end_hour: data.quietEndHour,
      weekly_message_limit: data.weeklyMessageLimit,
      expire_warning_days: data.expireWarningDays,
      station_enabled: data.stationEnabled,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

function parseCsvBirthday(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let y = 0;
  let m = 0;
  let d = 0;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (dmy) {
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = Number(dmy[3]);
  } else {
    return null;
  }
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// --- Native CSV Customer Import with Auto-Column Mapping & Old Balances ---
export const importLoyaltyCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        csvText: z.string().min(1).max(500_000),
        programId: z.string().uuid().nullable().default(null),
        targetKind: z
          .enum(["customers_only", "stamp", "spin", "challenge"])
          .default("customers_only"),
        hasConsent: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const parsed = parseCsvText(data.csvText);
    const { isLikelyDataRow } = await import("./csv-tools");
    const headerless = parsed.headings.length > 0 && isLikelyDataRow(parsed.headings);
    const dataRows = headerless ? [parsed.headings, ...parsed.rows] : parsed.rows;
    const headings = headerless
      ? parsed.headings.map((_, i) => `column_${i + 1}`)
      : parsed.headings;
    const map = guessCsvMapping(headings, dataRows);
    if (map.name === null)
      throw new Error("CSV needs a name column (or text values representing customer names).");

    let stampStampsRequired = 8;
    if (data.targetKind === "stamp") {
      if (!data.programId) throw new Error("Choose a stamp card programme before importing.");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const limitsRes = await supabaseAdmin.rpc("loyalty_limits_for", {
        _business_id: data.businessId,
      });
      if (limitsRes.error) throw new Error("Could not verify loyalty plan limits before import.");
      const limits = limitsRes.data as {
        stamp_cards_enabled?: boolean;
        max_stamps_required?: number;
      } | null;
      if (limits?.stamp_cards_enabled === false) {
        throw new Error("Stamp cards are currently switched off for this business.");
      }
      const progRes = await db
        .from<{ id: string; stamps_required: number }>("loyalty_programs")
        .select("id, stamps_required")
        .eq("id", data.programId)
        .eq("business_id", data.businessId)
        .is("archived_at", null)
        .maybeSingle();
      if (progRes.error) throw new Error(progRes.error.message);
      if (!progRes.data) throw new Error("Stamp card programme not found for this business.");
      stampStampsRequired = Math.max(2, Number(progRes.data.stamps_required ?? 8));
      if (limits?.max_stamps_required && stampStampsRequired > Number(limits.max_stamps_required)) {
        throw new Error("This stamp card programme exceeds the platform's maximum stamps limit.");
      }
    } else if (data.targetKind === "spin") {
      if (!data.programId) throw new Error("Choose a Spin-to-Win programme before importing.");
      const progRes = await db
        .from<{ id: string }>("loyalty_spin_programs")
        .select("id")
        .eq("id", data.programId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (progRes.error) throw new Error(progRes.error.message);
      if (!progRes.data) throw new Error("Spin-to-Win programme not found for this business.");
    } else if (data.targetKind === "challenge") {
      if (!data.programId) throw new Error("Choose a Challenge programme before importing.");
      const progRes = await db
        .from<{ id: string }>("loyalty_challenge_programs")
        .select("id")
        .eq("id", data.programId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (progRes.error) throw new Error(progRes.error.message);
      if (!progRes.data) throw new Error("Challenge programme not found for this business.");
    }

    const batch = dataRows.slice(0, 500);
    const nowIso = new Date().toISOString();
    let imported = 0;
    let skipped = 0;
    const problems: string[] = [];

    const upsertConsent = async (opts: {
      customerId: string;
      email: string;
      phone: string;
      birthday: string | null;
    }) => {
      if (!data.hasConsent && !opts.birthday) return;
      const consentPayload: Record<string, unknown> = {
        business_id: data.businessId,
        customer_id: opts.customerId,
        updated_at: nowIso,
      };
      if (data.hasConsent) {
        consentPayload["promo_email"] = Boolean(opts.email);
        consentPayload["promo_sms"] = Boolean(opts.phone);
        consentPayload["promo_whatsapp"] = Boolean(opts.phone);
        consentPayload["promo_push"] = Boolean(opts.phone || opts.email);
        consentPayload["festival_messages"] = true;
        consentPayload["consent_source"] = "csv_import";
        consentPayload["consented_at"] = nowIso;
      }
      if (opts.birthday) {
        consentPayload["birthday"] = opts.birthday;
      }
      const consentRes = await db
        .from("customer_consents")
        .upsert(consentPayload, { onConflict: "business_id,customer_id" });
      if (consentRes.error && problems.length < 20) {
        problems.push(`Consent update failed for ${opts.customerId}: ${consentRes.error.message}`);
      }
    };

    const findCustomerByPhone = async (phoneKey: string): Promise<string | null> => {
      if (phoneKey.length < 6) return null;
      const existing = await db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("phone_key", phoneKey)
        .limit(1)
        .maybeSingle();
      if (existing.error) {
        throw new Error(`Couldn't check existing customer: ${existing.error.message}`);
      }
      return existing.data?.id ?? null;
    };

    const ensureCustomer = async (opts: {
      name: string;
      email: string;
      phone: string;
      phoneKey: string;
      balance: number;
      birthday: string | null;
    }): Promise<string | null> => {
      const existingId = await findCustomerByPhone(opts.phoneKey);
      if (existingId) return existingId;
      const ins = await db
        .from<{ id: string }>("customers")
        .insert({
          business_id: data.businessId,
          name: opts.name,
          ...(opts.email ? { email: opts.email } : {}),
          ...(opts.phone ? { phone: opts.phone } : {}),
          ...(data.hasConsent
            ? {
                consent_email: Boolean(opts.email),
                consent_sms: Boolean(opts.phone),
                consent_whatsapp: Boolean(opts.phone),
              }
            : {}),
          notes: `Imported via StampPass CSV${opts.balance > 0 ? ` · Old balance: ${opts.balance}` : ""}`,
          ...(opts.birthday ? { custom: { birthday: opts.birthday } } : {}),
        })
        .select("id")
        .single();
      if (ins.error) {
        if (problems.length < 20) problems.push(`Customer link failed for ${opts.name}: ${ins.error.message}`);
        return null;
      }
      return ins.data?.id ?? null;
    };

    for (let i = 0; i < batch.length; i++) {
      const row = batch[i]!;
      const rowNum = i + (headerless ? 1 : 2);
      const name = (row[map.name] ?? "").slice(0, 80).trim();
      const email = map.email !== null ? (row[map.email] ?? "").trim().toLowerCase() : "";
      const phone = map.phone !== null ? (row[map.phone] ?? "").trim() : "";
      const phoneKey = phone.replace(/\D/g, "").slice(-15);
      const balance = map.balance !== null ? parseWholeBalance(row[map.balance] ?? "") : 0;
      const rawBirthday = map.birthday !== null ? (row[map.birthday] ?? "") : "";
      const birthday = parseCsvBirthday(rawBirthday);

      if (!name) {
        skipped++;
        if (problems.length < 20) problems.push(`Row ${rowNum}: missing name`);
        continue;
      }

      if (data.targetKind === "stamp") {
        if (!data.programId || phoneKey.length < 6) {
          skipped++;
          if (problems.length < 20) {
            problems.push(`Row ${rowNum}: valid phone required for stamp card`);
          }
          continue;
        }
        let customerId: string | null = null;
        if (data.hasConsent || birthday) {
          customerId = await ensureCustomer({ name, email, phone, phoneKey, balance, birthday });
          if (customerId) await upsertConsent({ customerId, email, phone, birthday });
        } else {
          customerId = await findCustomerByPhone(phoneKey);
        }
        const stamps = balance % stampStampsRequired;
        const rewardsAvailable = Math.floor(balance / stampStampsRequired);
        const res = await db
          .from<{ id: string }>("loyalty_cards")
          .upsert(
            {
              program_id: data.programId,
              business_id: data.businessId,
              customer_id: customerId,
              code: generateLoyaltyCode(8),
              name,
              phone,
              phone_key: phoneKey,
              stamps,
              total_stamps: balance,
              rewards_available: rewardsAvailable,
            },
            { onConflict: "program_id,phone_key", ignoreDuplicates: true },
          )
          .select("id")
          .maybeSingle();
        if (res.error) {
          skipped++;
          if (problems.length < 20) problems.push(`Row ${rowNum}: ${res.error.message}`);
          continue;
        }
        if (!res.data) {
          skipped++;
          continue;
        }
        const enrollEv = await db.from("loyalty_card_events").insert({
          business_id: data.businessId,
          card_id: res.data.id,
          kind: "enroll",
          amount: 0,
          note: balance > 0 ? `Imported via CSV (balance: ${balance})` : "Imported via CSV",
          created_by: context.userId,
        });
        if (enrollEv.error && problems.length < 20) {
          problems.push(`Row ${rowNum}: enroll history failed (${enrollEv.error.message})`);
        }
      } else if (data.targetKind === "spin") {
        if (!data.programId || phoneKey.length < 6) {
          skipped++;
          if (problems.length < 20) {
            problems.push(`Row ${rowNum}: valid phone required for spin card`);
          }
          continue;
        }
        const res = await db
          .from("loyalty_spin_cards")
          .upsert(
            {
              program_id: data.programId,
              business_id: data.businessId,
              code: generateLoyaltyCode(8),
              customer_name: name,
              phone_key: phoneKey,
              visits_balance: balance,
            },
            { onConflict: "program_id,phone_key", ignoreDuplicates: true },
          )
          .select("id")
          .maybeSingle();
        if (res.error) {
          skipped++;
          if (problems.length < 20) problems.push(`Row ${rowNum}: ${res.error.message}`);
          continue;
        }
        if (!res.data) {
          skipped++;
          continue;
        }
        if (data.hasConsent || birthday) {
          const customerId = await ensureCustomer({ name, email, phone, phoneKey, balance, birthday });
          if (customerId) await upsertConsent({ customerId, email, phone, birthday });
        }
      } else if (data.targetKind === "challenge") {
        if (!data.programId || phoneKey.length < 6) {
          skipped++;
          if (problems.length < 20) {
            problems.push(`Row ${rowNum}: valid phone required for challenge card`);
          }
          continue;
        }
        const res = await db
          .from("loyalty_challenge_cards")
          .upsert(
            {
              program_id: data.programId,
              business_id: data.businessId,
              code: generateLoyaltyCode(8),
              customer_name: name,
              phone_key: phoneKey,
              balance,
            },
            { onConflict: "program_id,phone_key", ignoreDuplicates: true },
          )
          .select("id")
          .maybeSingle();
        if (res.error) {
          skipped++;
          if (problems.length < 20) problems.push(`Row ${rowNum}: ${res.error.message}`);
          continue;
        }
        if (!res.data) {
          skipped++;
          continue;
        }
        if (data.hasConsent || birthday) {
          const customerId = await ensureCustomer({ name, email, phone, phoneKey, balance, birthday });
          if (customerId) await upsertConsent({ customerId, email, phone, birthday });
        }
      } else {
        const existingId = await findCustomerByPhone(phoneKey);
        if (existingId) {
          if (data.hasConsent || birthday) {
            await upsertConsent({ customerId: existingId, email, phone, birthday });
          }
          skipped++;
          if (problems.length < 20) problems.push(`Row ${rowNum}: customer already exists for this phone`);
          continue;
        }
        const res = await db
          .from<{ id: string }>("customers")
          .insert({
            business_id: data.businessId,
            name,
            ...(email ? { email } : {}),
            ...(phone ? { phone } : {}),
            ...(data.hasConsent
              ? {
                  consent_email: Boolean(email),
                  consent_sms: Boolean(phone),
                  consent_whatsapp: Boolean(phone),
                }
              : {}),
            notes: `Imported via loyalty CSV${balance > 0 ? ` · Old balance: ${balance}` : ""}`,
            ...(birthday ? { custom: { birthday } } : {}),
          })
          .select("id")
          .single();
        if (res.error) {
          skipped++;
          if (problems.length < 20) problems.push(`Row ${rowNum}: ${res.error.message}`);
          continue;
        }
        if (res.data?.id) {
          await upsertConsent({ customerId: res.data.id, email, phone, birthday });
        }
      }
      imported++;
    }

    const { error: importLogErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: data.businessId,
      card_kind: "import",
      card_code: "CSV",
      tx_type: "adjust",
      amount: imported,
      balance_after: 0,
      title: `CSV imported ${imported} (${skipped} skipped)`,
      idempotency_key: `csv-import:${crypto.randomUUID()}`,
      created_by: context.userId,
    });
    if (importLogErr) console.error("[importLoyaltyCsv] log insert failed", importLogErr.message);

    return { imported, skipped, totalRows: dataRows.length, mapping: map, problems };
  });

export const deleteSpinProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_spin_programs")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteSpinCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_spin_cards")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteChallengeProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_challenge_programs")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteChallengeCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_challenge_cards")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteLoyaltyGift = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_gifts")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
