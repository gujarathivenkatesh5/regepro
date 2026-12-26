import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type PublicStampProgram = { id: string; name: string; description: string; reward: string; stamps_required: number; color: string; business_name: string; logo_url: string | null; referral_enabled?: boolean; friend_bonus_stamps?: number };
export type PublicStampCard = { code: string; first_name: string; stamps: number; rewards_available: number; rewards_redeemed: number; program_name: string; reward: string; stamps_required: number; color: string; active: boolean; business_name: string; logo_url: string | null;
  program_id: string; ref_code: string; referral_enabled: boolean; referrer_bonus_stamps: number; friend_bonus_stamps: number; friends_joined: number; friends_rewarded: number; in_wallet: boolean; frozen?: boolean;
  stamp_style?: "ink_seal" | "badge" | "postage"; bg_pattern?: "none" | "rings" | "grid" | "dots" | "stripes" | "waves"; treat_at?: number | null; treat?: string | null; double_days?: number[]; allow_phone_redeem?: boolean };

/** Join page: active programme of a publicly listed business, read with the public key. */
export const getStampProgram = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ programId: z.string().uuid() }).parse(d))
  .handler(async ({ data }): Promise<PublicStampProgram | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("loyalty_program_public", { _program_id: data.programId });
    if (error) { console.error("loyalty_program_public", error.message); return null; }
    return (row as PublicStampProgram | null) ?? null;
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
        .select("treat_at, treat, double_days, stamp_style, bg_pattern, allow_phone_redeem")
        .eq("program_id", card.program_id)
        .maybeSingle();
      if (enh) {
        const e = enh as {
          treat_at?: number | null;
          treat?: string | null;
          double_days?: number[];
          stamp_style?: "ink_seal" | "badge" | "postage";
          bg_pattern?: "none" | "rings" | "grid" | "dots" | "stripes" | "waves";
          allow_phone_redeem?: boolean;
        };
        card.treat_at = e.treat_at ?? null;
        card.treat = e.treat ?? null;
        card.double_days = Array.isArray(e.double_days) ? e.double_days : [];
        card.stamp_style = e.stamp_style ?? "ink_seal";
        card.bg_pattern = e.bg_pattern ?? "none";
        card.allow_phone_redeem = e.allow_phone_redeem !== false;
      }
    } catch {
      // Non-fatal: card still renders cleanly with defaults if enhancement row isn't created yet.
    }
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
      const cleanSrc = (data.src ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
      const { data: prog } = await supabaseAdmin.from("loyalty_programs").select("business_id").eq("id", data.programId).maybeSingle();
      if (prog?.business_id) {
        await supabaseAdmin.rpc("track_loyalty_share_event" as never, {
          _business_id: prog.business_id,
          _event: "joined",
          _program_id: data.programId,
          _channel: data.ref ? "referral" : (cleanSrc || "direct"),
          _source: cleanSrc || (data.ref ? "referral" : "direct"),
          _visitor_hash: visitor,
        } as never);
      }
    } catch {
      // Non-fatal: never block card enrollment if analytics insert fails.
    }
    return { code };
  });

/** Public/authenticated tracker for Loyalty / StampPass join views, share clicks, card/pack/voucher views & check-in scans. */
export const recordLoyaltyShareEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().min(4).max(40).optional(),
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
    let bizId = data.businessId ?? "";
    if (!bizId && data.programId) {
      const { data: p } = await supabaseAdmin.from("loyalty_programs").select("business_id").eq("id", data.programId).maybeSingle();
      bizId = p?.business_id ?? "";
    }
    if (!bizId) return { ok: false };
    const r = await supabaseAdmin.rpc("track_loyalty_share_event" as never, {
      _business_id: bizId,
      _event: data.event,
      _program_id: data.programId ?? null,
      _card_id: data.cardId ?? null,
      _channel: data.channel,
      _source: data.source,
      _visitor_hash: await visitorHash(`loyalty:${bizId}:${data.programId ?? ""}:${data.cardId ?? ""}`),
    } as never);
    return { ok: Boolean(r.data) };
  });

export type PublicVisitPack = { code: string; first_name: string; visits_total: number; visits_used: number; status: string; expires_at: string | null; sold_at: string;
  program_name: string; service: string; description: string; color: string; business_name: string; logo_url: string | null; history: { kind: string; visits: number; at: string }[] };

/** Customer's own visit pack by its private code (first name only, no staff notes). */
export const getVisitPack = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<PublicVisitPack | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("visit_pack_public", { _code: data.code });
    if (error) { console.error("visit_pack_public", error.message); return null; }
    return (row as PublicVisitPack | null) ?? null;
  });

export type PublicCustomerVoucher = { code: string; first_name: string; title: string; kind: string; discount_type: string | null; value: number | null; reward: string;
  min_order: number; terms: string; valid_from: string | null; expires_at: string | null; max_uses: number; used_count: number; status: string; issued_at: string;
  business_name: string; logo_url: string | null; history: { kind: string; at: string }[] };

/** Customer's own personal voucher by its private code (first name only, no phone, no staff notes). */
export const getCustomerVoucher = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) }).parse(d))
  .handler(async ({ data }): Promise<PublicCustomerVoucher | null> => {
    const { createPublicClient } = await import("./public-client.server");
    const { data: row, error } = await createPublicClient().rpc("customer_voucher_public", { _code: data.code });
    if (error) { console.error("customer_voucher_public", error.message); return null; }
    return (row as PublicCustomerVoucher | null) ?? null;
  });
