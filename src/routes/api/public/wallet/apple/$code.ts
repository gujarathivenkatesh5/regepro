import { createFileRoute } from "@tanstack/react-router";

// "Add to Apple Wallet": returns the signed .pkpass for a stamp card. The private card code is the access key.
export const Route = createFileRoute("/api/public/wallet/apple/$code")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ params }) => {
        if (!/^[A-Za-z0-9]{6,12}$/.test(params.code)) return new Response("Not found", { status: 404 });
        const { appleConfig } = await import("@/lib/wallet-config.server");
        const a = appleConfig();
        if (!a) return new Response("Apple Wallet isn't set up yet.", { status: 503 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const w = await import("@/lib/wallet.server");
        const card = await w.loadWalletCard(supabaseAdmin as never, { code: params.code });
        if (!card) return new Response("Not found", { status: 404 });
        let pass: Awaited<ReturnType<typeof w.ensurePass>>;
        try { pass = await w.ensurePass(supabaseAdmin as never, card, "apple"); } catch { return new Response("This wallet pass has been turned off.", { status: 410 }); }
        const { applePassJson } = await import("@/lib/wallet-pass");
        const { buildPkpass, loadSigner } = await import("@/lib/apple-wallet.server");
        try {
          const bytes = await buildPkpass(applePassJson(card, { passTypeId: a.passTypeId, teamId: a.teamId, serial: pass.serial, authToken: pass.auth_token ?? "", webServiceURL: `${w.siteOrigin()}/api/public/passkit`, cardUrl: w.cardUrl(card.code) }), loadSigner(a));
          return new Response(bytes, { headers: { "content-type": "application/vnd.apple.pkpass", "content-disposition": `attachment; filename="${card.code}.pkpass"`, "cache-control": "no-store" } });
        } catch (e) {
          console.error("pkpass build", e instanceof Error ? e.message : e);
          return new Response("The pass couldn't be created right now.", { status: 500 });
        }
      },
    },
  },
});
