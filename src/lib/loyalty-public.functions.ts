import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { BusinessThemeChoice } from "./theme";
import { countryLocale } from "./world-locale";

async function loadThemeForProgram(programId: string): Promise<BusinessThemeChoice | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadPublicBusinessTheme } = await import("./public-review.server");
    const { data } = await supabaseAdmin
      .from("loyalty_programs")
      .select("business_id")
      .eq("id", programId)
      .maybeSingle();
    return data?.business_id ? await loadPublicBusinessTheme(data.business_id) : null;
  } catch {
    return null;
  }
}

async function loadThemeForTableCode(
  table: "loyalty_visit_packs" | "customer_vouchers",
  code: string,
): Promise<BusinessThemeChoice | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadPublicBusinessTheme } = await import("./public-review.server");
    const { data } = await supabaseAdmin
      .from(table)
      .select("business_id")
      .eq("code", code)
      .maybeSingle();
    return data?.business_id ? await loadPublicBusinessTheme(data.business_id) : null;
  } catch {
    return null;
  }
}

export type PublicJoinQuestion = { label: string; type: "text" | "choice"; required: boolean; options: string };
export type PublicStampProgram = {
  id: string; name: string; description: string; reward: string; stamps_required: number; color: string; business_name: string; logo_url: string | null;
  referral_enabled?: boolean; friend_bonus_stamps?: number;
  stamp_style?: "ink_seal" | "badge" | "postage"; bg_pattern?: "none" | "rings" | "grid" | "dots" | "stripes" | "waves";
  icon?: string; shape?: "circle" | "square" | "none"; watermark?: boolean; palette_json?: Record<string, string>; cover_image_url?: string;
  terms_text?: string; join_headline?: string; join_welcome?: string; welcome_bonus?: number;
  phone_mode?: "required" | "optional" | "hidden"; phone_label?: "phone" | "whatsapp"; email_mode?: "required" | "optional" | "hidden"; birthday_mode?: "optional" | "hidden";
  extra_questions_json?: PublicJoinQuestion[];
  business_theme?: BusinessThemeChoice | null;
};
export type PublicStampCard = {
  code: string; first_name: string; stamps: number; rewards_available: number; rewards_redeemed: number; program_name: string; reward: string; stamps_required: number; color: string; active: boolean; business_name: string; logo_url: string | null;
  program_id: string; ref_code: string; referral_enabled: boolean; referrer_bonus_stamps: number; friend_bonus_stamps: number; friends_joined: number; friends_rewarded: number; in_wallet: boolean; frozen?: boolean;
  stamp_style?: "ink_seal" | "badge" | "postage"; bg_pattern?: "none" | "rings" | "grid" | "dots" | "stripes" | "waves"; treat_at?: number | null; treat?: string | null; double_days?: number[]; allow_phone_redeem?: boolean;
  icon?: string; shape?: "circle" | "square" | "none"; watermark?: boolean; palette_json?: Record<string, string>; cover_image_url?: string; terms_text?: string; expire_after_days?: number;
  business_theme?: BusinessThemeChoice | null;
};

/** Join page: active programme of a publicly listed business, read with the public key. */
export const getStampProgram = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ programId: z.string().uuid() }).parse(d))
  .handler(async ({ data }): Promise<PublicStampProgram | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("loyalty_program_public", { _program_id: data.programId });
    if (error) { console.error("loyalty_program_public", error.message); return null; }
    const program = (row as PublicStampProgram | null) ?? null;
    if (!program) return null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { asUntypedDb } = await import("./untyped-db");
      const { data: enh } = await asUntypedDb(supabaseAdmin)
        .from("loyalty_card_enhancements")
        .select("stamp_style, bg_pattern, icon, shape, watermark, palette_json, cover_image_url, terms_text, join_headline, join_welcome, welcome_bonus, phone_mode, phone_label, email_mode, birthday_mode, extra_questions_json")
        .eq("program_id", program.id)
        .maybeSingle();
      if (enh) Object.assign(program, enh as Record<string, unknown>);
    } catch {
      // Non-fatal fallback to base program metadata.
    }
    program.business_theme = await loadThemeForProgram(program.id);
    return program;
  });

/** Customer's own card by its private code (first name only). */
export const getStampCard = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<PublicStampCard | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("loyalty_card_public", { _code: data.code });
    if (error) { console.error("loyalty_card_public", error.message); return null; }
    const card = (row as PublicStampCard | null) ?? null;
    if (!card) return null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { asUntypedDb } = await import("./untyped-db");
      const { data: enh } = await asUntypedDb(supabaseAdmin)
        .from("loyalty_card_enhancements")
        .select("treat_at, treat, double_days, stamp_style, bg_pattern, allow_phone_redeem, icon, shape, watermark, palette_json, cover_image_url, terms_text, expire_after_days")
        .eq("program_id", card.program_id)
        .maybeSingle();
      if (enh) {
        const e = enh as Record<string, unknown>;
        card.treat_at = (e["treat_at"] as number | null | undefined) ?? null;
        card.treat = (e["treat"] as string | null | undefined) ?? null;
        card.double_days = Array.isArray(e["double_days"]) ? (e["double_days"] as number[]) : [];
        card.stamp_style = (e["stamp_style"] as PublicStampCard["stamp_style"]) ?? "ink_seal";
        card.bg_pattern = (e["bg_pattern"] as PublicStampCard["bg_pattern"]) ?? "none";
        card.allow_phone_redeem = e["allow_phone_redeem"] !== false;
        if (typeof e["icon"] === "string") card.icon = e["icon"];
        if (e["shape"] === "circle" || e["shape"] === "square" || e["shape"] === "none") card.shape = e["shape"];
        if (typeof e["watermark"] === "boolean") card.watermark = e["watermark"];
        if (e["palette_json"] && typeof e["palette_json"] === "object") card.palette_json = e["palette_json"] as Record<string, string>;
        if (typeof e["cover_image_url"] === "string") card.cover_image_url = e["cover_image_url"];
        if (typeof e["terms_text"] === "string") card.terms_text = e["terms_text"];
        if (typeof e["expire_after_days"] === "number") card.expire_after_days = e["expire_after_days"];
      }
    } catch {
      // Non-fatal: card still renders cleanly with defaults if enhancement row isn't created yet.
    }
    card.business_theme = await loadThemeForProgram(card.program_id);
    return card;
  });

/** Join a stamp card. No login; rate-limited per hashed IP (10 per 10 minutes). Joining again with the same mobile returns the same card. */
export const joinStampCard = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    programId: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().min(10).max(20),
    ref: z.string().trim().regex(/^[A-Za-z0-9]{4,12}$/).optional(),
    src: z.string().trim().max(40).optional(),
    email: z.string().trim().max(255).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email").optional(),
    birthday: z.string().trim().max(20).refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{2}-\d{2}$/.test(v), "Invalid birthday").optional(),
    answers: z.record(z.string(), z.string().max(300)).optional(),
  }).parse(d))
  .handler(async ({ data }): Promise<{ code: string } | { error: string }> => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`loyalty-join:${ip}`)))).map((v) => v.toString(16).padStart(2, "0")).join("");
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "loyalty-join", _limit: 10, _minutes: 10 });
    if (allowed.error) return { error: "unavailable" };
    if (!allowed.data) return { error: "limited" };
    const { data: code, error } = await supabaseAdmin.rpc("loyalty_enroll_ref", { _program_id: data.programId, _name: data.name, _phone: data.phone, _ref: data.ref ?? "" });
    if (error || typeof code !== "string") {
      if (error?.message.includes("loyalty_stamp_cards_disabled")) return { error: "program_unavailable" };
      // "already_joined" gets the same neutral answer as other refusals so the form never reveals who has a card.
      if (error?.message.includes("already_joined")) return { error: "join_unconfirmed" };
      const known = ["program_unavailable", "invalid_name", "invalid_phone"].find((k) => error?.message.includes(k));
      if (!known) console.error("loyalty_enroll", error?.message);
      return { error: known ?? "join_unconfirmed" };
    }
    try {
      const { asUntypedDb } = await import("./untyped-db");
      const udb = asUntypedDb(supabaseAdmin);
      const { data: prog, error: progErr } = await supabaseAdmin.from("loyalty_programs").select("business_id, stamps_required").eq("id", data.programId).maybeSingle();
      if (progErr) console.error("joinStampCard program lookup failed", progErr.message);
      if (prog?.business_id) {
        // Save optional email/birthday/extra-question answers
        if (data.email || data.birthday || (data.answers && Object.keys(data.answers).length > 0)) {
          const { error: ansErr } = await udb.from("loyalty_card_join_answers").upsert(
            {
              business_id: prog.business_id,
              program_id: data.programId,
              card_code: code,
              email: data.email ?? "",
              birthday: data.birthday ?? "",
              answers_json: data.answers ?? {},
              updated_at: new Date().toISOString(),
            },
            { onConflict: "program_id,card_code" },
          );
          if (ansErr) console.error("joinStampCard answers upsert failed", ansErr.message);
        }
        // Grant one-time welcome bonus stamps on brand-new cards (CAS guarded on total_stamps === 0)
        const { data: enh, error: enhErr } = await udb
          .from<{ welcome_bonus?: number }>("loyalty_card_enhancements")
          .select("welcome_bonus")
          .eq("program_id", data.programId)
          .maybeSingle();
        if (enhErr) console.error("joinStampCard enhancements lookup failed", enhErr.message);
        const bonus = Math.min(50, Math.max(0, Number(enh?.welcome_bonus ?? 0)));
        if (bonus > 0) {
          const required = Math.max(1, Number((prog as { stamps_required?: number }).stamps_required ?? 10));
          const bonusRewards = Math.floor(bonus / required);
          const bonusStamps = bonus % required;
          const { data: cardRow, error: cardErr } = await supabaseAdmin
            .from("loyalty_cards")
            .select("id, total_stamps")
            .eq("code", code)
            .eq("business_id", prog.business_id)
            .maybeSingle();
          if (cardErr) console.error("joinStampCard card lookup failed", cardErr.message);
          if (cardRow && Number(cardRow.total_stamps ?? 0) === 0) {
            const { data: updated, error: updErr } = await supabaseAdmin
              .from("loyalty_cards")
              .update({
                stamps: bonusStamps,
                total_stamps: bonus,
                ...(bonusRewards > 0 ? { rewards_available: bonusRewards } : {}),
              })
              .eq("id", cardRow.id)
              .eq("business_id", prog.business_id)
              .eq("total_stamps", 0)
              .select("id")
              .maybeSingle();
            if (updErr) console.error("joinStampCard welcome bonus failed", updErr.message);
            if (updated?.id) {
              const { error: evErr } = await supabaseAdmin.from("loyalty_card_events").insert({
                business_id: prog.business_id,
                card_id: cardRow.id,
                kind: "bonus",
                amount: bonus,
                note: "Welcome bonus stamps",
              });
              if (evErr) console.error("joinStampCard welcome bonus event failed", evErr.message);
            }
          }
        }
        const cleanSrc = (data.src ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
        const { error: trackErr } = await supabaseAdmin.rpc("track_loyalty_share_event" as never, {
          _business_id: prog.business_id,
          _event: "joined",
          _program_id: data.programId,
          _channel: data.ref ? "referral" : (cleanSrc || "direct"),
          _source: cleanSrc || (data.ref ? "referral" : "direct"),
          _visitor_hash: visitor,
        } as never);
        if (trackErr) console.error("joinStampCard track event failed", trackErr.message);
      }
    } catch (e) {
      // Non-fatal: never block card enrollment if bonus/answers/analytics fail.
      console.error("joinStampCard post-enroll error", e instanceof Error ? e.message : String(e));
    }
    return { code };
  });

/** Public/authenticated tracker for Loyalty / StampPass join views, share clicks, card/pack/voucher views & check-in scans. */
export const recordLoyaltyShareEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/).optional(),
        programId: z.string().uuid().optional(),
        cardId: z.string().uuid().optional(),
        event: z.enum(["join_view", "share_click", "joined", "checkin_view", "card_view", "pack_view", "voucher_view", "spin_view", "challenge_view"]),
        channel: z.string().trim().max(40).default(""),
        source: z.string().trim().max(40).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { visitorHash } = await import("./visitor.server");
    const visitor = await visitorHash(`loyalty-evt:${data.businessId ?? ""}:${data.programId ?? ""}`);
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "loyalty_share_event",
      _limit: 60,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    let bizId = data.businessId ?? "";
    if (!bizId && data.programId) {
      const { data: p, error: pErr } = await supabaseAdmin.from("loyalty_programs").select("business_id").eq("id", data.programId).maybeSingle();
      if (pErr) { console.error("recordLoyaltyShareEvent program lookup failed", pErr.message); return { ok: false }; }
      bizId = p?.business_id ?? "";
    }
    if (!bizId) return { ok: false };
    const cleanChan = data.channel.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    const cleanSrc = data.source.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    const r = await supabaseAdmin.rpc("track_loyalty_share_event" as never, {
      _business_id: bizId,
      _event: data.event,
      _program_id: data.programId ?? null,
      _card_id: data.cardId ?? null,
      _channel: cleanChan,
      _source: cleanSrc,
      _visitor_hash: await visitorHash(`loyalty:${bizId}:${data.programId ?? ""}:${data.cardId ?? ""}`),
    } as never);
    if (r.error) console.error("recordLoyaltyShareEvent failed", r.error.message);
    return { ok: !r.error && Boolean(r.data) };
  });

export type PublicVisitPack = { code: string; first_name: string; visits_total: number; visits_used: number; status: string; expires_at: string | null; sold_at: string;
  program_name: string; service: string; description: string; color: string; business_name: string; logo_url: string | null; history: { kind: string; visits: number; at: string }[];
  business_theme?: BusinessThemeChoice | null };

/** Customer's own visit pack by its private code (first name only, no staff notes). */
export const getVisitPack = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<PublicVisitPack | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("visit_pack_public", { _code: data.code });
    if (error) { console.error("visit_pack_public", error.message); return null; }
    const pack = (row as PublicVisitPack | null) ?? null;
    if (!pack) return null;
    pack.business_theme = await loadThemeForTableCode("loyalty_visit_packs", data.code);
    return pack;
  });

export type PublicCustomerVoucher = { code: string; first_name: string; title: string; kind: string; discount_type: string | null; value: number | null; reward: string;
  min_order: number; terms: string; valid_from: string | null; expires_at: string | null; max_uses: number; used_count: number; status: string; issued_at: string;
  business_name: string; logo_url: string | null; history: { kind: string; at: string }[];
  currency?: string;
  business_theme?: BusinessThemeChoice | null };

/** Customer's own personal voucher by its private code (first name only, no phone, no staff notes). */
export const getCustomerVoucher = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<PublicCustomerVoucher | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("customer_voucher_public", { _code: data.code });
    if (error) { console.error("customer_voucher_public", error.message); return null; }
    const voucher = (row as PublicCustomerVoucher | null) ?? null;
    if (!voucher) return null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { loadPublicBusinessTheme } = await import("./public-review.server");
      const { data: vRow } = await supabaseAdmin.from("customer_vouchers").select("business_id").eq("code", data.code).maybeSingle();
      if (vRow?.business_id) {
        const [theme, crm, biz] = await Promise.all([
          loadPublicBusinessTheme(vRow.business_id),
          supabaseAdmin.from("crm_settings").select("currency").eq("business_id", vRow.business_id).maybeSingle(),
          supabaseAdmin.from("businesses").select("country").eq("id", vRow.business_id).maybeSingle(),
        ]);
        voucher.business_theme = theme;
        const saved = typeof crm.data?.currency === "string" ? crm.data.currency.trim() : "";
        const fromCountry = biz.data?.country ? countryLocale(biz.data.country).currency : "";
        voucher.currency = (saved || fromCountry || "INR").toUpperCase();
      }
    } catch {
      voucher.business_theme = null;
      voucher.currency = voucher.currency || "INR";
    }
    return voucher;
  });
