import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { BusinessThemeChoice } from "./theme";
import { callerCoordsSchema, verifyCallerWithinBusinessPremises } from "./premises-geofence";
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
  business_timezone?: string;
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
    card.allow_phone_redeem = false;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { asUntypedDb } = await import("./untyped-db");
      const [{ data: enh }, { data: progRow }] = await Promise.all([
        asUntypedDb(supabaseAdmin)
          .from("loyalty_card_enhancements")
          .select("treat_at, treat, double_days, stamp_style, bg_pattern, allow_phone_redeem, icon, shape, watermark, palette_json, cover_image_url, terms_text, expire_after_days")
          .eq("program_id", card.program_id)
          .maybeSingle(),
        supabaseAdmin
          .from("loyalty_programs")
          .select("business_id")
          .eq("id", card.program_id)
          .maybeSingle(),
      ]);
      if (enh) {
        const e = enh as Record<string, unknown>;
        card.treat_at = (e["treat_at"] as number | null | undefined) ?? null;
        card.treat = (e["treat"] as string | null | undefined) ?? null;
        card.double_days = Array.isArray(e["double_days"]) ? (e["double_days"] as number[]) : [];
        card.stamp_style = (e["stamp_style"] as PublicStampCard["stamp_style"]) ?? "ink_seal";
        card.bg_pattern = (e["bg_pattern"] as PublicStampCard["bg_pattern"]) ?? "none";
        card.allow_phone_redeem = e["allow_phone_redeem"] === true;
        if (typeof e["icon"] === "string") card.icon = e["icon"];
        if (e["shape"] === "circle" || e["shape"] === "square" || e["shape"] === "none") card.shape = e["shape"];
        if (typeof e["watermark"] === "boolean") card.watermark = e["watermark"];
        if (e["palette_json"] && typeof e["palette_json"] === "object") card.palette_json = e["palette_json"] as Record<string, string>;
        if (typeof e["cover_image_url"] === "string") card.cover_image_url = e["cover_image_url"];
        if (typeof e["terms_text"] === "string") card.terms_text = e["terms_text"];
        if (typeof e["expire_after_days"] === "number") card.expire_after_days = e["expire_after_days"];
      }
      if (progRow?.business_id) {
        const { data: biz } = await supabaseAdmin
          .from("businesses")
          .select("timezone, country")
          .eq("id", progRow.business_id)
          .maybeSingle();
        card.business_timezone = (biz?.timezone?.trim() || countryLocale(biz?.country).timezone);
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
    phone: z.string().trim().max(20).optional().default(""),
    ref: z.string().trim().regex(/^[A-Za-z0-9]{4,12}$/).optional(),
    src: z.string().trim().max(40).optional(),
    email: z.string().trim().max(255).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email").optional(),
    birthday: z.string().trim().max(20).refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{2}-\d{2}$/.test(v), "Invalid birthday").optional(),
    answers: z.record(z.string(), z.string().max(300)).optional(),
    coords: callerCoordsSchema.nullable().optional(),
  }).parse(d))
  .handler(async ({ data }): Promise<{ code: string } | { error: string }> => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { asUntypedDb } = await import("./untyped-db");
    const udb = asUntypedDb(supabaseAdmin);
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const visitor = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`loyalty-join:${ip}`)))).map((v) => v.toString(16).padStart(2, "0")).join("");
    const allowed = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "loyalty-join", _limit: 10, _minutes: 10 });
    if (allowed.error) return { error: "unavailable" };
    if (!allowed.data) return { error: "limited" };

    const { data: prog, error: progErr } = await supabaseAdmin
      .from("loyalty_programs")
      .select("business_id, stamps_required, active, card_type, referral_enabled, referral_monthly_limit")
      .eq("id", data.programId)
      .maybeSingle();
    if (progErr) { console.error("joinStampCard program lookup failed", progErr.message); return { error: "unavailable" }; }
    if (!prog?.business_id || prog.active !== true || (prog.card_type && prog.card_type !== "stamp")) {
      return { error: "program_unavailable" };
    }

    const { data: listed, error: listedErr } = await supabaseAdmin.rpc("business_publicly_listed", { _business_id: prog.business_id });
    if (listedErr || listed !== true) return { error: "program_unavailable" };

    try {
      const { loadBusinessSetupPremises } = await import("./premises-geofence.server");
      const premises = await loadBusinessSetupPremises(prog.business_id);
      const verdict = verifyCallerWithinBusinessPremises({
        premises,
        caller: data.coords,
        feature: "loyalty",
      });
      if (!verdict.ok) return { error: verdict.message };
    } catch (err) {
      console.error("joinStampCard premises lookup failed", err instanceof Error ? err.message : err);
      return { error: "unavailable" };
    }

    const { data: enh, error: enhErr } = await udb
      .from<{
        welcome_bonus?: number;
        phone_mode?: "required" | "optional" | "hidden";
        email_mode?: "required" | "optional" | "hidden";
        birthday_mode?: "optional" | "hidden";
        extra_questions_json?: PublicJoinQuestion[];
      }>("loyalty_card_enhancements")
      .select("welcome_bonus, phone_mode, email_mode, birthday_mode, extra_questions_json")
      .eq("program_id", data.programId)
      .maybeSingle();
    if (enhErr) console.error("joinStampCard enhancements lookup failed", enhErr.message);

    const phoneMode = enh?.phone_mode ?? "required";
    const emailMode = enh?.email_mode ?? "optional";
    const birthdayMode = enh?.birthday_mode ?? "optional";
    const extraQuestions = Array.isArray(enh?.extra_questions_json) ? enh.extra_questions_json : [];
    const cleanPhone = phoneMode === "hidden" ? "" : data.phone.trim();
    const cleanEmail = emailMode === "hidden" ? "" : (data.email?.trim() ?? "");
    const cleanBirthday = birthdayMode === "hidden" ? "" : (data.birthday?.trim() ?? "");
    const digits = cleanPhone.replace(/\D/g, "");

    if (phoneMode === "required") {
      if (digits.length < 10 || digits.length > 15) return { error: "invalid_phone" };
    } else if (cleanPhone && (digits.length < 10 || digits.length > 15)) {
      return { error: "invalid_phone" };
    }
    if (emailMode === "required" && (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      return { error: "invalid_email" };
    }
    const sanitizedAnswers: Record<string, string> = {};
    for (const q of extraQuestions) {
      const val = (data.answers?.[q.label] ?? "").trim();
      if (q.required && !val) return { error: "missing_required_answer" };
      if (val && q.type === "choice") {
        const opts = q.options.split(",").map((s) => s.trim()).filter(Boolean);
        if (opts.length > 0 && !opts.includes(val)) return { error: "invalid_answer" };
      }
      if (val) sanitizedAnswers[q.label] = val;
    }

    let code = "";
    if (digits.length >= 10) {
      const { data: rpcCode, error } = await supabaseAdmin.rpc("loyalty_enroll_ref", { _program_id: data.programId, _name: data.name, _phone: cleanPhone, _ref: data.ref ?? "" });
      if (error || typeof rpcCode !== "string") {
        if (error?.message.includes("loyalty_stamp_cards_disabled")) return { error: "program_unavailable" };
        // "already_joined" gets the same neutral answer as other refusals so the form never reveals who has a card.
        if (error?.message.includes("already_joined")) return { error: "join_unconfirmed" };
        const known = ["program_unavailable", "invalid_name", "invalid_phone"].find((k) => error?.message.includes(k));
        if (!known) console.error("loyalty_enroll", error?.message);
        return { error: known ?? "join_unconfirmed" };
      }
      code = rpcCode;
    } else {
      // phone_mode is "optional" (left blank) or "hidden": enroll without requiring a mobile number.
      const limitsRes = await supabaseAdmin.rpc("loyalty_limits_for", { _business_id: prog.business_id });
      const limits = limitsRes.data as { stamp_cards_enabled?: boolean; referrals_enabled?: boolean; max_referrals_per_month?: number; max_referrals_per_customer?: number } | null;
      if (limitsRes.error || limits?.stamp_cards_enabled === false) return { error: "program_unavailable" };
      const syntheticKey = cleanEmail
        ? `nophone:${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${data.programId}:${cleanEmail.toLowerCase()}`)))).map((v) => v.toString(16).padStart(2, "0")).join("").slice(0, 16)}`
        : `nophone:${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      if (cleanEmail) {
        const dup = await supabaseAdmin.from("loyalty_cards").select("id").eq("program_id", data.programId).eq("phone_key", syntheticKey).maybeSingle();
        if (dup.error) { console.error("joinStampCard email dup check failed", dup.error.message); return { error: "join_unconfirmed" }; }
        if (dup.data) return { error: "join_unconfirmed" };
      }
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let createdCardId = "";
      for (let attempt = 0; attempt < 6; attempt++) {
        const bytes = crypto.getRandomValues(new Uint8Array(8));
        const candidate = Array.from(bytes, (b) => alphabet[b % alphabet.length]!).join("");
        const ins = await supabaseAdmin
          .from("loyalty_cards")
          .insert({
            program_id: data.programId,
            business_id: prog.business_id,
            name: data.name,
            phone: "",
            phone_key: syntheticKey,
            code: candidate,
          })
          .select("id, code")
          .single();
        if (!ins.error && ins.data) {
          createdCardId = ins.data.id;
          code = ins.data.code;
          break;
        }
        if (ins.error?.code !== "23505") {
          console.error("joinStampCard phoneless insert failed", ins.error?.message);
          return { error: "join_unconfirmed" };
        }
      }
      if (!code || !createdCardId) return { error: "join_unconfirmed" };
      const { error: enrollEvErr } = await supabaseAdmin.from("loyalty_card_events").insert({
        card_id: createdCardId,
        business_id: prog.business_id,
        kind: "enroll",
        amount: 0,
        note: cleanEmail ? "Joined with email" : "Joined without phone",
      });
      if (enrollEvErr) console.error("joinStampCard phoneless enroll event failed", enrollEvErr.message);

      if (data.ref && prog.referral_enabled && limits?.referrals_enabled !== false) {
        const monthly = Math.min(Number(prog.referral_monthly_limit ?? 10), Number(limits?.max_referrals_per_month ?? 100));
        const perCustomer = Number(limits?.max_referrals_per_customer ?? 0);
        const { data: refCard } = await supabaseAdmin
          .from("loyalty_cards")
          .select("id")
          .eq("program_id", data.programId)
          .eq("ref_code", data.ref.toUpperCase())
          .maybeSingle();
        if (refCard?.id && refCard.id !== createdCardId) {
          const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
          const [recentRes, lifeRes] = await Promise.all([
            supabaseAdmin.from("loyalty_referrals").select("id", { count: "exact", head: true }).eq("referrer_card_id", refCard.id).neq("status", "rejected").gt("created_at", monthAgo),
            supabaseAdmin.from("loyalty_referrals").select("id", { count: "exact", head: true }).eq("referrer_card_id", refCard.id).neq("status", "rejected"),
          ]);
          const recent = recentRes.count ?? 0;
          const lifetime = lifeRes.count ?? 0;
          if (recent >= monthly) {
            await supabaseAdmin.from("loyalty_referrals").insert({ program_id: data.programId, business_id: prog.business_id, referrer_card_id: refCard.id, referred_card_id: createdCardId, status: "rejected", reject_reason: "monthly_limit" });
          } else if (perCustomer > 0 && lifetime >= perCustomer) {
            await supabaseAdmin.from("loyalty_referrals").insert({ program_id: data.programId, business_id: prog.business_id, referrer_card_id: refCard.id, referred_card_id: createdCardId, status: "rejected", reject_reason: "lifetime_limit" });
          } else {
            await supabaseAdmin.from("loyalty_referrals").insert({ program_id: data.programId, business_id: prog.business_id, referrer_card_id: refCard.id, referred_card_id: createdCardId });
          }
        }
      }
    }

    try {
      // Save optional email/birthday/extra-question answers
      if (cleanEmail || cleanBirthday || Object.keys(sanitizedAnswers).length > 0) {
        const { error: ansErr } = await udb.from("loyalty_card_join_answers").upsert(
          {
            business_id: prog.business_id,
            program_id: data.programId,
            card_code: code,
            email: cleanEmail,
            birthday: cleanBirthday,
            answers_json: sanitizedAnswers,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "program_id,card_code" },
        );
        if (ansErr) console.error("joinStampCard answers upsert failed", ansErr.message);
      }
      // Grant one-time welcome bonus stamps on brand-new cards (capped by loyalty_limits_for & CAS guarded on total_stamps === 0)
      const rawBonus = Math.max(0, Number(enh?.welcome_bonus ?? 0));
      if (rawBonus > 0) {
        const limitsRes = await supabaseAdmin.rpc("loyalty_limits_for", { _business_id: prog.business_id });
        const limits = limitsRes.data as { stamp_cards_enabled?: boolean; max_stamps_per_action?: number } | null;
        if (limitsRes.error) {
          console.error("joinStampCard loyalty_limits_for failed", limitsRes.error.message);
        } else if (limits?.stamp_cards_enabled !== false) {
          const maxPerAction = Math.max(0, Math.min(50, Number(limits?.max_stamps_per_action ?? 10)));
          const bonus = Math.min(maxPerAction, rawBonus);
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
                  kind: "stamp",
                  amount: bonus,
                  note: "Welcome bonus",
                });
                if (evErr) {
                  console.error("joinStampCard welcome bonus event failed", evErr.message);
                  await supabaseAdmin
                    .from("loyalty_cards")
                    .update({ stamps: 0, total_stamps: 0, rewards_available: 0 })
                    .eq("id", cardRow.id)
                    .eq("business_id", prog.business_id)
                    .eq("total_stamps", bonus);
                } else if (bonusRewards > 0) {
                  const { error: rwErr } = await supabaseAdmin.from("loyalty_card_events").insert({
                    business_id: prog.business_id,
                    card_id: cardRow.id,
                    kind: "reward",
                    amount: bonusRewards,
                    note: "Welcome bonus reward",
                  });
                  if (rwErr) console.error("joinStampCard welcome reward event failed", rwErr.message);
                }
              }
            }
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
    const { data: listed, error: listedErr } = await supabaseAdmin.rpc("business_publicly_listed", { _business_id: bizId });
    if (listedErr || listed !== true) return { ok: false };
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
