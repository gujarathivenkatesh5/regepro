import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/lib/cron-auth.server";

// Scheduled/manual endpoint for frequent AI model latency checks (mirrors BullMQ app:ai-speed-check).
export const Route = createFileRoute("/api/public/jobs/ai-speed-check")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { runAiSpeedCheckTick } = await import("@/lib/background-job-runner.server");
        const outcome = await runAiSpeedCheckTick();
        return Response.json(outcome, { status: 200 });
      },
    },
  },
});
