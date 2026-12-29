// Narrow public server functions for customer Spin-to-Win (/spin/$code) and Challenge Streak (/challenge/$code) cards.
// Uses service-role strictly with exact card code lookup, business open check, non-secret projection (no phone_key),
// rate limiting, and conditional balance update for atomic spins.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { asUntypedDb } from "./untyped-db";
import { callerCoordsSchema } from "./premises-geofence";
import {
  isBlankPrize,
  reviewChallengeStreak,
  restDaysRemaining,
  selectWeightedPrize,
  type ChallengeLayout,
  type ChallengeProgress,
  type RestPeriod,
  type SpinPrize,
} from "./stamppass-rules";

const codeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{6,12}$/)
  .transform((s) => s.toUpperCase());

function firstNameOf(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) return "Guest";
  return trimmed.split(/\s+/)[0] || "Guest";
}

function isBusinessOpen(
  biz: { deleted_at?: string | null; account_status?: string | null } | null | undefined,
): boolean {
  if (!biz) return false;
  if (biz.deleted_at) return false;
  const s = (biz.account_status ?? "").toLowerCase();
  return s !== "suspended" && s !== "archived" && s !== "inactive";
}

function localToday(now: Date, timeZone?: string | null): string {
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
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  } catch {
    // Fall back to UTC if timezone is invalid.
  }
  return now.toISOString().slice(0, 10);
}

export type PublicSpinCard = {
  code: string;
  first_name: string;
  visits_balance: number;
  total_spins: number;
  frozen: boolean;
  program_id: string;
  program_name: string;
  description: string;
  visits_per_spin: number;
  prizes: SpinPrize[];
  color: string;
  allow_phone_spin: boolean;
  double_days: number[];
  active: boolean;
  business_id: string;
  business_name: string;
  logo_url: string | null;
  history: { title: string; tx_type: string; amount: number; at: string }[];
  gifts: { id: string; title: string; redeemed_at: string | null; expires_at: string }[];
};

export type PublicChallengeCard = {
  code: string;
  first_name: string;
  balance: number;
  completed_count: number;
  frozen: boolean;
  progress: ChallengeProgress;
  today_str: string;
  lost_streak: number;
  rest_remaining: number;
  program_id: string;
  program_name: string;
  reward: string;
  days: number;
  layout: ChallengeLayout;
  rest_per: RestPeriod;
  rest_days: number;
  closed_days: number[];
  finish_label: string | null;
  finish_url: string | null;
  color: string;
  allow_phone_redeem: boolean;
  active: boolean;
  business_id: string;
  business_name: string;
  logo_url: string | null;
  history: { title: string; tx_type: string; amount: number; at: string }[];
};

export const getPublicSpinCard = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: codeSchema }).parse(d))
  .handler(async ({ data }): Promise<PublicSpinCard | null> => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`spin-read:${ip}`).digest("hex");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "spin-read", _limit: 60, _minutes: 10 });
    if (gate.error || !gate.data) throw new Error("Too many requests. Please try again shortly.");
    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow, error: cardErr } = await db
      .from("loyalty_spin_cards")
      .select("id, program_id, business_id, code, customer_name, visits_balance, total_spins, frozen")
      .eq("code", data.code)
      .maybeSingle();
    if (cardErr) { console.error("[getPublicSpinCard] card lookup failed", cardErr.message); throw new Error("Couldn't load spin card right now."); }
    if (!cardRow) return null;
    const card = cardRow as {
      id: string;
      program_id: string;
      business_id: string;
      code: string;
      customer_name: string;
      visits_balance: number;
      total_spins: number;
      frozen?: boolean;
    };

    const [bizRes, progRes, txRes, giftsRes] = await Promise.all([
      db
        .from("businesses")
        .select("name, logo_url, deleted_at, account_status")
        .eq("id", card.business_id)
        .maybeSingle(),
      db
        .from("loyalty_spin_programs")
        .select("id, name, description, visits_per_spin, prizes, color, allow_phone_spin, double_days, active")
        .eq("id", card.program_id)
        .maybeSingle(),
      db
        .from("loyalty_transactions_ext")
        .select("title, tx_type, amount, created_at")
        .eq("business_id", card.business_id)
        .eq("card_kind", "spin")
        .eq("card_code", card.code)
        .order("created_at", { ascending: false })
        .limit(12),
      db
        .from("loyalty_gifts")
        .select("id, title, redeemed_at, expires_at")
        .eq("business_id", card.business_id)
        .eq("card_kind", "spin")
        .eq("card_code", card.code)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    const biz = bizRes.data as {
      name?: string;
      logo_url?: string | null;
      deleted_at?: string | null;
      account_status?: string | null;
    } | null;
    const prog = progRes.data as {
      id: string;
      name: string;
      description?: string;
      visits_per_spin: number;
      prizes?: SpinPrize[];
      color?: string;
      allow_phone_spin?: boolean;
      double_days?: number[];
      active?: boolean;
    } | null;
    if (!isBusinessOpen(biz) || !prog) return null;

    return {
      code: card.code,
      first_name: firstNameOf(card.customer_name),
      visits_balance: Number(card.visits_balance ?? 0),
      total_spins: Number(card.total_spins ?? 0),
      frozen: card.frozen === true,
      program_id: prog.id,
      program_name: prog.name,
      description: prog.description ?? "",
      visits_per_spin: Math.max(1, Number(prog.visits_per_spin ?? 3)),
      prizes: Array.isArray(prog.prizes) ? prog.prizes : [],
      color: prog.color || "#5574FF",
      allow_phone_spin: prog.allow_phone_spin === true,
      double_days: Array.isArray(prog.double_days) ? prog.double_days : [],
      active: prog.active !== false,
      business_id: card.business_id,
      business_name: biz?.name || "Business",
      logo_url: biz?.logo_url ?? null,
      history: ((txRes.data ?? []) as { title: string; tx_type: string; amount: number; created_at: string }[]).map(
        (t) => ({
          title: t.title,
          tx_type: t.tx_type,
          amount: Number(t.amount ?? 0),
          at: t.created_at,
        }),
      ),
      gifts: (giftsRes.data ?? []) as { id: string; title: string; redeemed_at: string | null; expires_at: string }[],
    };
  });

export const playPublicSpinWheel = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ code: codeSchema, coords: callerCoordsSchema.nullable().optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`spin-play:${ip}`).digest("hex");
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "spin-play",
      _limit: 15,
      _minutes: 10,
    });
    if (allowed.error) throw new Error("Spin wheel is temporarily unavailable. Please try again.");
    if (!allowed.data) throw new Error("Too many spin requests. Please wait a few minutes.");

    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow } = await db
      .from("loyalty_spin_cards")
      .select("id, program_id, business_id, code, customer_name, visits_balance, total_spins, frozen")
      .eq("code", data.code)
      .maybeSingle();
    if (!cardRow) throw new Error("Spin card not found.");
    const card = cardRow as {
      id: string;
      program_id: string;
      business_id: string;
      code: string;
      customer_name: string;
      visits_balance: number;
      total_spins: number;
      frozen?: boolean;
    };
    if (card.frozen === true) throw new Error("This card is on hold right now.");

    const [bizRes, progRes] = await Promise.all([
      db
        .from("businesses")
        .select("deleted_at, account_status")
        .eq("id", card.business_id)
        .maybeSingle(),
      db
        .from("loyalty_spin_programs")
        .select("id, visits_per_spin, prizes, allow_phone_spin, active")
        .eq("id", card.program_id)
        .maybeSingle(),
    ]);
    const biz = bizRes.data as { deleted_at?: string | null; account_status?: string | null } | null;
    if (!isBusinessOpen(biz)) throw new Error("This business is currently unavailable.");

    const prog = progRes.data as {
      id: string;
      visits_per_spin: number;
      prizes?: SpinPrize[];
      allow_phone_spin?: boolean;
      active?: boolean;
    } | null;
    if (!prog || prog.active === false) throw new Error("This Spin-to-Win programme is paused.");
    if (prog.allow_phone_spin !== true) {
      throw new Error("Please ask the counter staff to spin this wheel for you.");
    }

    const cost = Math.max(1, Number(prog.visits_per_spin ?? 3));
    const currentBalance = Number(card.visits_balance ?? 0);
    if (currentBalance < cost) {
      throw new Error(`Need ${cost - currentBalance} more visit(s) to spin.`);
    }

    const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
    await requireCallerWithinBusinessPremises({
      businessId: card.business_id,
      feature: "loyalty",
      coords: data.coords,
    });

    const prizes = (Array.isArray(prog.prizes) ? prog.prizes : []).filter(
      (p) => p.title.trim().length > 0 && Number(p.weight) > 0,
    );
    const totalWeight = prizes.reduce((sum, p) => sum + Math.max(0, Number(p.weight || 0)), 0);
    if (totalWeight <= 0) throw new Error("This wheel has no prizes configured yet.");

    const ticket = crypto.randomInt(1, Math.max(2, totalWeight + 1));
    const picked = selectWeightedPrize(prizes, ticket);
    const blank = isBlankPrize(picked.prize);
    const nextBalance = currentBalance - cost;
    const nowIso = new Date().toISOString();

    // Conditional update acts as an atomic CAS guard so concurrent requests cannot double-spend visits.
    const { data: updated, error: updErr } = await db
      .from("loyalty_spin_cards")
      .update({
        visits_balance: nextBalance,
        total_spins: Number(card.total_spins ?? 0) + 1,
        updated_at: nowIso,
      })
      .eq("id", card.id)
      .eq("visits_balance", currentBalance)
      .gte("visits_balance", cost)
      .neq("frozen", true)
      .select("id")
      .maybeSingle();
    if (updErr) {
      console.error("[playPublicSpinWheel] update failed", updErr);
      throw new Error("Could not complete spin. Please try again.");
    }
    if (!updated) throw new Error("Your balance changed. Please refresh and try again.");

    let giftId: string | null = null;
    if (!blank) {
      const { data: gift, error: giftErr } = await db
        .from("loyalty_gifts")
        .insert({
          business_id: card.business_id,
          card_kind: "spin",
          card_code: card.code,
          customer_name: card.customer_name,
          title: picked.prize.title,
          source: "phone_spin",
          expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        })
        .select("id")
        .single();
      if (giftErr) {
        console.error("[playPublicSpinWheel] gift insert failed — refunding spin balance", giftErr.message);
        await db
          .from("loyalty_spin_cards")
          .update({ visits_balance: currentBalance, total_spins: Number(card.total_spins ?? 0), updated_at: new Date().toISOString() })
          .eq("id", card.id)
          .eq("business_id", card.business_id)
          .eq("visits_balance", nextBalance);
        throw new Error("Could not issue your prize right now — your visits were kept. Please try again.");
      }
      giftId = (gift as { id?: string } | null)?.id ?? null;
    }

    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: card.business_id,
      card_kind: "spin",
      card_code: card.code,
      tx_type: "spin",
      amount: -cost,
      balance_after: nextBalance,
      title: picked.prize.title,
      by_customer_phone: true,
      idempotency_key: `phone-spin:${card.id}:${crypto.randomUUID()}`,
      meta: { prize_index: picked.index, blank, ...(giftId ? { prize_gift: giftId } : {}) },
    });
    if (txErr) console.error("[playPublicSpinWheel] tx insert failed", txErr.message);

    return {
      prize: picked.prize,
      prizeIndex: picked.index,
      blank,
      balance: nextBalance,
      giftId,
    };
  });

export const getPublicChallengeCard = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: codeSchema }).parse(d))
  .handler(async ({ data }): Promise<PublicChallengeCard | null> => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`chal-read:${ip}`).digest("hex");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "challenge-read", _limit: 60, _minutes: 10 });
    if (gate.error || !gate.data) throw new Error("Too many requests. Please try again shortly.");
    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow, error: cardErr } = await db
      .from("loyalty_challenge_cards")
      .select("id, program_id, business_id, code, customer_name, balance, completed_count, progress, frozen")
      .eq("code", data.code)
      .maybeSingle();
    if (cardErr) { console.error("[getPublicChallengeCard] card lookup failed", cardErr.message); throw new Error("Couldn't load challenge card right now."); }
    if (!cardRow) return null;
    const card = cardRow as {
      id: string;
      program_id: string;
      business_id: string;
      code: string;
      customer_name: string;
      balance: number;
      completed_count?: number;
      progress?: ChallengeProgress | null;
      frozen?: boolean;
    };

    const [bizRes, progRes, txRes] = await Promise.all([
      db
        .from("businesses")
        .select("name, logo_url, timezone, deleted_at, account_status")
        .eq("id", card.business_id)
        .maybeSingle(),
      db
        .from("loyalty_challenge_programs")
        .select("id, name, reward, days, layout, rest_per, rest_days, closed_days, finish_label, finish_url, color, allow_phone_redeem, active")
        .eq("id", card.program_id)
        .maybeSingle(),
      db
        .from("loyalty_transactions_ext")
        .select("title, tx_type, amount, created_at")
        .eq("business_id", card.business_id)
        .eq("card_kind", "challenge")
        .eq("card_code", card.code)
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

    const biz = bizRes.data as {
      name?: string;
      logo_url?: string | null;
      timezone?: string | null;
      deleted_at?: string | null;
      account_status?: string | null;
    } | null;
    const prog = progRes.data as {
      id: string;
      name: string;
      reward: string;
      days: number;
      layout?: ChallengeLayout;
      rest_per?: RestPeriod;
      rest_days?: number;
      closed_days?: number[];
      finish_label?: string | null;
      finish_url?: string | null;
      color?: string;
      allow_phone_redeem?: boolean;
      active?: boolean;
    } | null;
    if (!isBusinessOpen(biz) || !prog) return null;

    const todayStr = localToday(new Date(), biz?.timezone);
    const rules = {
      days: Math.max(1, Number(prog.days ?? 14)),
      restPer: (prog.rest_per === "total" ? "total" : "week") as RestPeriod,
      restDays: Number(prog.rest_days ?? 1),
      closedDays: Array.isArray(prog.closed_days) ? prog.closed_days : [],
    };
    const caught = reviewChallengeStreak({
      rules,
      progress: (card.progress ?? {}) as ChallengeProgress,
      balance: Number(card.balance ?? 0),
      todayStr,
    });

    return {
      code: card.code,
      first_name: firstNameOf(card.customer_name),
      balance: caught.balance,
      completed_count: Number(card.completed_count ?? 0),
      frozen: card.frozen === true,
      progress: caught.progress,
      today_str: todayStr,
      lost_streak: caught.lostStreak,
      rest_remaining: restDaysRemaining(rules, caught.progress, todayStr),
      program_id: prog.id,
      program_name: prog.name,
      reward: prog.reward,
      days: rules.days,
      layout: prog.layout ?? "weeks",
      rest_per: rules.restPer,
      rest_days: rules.restDays,
      closed_days: rules.closedDays,
      finish_label: prog.finish_label ?? null,
      finish_url: prog.finish_url && /^https:\/\//i.test(prog.finish_url) ? prog.finish_url : null,
      color: prog.color || "#5574FF",
      allow_phone_redeem: prog.allow_phone_redeem === true,
      active: prog.active !== false,
      business_id: card.business_id,
      business_name: biz?.name || "Business",
      logo_url: biz?.logo_url ?? null,
      history: ((txRes.data ?? []) as { title: string; tx_type: string; amount: number; created_at: string }[]).map(
        (t) => ({
          title: t.title,
          tx_type: t.tx_type,
          amount: Number(t.amount ?? 0),
          at: t.created_at,
        }),
      ),
    };
  });

/** StampPass 1.4.1: customer swipes to claim a won Spin-to-Win / bonus gift right in front of staff. */
export const redeemPublicGift = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code: codeSchema,
        giftId: z.string().uuid(),
        coords: callerCoordsSchema.nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`gift-redeem:${ip}`).digest("hex");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "gift-redeem", _limit: 20, _minutes: 10 });
    if (gate.error) throw new Error("Gift redemption is temporarily unavailable.");
    if (!gate.data) throw new Error("Too many redeem attempts. Please wait a few minutes.");
    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow, error: cardErr } = await db
      .from("loyalty_spin_cards")
      .select("id, program_id, business_id, code, frozen")
      .eq("code", data.code)
      .maybeSingle();
    if (cardErr) throw new Error("Could not verify card right now.");
    if (!cardRow) throw new Error("Card not found.");
    const card = cardRow as { id: string; program_id: string; business_id: string; code: string; frozen?: boolean };
    if (card.frozen) throw new Error("This card is on hold right now.");
    const { data: biz } = await db
      .from("businesses")
      .select("deleted_at, account_status")
      .eq("id", card.business_id)
      .maybeSingle();
    if (!isBusinessOpen(biz as { deleted_at?: string | null; account_status?: string | null } | null)) {
      throw new Error("This business is currently unavailable.");
    }
    const { data: prog } = await db
      .from("loyalty_spin_programs")
      .select("allow_phone_spin, active")
      .eq("id", card.program_id)
      .maybeSingle();
    if (!prog || (prog as { active?: boolean }).active === false) throw new Error("This programme is paused.");
    if ((prog as { allow_phone_spin?: boolean }).allow_phone_spin !== true) {
      throw new Error("Please ask counter staff to hand over this gift.");
    }
    const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
    await requireCallerWithinBusinessPremises({
      businessId: card.business_id,
      feature: "loyalty",
      coords: data.coords,
    });
    const nowIso = new Date().toISOString();
    const { data: gift, error } = await db
      .from("loyalty_gifts")
      .update({ redeemed_at: nowIso, redeemed_by_phone: true })
      .eq("id", data.giftId)
      .eq("business_id", card.business_id)
      .eq("card_code", card.code)
      .is("redeemed_at", null)
      .gt("expires_at", nowIso)
      .select("id, title")
      .maybeSingle();
    if (error) throw new Error("Could not redeem gift right now.");
    if (!gift) throw new Error("This gift was already used or expired.");
    const g = gift as { id: string; title: string };
    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: card.business_id,
      card_kind: "gift",
      card_code: card.code,
      tx_type: "redeem",
      amount: -1,
      balance_after: 0,
      title: `Gift claimed: ${g.title}`,
      by_customer_phone: true,
      idempotency_key: `phone-gift:${g.id}`,
    });
    if (txErr) console.error("[redeemPublicGift] tx insert failed", txErr.message);
    return { ok: true as const, giftId: g.id, title: g.title, redeemedAt: nowIso };
  });

/** StampPass 1.4.1: customer swipes to claim a completed Challenge reward in front of staff. */
export const redeemPublicChallengeReward = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ code: codeSchema, coords: callerCoordsSchema.nullable().optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`chal-redeem:${ip}`).digest("hex");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "challenge-redeem", _limit: 20, _minutes: 10 });
    if (gate.error) throw new Error("Reward redemption is temporarily unavailable.");
    if (!gate.data) throw new Error("Too many redeem attempts. Please wait a few minutes.");
    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow, error: cardErr } = await db
      .from("loyalty_challenge_cards")
      .select("id, program_id, business_id, code, balance, completed_count, frozen")
      .eq("code", data.code)
      .maybeSingle();
    if (cardErr) throw new Error("Could not verify challenge card right now.");
    if (!cardRow) throw new Error("Challenge card not found.");
    const card = cardRow as { id: string; program_id: string; business_id: string; code: string; balance: number; completed_count?: number; frozen?: boolean };
    if (card.frozen) throw new Error("This card is on hold right now.");
    const { data: biz } = await db
      .from("businesses")
      .select("deleted_at, account_status")
      .eq("id", card.business_id)
      .maybeSingle();
    if (!isBusinessOpen(biz as { deleted_at?: string | null; account_status?: string | null } | null)) {
      throw new Error("This business is currently unavailable.");
    }
    const { data: progRow } = await db
      .from("loyalty_challenge_programs")
      .select("days, reward, allow_phone_redeem, active")
      .eq("id", card.program_id)
      .maybeSingle();
    const prog = progRow as { days?: number; reward?: string; allow_phone_redeem?: boolean; active?: boolean } | null;
    if (!prog || prog.active === false) throw new Error("This challenge is paused.");
    if (prog.allow_phone_redeem !== true) {
      throw new Error("Please ask counter staff to redeem this reward.");
    }
    const targetDays = Math.max(1, Number(prog.days ?? 14));
    if (Number(card.balance ?? 0) < targetDays) throw new Error("Challenge is not complete yet.");
    const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
    await requireCallerWithinBusinessPremises({
      businessId: card.business_id,
      feature: "loyalty",
      coords: data.coords,
    });
    const nowIso = new Date().toISOString();
    const { data: updated, error } = await db
      .from("loyalty_challenge_cards")
      .update({
        balance: 0,
        completed_count: Number(card.completed_count ?? 0) + 1,
        progress: { finished: true },
        updated_at: nowIso,
      })
      .eq("id", card.id)
      .eq("business_id", card.business_id)
      .gte("balance", targetDays)
      .neq("frozen", true)
      .select("id")
      .maybeSingle();
    if (error || !updated) throw new Error("Reward already claimed or balance changed.");
    const { error: txErr } = await db.from("loyalty_transactions_ext").insert({
      business_id: card.business_id,
      card_kind: "challenge",
      card_code: card.code,
      tx_type: "redeem",
      amount: -targetDays,
      balance_after: 0,
      title: `Challenge reward claimed: ${prog.reward ?? "Reward"}`,
      by_customer_phone: true,
      idempotency_key: `phone-chal:${card.id}:${crypto.randomUUID()}`,
    });
    if (txErr) console.error("[redeemPublicChallengeReward] tx insert failed", txErr.message);
    return { ok: true as const, reward: prog.reward ?? "Reward", completedCount: Number(card.completed_count ?? 0) + 1 };
  });

/** StampPass 1.4.1: customer swipes to use a ready Stamp Card reward in front of staff (only when allow_phone_redeem is enabled). */
export const redeemPublicStampReward = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ code: codeSchema, coords: callerCoordsSchema.nullable().optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = crypto.createHash("sha256").update(`stamp-redeem:${ip}`).digest("hex");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "stamp-redeem", _limit: 20, _minutes: 10 });
    if (gate.error) throw new Error("Reward redemption is temporarily unavailable.");
    if (!gate.data) throw new Error("Too many redeem attempts. Please wait a few minutes.");
    const db = asUntypedDb(supabaseAdmin);
    const { data: cardRow, error: cardErr } = await db
      .from("loyalty_cards")
      .select("id, program_id, business_id, code, rewards_available, rewards_redeemed, frozen_at")
      .eq("code", data.code)
      .maybeSingle();
    if (cardErr) throw new Error("Could not verify stamp card right now.");
    if (!cardRow) throw new Error("Stamp card not found.");
    const card = cardRow as { id: string; program_id: string; business_id: string; code: string; rewards_available: number; rewards_redeemed: number; frozen_at?: string | null };
    if (card.frozen_at) throw new Error("This card is on hold right now.");
    const { data: biz } = await db
      .from("businesses")
      .select("deleted_at, account_status")
      .eq("id", card.business_id)
      .maybeSingle();
    if (!isBusinessOpen(biz as { deleted_at?: string | null; account_status?: string | null } | null)) {
      throw new Error("This business is currently unavailable.");
    }
    const [progRes, enhRes] = await Promise.all([
      db.from("loyalty_programs").select("reward, active").eq("id", card.program_id).maybeSingle(),
      db.from("loyalty_card_enhancements").select("allow_phone_redeem").eq("program_id", card.program_id).maybeSingle(),
    ]);
    const prog = progRes.data as { reward?: string; active?: boolean } | null;
    if (!prog || prog.active === false) throw new Error("This programme is paused.");
    const enh = enhRes.data as { allow_phone_redeem?: boolean } | null;
    if (!enh || enh.allow_phone_redeem !== true) {
      throw new Error("Please ask counter staff to redeem this reward.");
    }
    const avail = Number(card.rewards_available ?? 0);
    if (avail < 1) throw new Error("No reward ready to redeem yet.");
    const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
    await requireCallerWithinBusinessPremises({
      businessId: card.business_id,
      feature: "loyalty",
      coords: data.coords,
    });
    const { data: updated, error } = await db
      .from("loyalty_cards")
      .update({
        rewards_available: avail - 1,
        rewards_redeemed: Number(card.rewards_redeemed ?? 0) + 1,
      })
      .eq("id", card.id)
      .eq("business_id", card.business_id)
      .eq("rewards_available", avail)
      .is("frozen_at", null)
      .select("id")
      .maybeSingle();
    if (error || !updated) throw new Error("Card balance changed. Please refresh.");
    const [evRes, txRes] = await Promise.all([
      db.from("loyalty_card_events").insert({
        card_id: card.id,
        business_id: card.business_id,
        kind: "redeem",
        amount: -1,
        note: "Used on customer's phone",
      }),
      db.from("loyalty_transactions_ext").insert({
        business_id: card.business_id,
        card_kind: "stamp",
        card_code: card.code,
        tx_type: "redeem",
        amount: -1,
        balance_after: avail - 1,
        title: `Reward used on phone: ${prog.reward ?? "Reward"}`,
        by_customer_phone: true,
        idempotency_key: `phone-stamp:${card.id}:${crypto.randomUUID()}`,
      }),
    ]);
    if (evRes.error) console.error("[redeemPublicStampReward] event insert failed", evRes.error.message);
    if (txRes.error) console.error("[redeemPublicStampReward] tx insert failed", txRes.error.message);
    try {
      const { pushAppleCardUpdates, syncGoogleCard } = await import("./wallet.server");
      const { googleConfig } = await import("./wallet-config.server");
      const g = googleConfig();
      if (g) await syncGoogleCard(supabaseAdmin as never, g, card.id).catch(() => undefined);
      await pushAppleCardUpdates(supabaseAdmin as never, card.id).catch(() => undefined);
    } catch {
      // Best-effort wallet sync after redemption.
    }
    return {
      ok: true as const,
      rewardsAvailable: avail - 1,
      rewardsRedeemed: Number(card.rewards_redeemed ?? 0) + 1,
      reward: prog.reward ?? "Reward",
    };
  });
