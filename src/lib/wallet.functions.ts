// Apple & Google Wallet for stamp cards. The private card code is the customer's access key (same as the card page).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { allowRateLimit, redisConfigured } from "./redis.server";

const codeSchema = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) });

async function allowPublicWalletLink(action: string): Promise<{ error: string } | null> {
  const { getRequestIP } = await import("@tanstack/react-start/server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
  const visitor = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${action}:${ip}`))),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (redisConfigured()) {
    const rl = await allowRateLimit(`${action}:${visitor}`, 20, 600);
    if (!rl.allowed) return { error: "Too many Wallet link requests. Please wait a few minutes." };
  }
  const allowed = await supabaseAdmin.rpc("bulk_qr_allow", {
    _visitor: visitor,
    _action: action,
    _limit: 20,
    _minutes: 10,
  });
  if (allowed.error) {
    console.error(`[${action}] rate limit failed:`, allowed.error.message);
    return { error: "Google Wallet is temporarily unavailable. Please try again." };
  }
  if (!allowed.data) return { error: "Too many Wallet link requests. Please wait a few minutes." };
  return null;
}

/** Which "Add to wallet" buttons the card page can show. */
export const walletAvailability = createServerFn({ method: "GET" })
  .handler(async () => {
    const { appleConfig, googleConfig } = await import("./wallet-config.server");
    return { apple: !!appleConfig(), google: !!googleConfig() };
  });

/** Signed "Add to Google Wallet" link for this card. */
export const googleWalletLink = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data }): Promise<{ url: string } | { error: string }> => {
    const limited = await allowPublicWalletLink("wallet-card-link");
    if (limited) return limited;
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { error: "Google Wallet isn't set up yet." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const w = await import("./wallet.server");
    const card = await w.loadWalletCard(supabaseAdmin as never, { code: data.code });
    if (!card) return { error: "This card wasn't found." };
    // Public pages hide cards of businesses that aren't publicly listed; the wallet link follows the same rule.
    const { data: owner, error: ownerErr } = await supabaseAdmin.from("loyalty_cards").select("business_id").eq("id", card.id).single();
    if (ownerErr) { console.error("googleWalletLink owner lookup failed", ownerErr.message); return { error: "Couldn't load this card right now." }; }
    const { data: listed, error: listedErr } = await supabaseAdmin.rpc("business_publicly_listed", { _business_id: owner.business_id });
    if (listedErr) { console.error("googleWalletLink visibility check failed", listedErr.message); return { error: "Couldn't load this card right now." }; }
    if (listed !== true) return { error: "This card wasn't found." };
    const obj = w.googleLoyaltyObject(card, { issuerId: g.issuerId, cardUrl: w.cardUrl(card.code) });
    let isNew = false;
    try {
      const before = await supabaseAdmin.from("wallet_passes").select("serial").eq("card_id", card.id).eq("platform", "google").maybeSingle();
      if (before.error) { console.error("googleWalletLink pass lookup failed", before.error.message); return { error: "Couldn't load this pass right now." }; }
      isNew = !before.data;
      await w.ensurePass(supabaseAdmin as never, card, "google", obj.id);
    } catch { return { error: "This wallet pass has been turned off." }; }
    if (isNew) await w.logWallet(supabaseAdmin as never, "pass_created", true, "Stamp card Google Wallet pass created.");
    const { saveUrl } = await import("./google-wallet.server");
    const cls = w.googleLoyaltyClass(card, { issuerId: g.issuerId, issuerName: "ReviewGeniePro", logoUrl: w.googleLogoUrl() });
    return { url: await saveUrl(g, w.siteOrigin(), cls, obj) };
  });

/** Signed "Add to Google Wallet" link for a visit pack. The private pack code is the customer's access key (same as the pack page). */
export const googleWalletPackLink = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data }): Promise<{ url: string } | { error: string }> => {
    const limited = await allowPublicWalletLink("wallet-pack-link");
    if (limited) return limited;
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { error: "Google Wallet isn't set up yet." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const w = await import("./wallet.server");
    const sa = supabaseAdmin as never;
    const pack = await w.loadWalletPack(sa, { code: data.code });
    if (!pack) return { error: "This pack wasn't found." };
    const { walletPackState } = await import("./wallet-pass");
    if (walletPackState(pack) !== "active") return { error: "Only an active pack can be added to Google Wallet." };
    // Public pages hide packs of businesses that aren't publicly listed; the wallet link follows the same rule.
    const { data: owner, error: ownerErr } = await supabaseAdmin.from("loyalty_visit_packs").select("business_id").eq("id", pack.id).single();
    if (ownerErr) { console.error("googleWalletPackLink owner lookup failed", ownerErr.message); return { error: "Couldn't load this pack right now." }; }
    const { data: listed, error: listedErr } = await supabaseAdmin.rpc("business_publicly_listed", { _business_id: owner.business_id });
    if (listedErr) { console.error("googleWalletPackLink visibility check failed", listedErr.message); return { error: "Couldn't load this pack right now." }; }
    if (listed !== true) return { error: "This pack wasn't found." };
    const obj = w.googlePackObject(pack, { issuerId: g.issuerId, packUrl: w.packUrl(pack.code) });
    let created = false;
    try { created = await w.ensurePackPass(sa, pack, obj.id); } catch { return { error: "This wallet pass has been turned off." }; }
    const { saveUrl } = await import("./google-wallet.server");
    const cls = w.googlePackClass(pack, { issuerId: g.issuerId, issuerName: "ReviewGeniePro", logoUrl: w.googleLogoUrl() });
    const url = await saveUrl(g, w.siteOrigin(), cls, obj);
    if (created) await w.logWallet(sa, "pass_created", true, "Visit pack Google Wallet pass created.");
    return { url };
  });


/** Permissions that let a signed-in person push a queued wallet update (view-only access is excluded). */
const WALLET_PUSH_PERMISSIONS = ["loyalty.manage", "loyalty.enrol", "loyalty.earn", "loyalty.redeem", "loyalty.sell", "loyalty.correct"] as const;
/** Counter staff: push a visit pack's change to Google Wallet right away (the queue job catches anything missed). */
export const pushWalletPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reader = master ? supabaseAdmin : context.supabase;
    // RLS: the caller must be able to see the pack (business manager/staff). Master Admin has full control.
    const { data: pack } = await reader.from("loyalty_visit_packs").select("id, business_id").eq("code", data.code.toUpperCase()).maybeSingle();
    if (!pack) return { ok: false };
    if (!master) {
      // Looking is not enough: only staff who may change loyalty records can trigger a sync.
      const allowed = await context.supabase.rpc("has_any_business_permission", { _business_id: pack.business_id, _permissions: [...WALLET_PUSH_PERMISSIONS] });
      if (allowed.error || allowed.data !== true) return { ok: false };
    }
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { ok: true, skipped: true };
    const { data: q, error: qErr } = await supabaseAdmin.from("visit_pack_wallet_queue").select("queued_at").eq("pack_id", pack.id).maybeSingle();
    if (qErr) { console.error("wallet pack queue read", qErr.message); return { ok: false }; }
    if (!q) return { ok: true };
    const { syncGooglePack } = await import("./wallet.server");
    try {
      await syncGooglePack(supabaseAdmin as never, g, pack.id);
      const { error: delErr } = await supabaseAdmin.from("visit_pack_wallet_queue").delete().eq("pack_id", pack.id).eq("queued_at", q.queued_at);
      if (delErr) {
        console.error("wallet pack queue delete", delErr.message);
        return { ok: false };
      }
      return { ok: true };
    } catch (e) {
      console.error("wallet pack push", e instanceof Error ? e.message : e);
      return { ok: false };
    }
  });

/** Counter staff: push this card's change to Google & Apple Wallet right away (the queue job catches anything missed). */
export const pushWalletCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reader = master ? supabaseAdmin : context.supabase;
    // RLS: the caller must be able to see the card (business manager/staff). Master Admin has full control.
    const { data: card } = await reader.from("loyalty_cards").select("id, business_id").eq("code", data.code.toUpperCase()).maybeSingle();
    if (!card) return { ok: false };
    if (!master) {
      // Looking is not enough: only staff who may change loyalty records can trigger a sync.
      const allowed = await context.supabase.rpc("has_any_business_permission", { _business_id: card.business_id, _permissions: [...WALLET_PUSH_PERMISSIONS] });
      if (allowed.error || allowed.data !== true) return { ok: false };
    }
    const { appleConfig, googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    const a = appleConfig();
    if (!g && !a) return { ok: true, skipped: true };
    const { data: q, error: qErr } = await supabaseAdmin.from("wallet_sync_queue").select("queued_at, attempts").eq("card_id", card.id).maybeSingle();
    if (qErr) { console.error("wallet queue read", qErr.message); return { ok: false }; }
    const { pushAppleCardUpdates, syncGoogleCard } = await import("./wallet.server");
    const { walletRetryAt } = await import("./wallet-retry");
    let googleFailed = false;
    let appleFailed = false;
    if (g && q) {
      try {
        await syncGoogleCard(supabaseAdmin as never, g, card.id);
      } catch (e) {
        googleFailed = true;
        console.error("wallet push (google)", e instanceof Error ? e.message : e);
      }
    }
    if (a) {
      const apns = await pushAppleCardUpdates(supabaseAdmin as never, card.id);
      if (apns.failed > 0) {
        appleFailed = true;
        console.error("wallet push (apple)", `${apns.failed} APNs push(es) failed`);
      }
    }
    if (googleFailed || appleFailed) {
      const nextAttempts = Number(q?.attempts ?? 0) + 1;
      const errMsg = googleFailed && appleFailed
        ? "Google & Apple Wallet push failed; retry is queued."
        : appleFailed
          ? "Apple Wallet APNs push failed; retry is queued."
          : "Google Wallet update failed; retry is queued.";
      const up = await supabaseAdmin.from("wallet_sync_queue").upsert({
        card_id: card.id,
        queued_at: q?.queued_at ?? new Date().toISOString(),
        attempts: nextAttempts,
        last_error: errMsg,
        next_attempt_at: walletRetryAt(nextAttempts),
      });
      if (up.error) console.error("wallet queue retain", up.error.message);
      return { ok: false };
    }
    if (q && (g || !(await supabaseAdmin.from("wallet_passes").select("serial").eq("card_id", card.id).eq("platform", "google").maybeSingle()).data)) {
      const { error: delErr } = await supabaseAdmin.from("wallet_sync_queue").delete().eq("card_id", card.id).eq("queued_at", q.queued_at);
      if (delErr) {
        console.error("wallet queue delete", delErr.message);
        return { ok: false };
      }
    }
    return { ok: true };
  });

/** Signed "Add to Google Wallet" link for a personal voucher. The private voucher code is the customer's access key (same as the voucher page). */
export const googleWalletVoucherLink = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data }): Promise<{ url: string } | { error: string }> => {
    const limited = await allowPublicWalletLink("wallet-voucher-link");
    if (limited) return limited;
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { error: "Google Wallet isn't set up yet." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const w = await import("./wallet.server");
    const sa = supabaseAdmin as never;
    const v = await w.loadWalletVoucher(sa, { code: data.code });
    if (!v) return { error: "This voucher wasn't found." };
    const { data: listed, error: listedErr } = await supabaseAdmin.rpc("business_publicly_listed", { _business_id: v.business_id });
    if (listedErr) { console.error("googleWalletVoucherLink visibility check failed", listedErr.message); return { error: "Couldn't load this voucher right now." }; }
    if (listed !== true) return { error: "This voucher wasn't found." };
    const { walletVoucherState } = await import("./wallet-pass");
    const st = walletVoucherState(v);
    if (st !== "active" && st !== "scheduled") return { error: "Only a voucher that can still be used can be added to Google Wallet." };
    const obj = w.googleVoucherObject(v, { issuerId: g.issuerId, voucherUrl: w.voucherUrl(v.code) });
    let created = false;
    try { created = await w.ensureVoucherPass(sa, v, obj.id); } catch { return { error: "This wallet pass has been turned off." }; }
    const { saveUrl } = await import("./google-wallet.server");
    const cls = w.googleVoucherClass(v, { issuerId: g.issuerId, issuerName: "ReviewGeniePro", logoUrl: w.googleLogoUrl() });
    const url = await saveUrl(g, w.siteOrigin(), cls, obj);
    if (created) await w.logWallet(sa, "pass_created", true, "Voucher Google Wallet pass created.");
    return { url };
  });

/** Counter staff / owner: push a voucher's change to Google Wallet right away (the queue job retries anything missed). */
export const pushWalletVoucher = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reader = master ? supabaseAdmin : context.supabase;
    // RLS: the caller must be able to see the voucher (business manager/staff). Master Admin has full control.
    const { data: v } = await reader.from("customer_vouchers").select("id, business_id").eq("code", data.code.toUpperCase()).maybeSingle();
    if (!v) return { ok: false };
    if (!master) {
      // Looking is not enough: only staff who may change loyalty records can trigger a sync.
      const allowed = await context.supabase.rpc("has_any_business_permission", { _business_id: v.business_id, _permissions: [...WALLET_PUSH_PERMISSIONS] });
      if (allowed.error || allowed.data !== true) return { ok: false };
    }
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { ok: true, skipped: true };
    const { data: q, error: qErr } = await supabaseAdmin.from("customer_voucher_wallet_queue").select("queued_at").eq("voucher_id", v.id).maybeSingle();
    if (qErr) { console.error("wallet voucher queue read", qErr.message); return { ok: false }; }
    if (!q) return { ok: true };
    const { syncGoogleVoucher } = await import("./wallet.server");
    try {
      await syncGoogleVoucher(supabaseAdmin as never, g, v.id);
      const { error: delErr } = await supabaseAdmin.from("customer_voucher_wallet_queue").delete().eq("voucher_id", v.id).eq("queued_at", q.queued_at);
      if (delErr) {
        console.error("wallet voucher queue delete", delErr.message);
        return { ok: false };
      }
      return { ok: true };
    } catch (e) {
      console.error("wallet voucher push", e instanceof Error ? e.message : e);
      return { ok: false };
    }
  });

type WalletLogRow = { kind: string; ok: boolean; message: string; created_at: string };
type Rpc = { supabase: { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> } };

/** Master Admin → Apple & Google Wallet status. */
export const adminWalletStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await (context as unknown as Rpc).supabase.rpc("admin_wallet_pass_overview");
    if (error) throw new Error("Missing permission: Customer wallets.");
    const { walletSecretStatus, appleConfig } = await import("./wallet-config.server");
    let apple: { ok: boolean; problems: string[]; expires: string | null } | null = null;
    const a = appleConfig();
    if (a) { const { checkSigner } = await import("./apple-wallet.server"); apple = checkSigner(a); }
    return { counts: data as Record<string, number | string | null | WalletLogRow[]>, secrets: walletSecretStatus(), apple };
  });

export const adminTestGoogleWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await (context as unknown as Rpc).supabase.rpc("admin_wallet_pass_overview");
    if (error) throw new Error("Missing permission: Customer wallets.");
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { ok: false, message: "Add GOOGLE_WALLET_ISSUER_ID and GOOGLE_WALLET_SERVICE_ACCOUNT first." };
    const { testIssuer } = await import("./google-wallet.server");
    const r = await testIssuer(g);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { logWallet } = await import("./wallet.server");
    await logWallet(supabaseAdmin as never, "test", r.ok, r.message);
    return r;
  });
