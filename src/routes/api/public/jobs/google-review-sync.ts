import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled: pulls new Google reviews for every business linked to a Google profile.
export const Route = createFileRoute("/api/public/jobs/google-review-sync")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { googleConnected, syncBusinessGoogle } = await import("@/lib/google.server");
        if (!googleConnected()) return Response.json({ skipped: "Google Business Profile not connected" });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: rows } = await supabaseAdmin.from("review_platforms").select("business_id").eq("platform_key", "google").is("branch_id", null).eq("enabled", true).neq("external_ref", "").order("last_synced_at", { ascending: true, nullsFirst: true }).limit(25);
        const results: { business: string; added?: number; updated?: number; error?: string }[] = [];
        for (const r of rows ?? []) {
          try { results.push({ business: r.business_id, ...(await syncBusinessGoogle(supabaseAdmin, r.business_id)) }); }
          catch (e) { results.push({ business: r.business_id, error: e instanceof Error ? e.message : "failed" }); }
        }
        return Response.json({ synced: results.length, results });
      },
    },
  },
});
