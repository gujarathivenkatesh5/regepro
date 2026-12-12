import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled every 15 minutes: pushes queued stamp-card changes to Google Wallet (counter actions push immediately).
export const Route = createFileRoute("/api/public/jobs/wallet-sync")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { drainWalletQueue } = await import("@/lib/wallet.server");
        return Response.json(await drainWalletQueue(supabaseAdmin as never));
      },
    },
  },
});
