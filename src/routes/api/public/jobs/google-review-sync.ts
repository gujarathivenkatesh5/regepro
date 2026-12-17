import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled: pulls new Google reviews for businesses that connected their own Google account.
// The work lives in src/lib/background-job-runner.server.ts so Master Admin "Run now" runs exactly the same code.
export const Route = createFileRoute("/api/public/jobs/google-review-sync")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runBackgroundJob } = await import("@/lib/background-job-runner.server");
        const outcome = await runBackgroundJob("google-review-sync", "schedule");
        return Response.json(outcome, { status: outcome.status === "failed" ? 500 : 200 });
      },
    },
  },
});
