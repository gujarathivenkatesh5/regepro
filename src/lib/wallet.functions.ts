// Apple & Google Wallet for stamp cards. The private card code is the customer's access key (same as the card page).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const codeSchema = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/) });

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
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { error: "Google Wallet isn't set up yet." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const w = await import("./wallet.server");
    const card = await w.loadWalletCard(supabaseAdmin as never, { code: data.code });
    if (!card) return { error: "This card wasn't found." };
    const obj = w.googleLoyaltyObject(card, { issuerId: g.issuerId, cardUrl: w.cardUrl(card.code) });
    try { await w.ensurePass(supabaseAdmin as never, card, "google", obj.id); } catch { return { error: "This wallet pass has been turned off." }; }
    const { saveUrl } = await import("./google-wallet.server");
    const cls = w.googleLoyaltyClass(card, { issuerId: g.issuerId, issuerName: "ReviewGeniePro", logoUrl: w.googleLogoUrl() });
    return { url: await saveUrl(g, w.siteOrigin(), cls, obj) };
  });

/** Counter staff: push this card's change to Google Wallet right away (the queue job catches anything missed). */
export const pushWalletCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => codeSchema.parse(d))
  .handler(async ({ data, context }) => {
    // RLS: the caller must be able to see the card (business manager/staff).
    const { data: card } = await context.supabase.from("loyalty_cards").select("id, business_id").eq("code", data.code).maybeSingle();
    if (!card) return { ok: false };
    const [earn, manage] = await Promise.all([
      context.supabase.rpc("has_business_permission", { _business_id: card.business_id, _permission: "loyalty.earn" } as never),
      context.supabase.rpc("has_business_permission", { _business_id: card.business_id, _permission: "loyalty.manage" } as never),
    ]);
    if (earn.data !== true && manage.data !== true) return { ok: false };
    const { googleConfig } = await import("./wallet-config.server");
    const g = googleConfig();
    if (!g) return { ok: true, skipped: true };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin.from("wallet_sync_queue").select("queued_at").eq("card_id", card.id).maybeSingle();
    if (!q) return { ok: true };
    const { syncGoogleCard } = await import("./wallet.server");
    try {
      await syncGoogleCard(supabaseAdmin as never, g, card.id);
      await supabaseAdmin.from("wallet_sync_queue").delete().eq("card_id", card.id).eq("queued_at", q.queued_at);
      return { ok: true };
    } catch (e) {
      console.error("wallet push", e instanceof Error ? e.message : e);
      return { ok: false };
    }
  });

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
    return { counts: data as Record<string, number | string | null>, secrets: walletSecretStatus(), apple };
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
    return testIssuer(g);
  });
