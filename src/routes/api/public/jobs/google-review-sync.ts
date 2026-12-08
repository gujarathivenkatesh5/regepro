import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled: pulls new Google reviews for businesses that connected their own Google account.
export const Route = createFileRoute("/api/public/jobs/google-review-sync")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { syncBusinessGoogle } = await import("@/lib/google.server");
        const { ownerGoogleBusinesses } = await import("@/lib/social/owner-google.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const results: { business: string; added?: number; updated?: number; error?: string }[] = [];
        // Only businesses whose owner connected their own Google account and chose a location.
        for (const id of await ownerGoogleBusinesses(25)) {
          try { results.push({ business: id, ...(await syncBusinessGoogle(supabaseAdmin, id)) }); }
          catch (e) { results.push({ business: id, error: e instanceof Error ? e.message : "failed" }); }
        }
        return Response.json({ synced: results.length, results });
      },
    },
  },
});
