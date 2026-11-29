import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Scheduled hourly: bounded round-robin discovery for every active key-owning business and platform scope.
export const Route = createFileRoute("/api/public/jobs/ai-model-sync")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authFailure = await authenticateCronRequest(request);
        if (authFailure) return authFailure;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: s, error } = await supabaseAdmin.from("ai_platform_settings").select("sync_enabled").eq("id", 1).maybeSingle();
        if (error) return Response.json({ error: "AI discovery settings unavailable" }, { status: 503 });
        if (s && !s.sync_enabled) return Response.json({ skipped: true });
        const { syncAllProviderModels } = await import("@/lib/ai-admin.functions");
        const r = await syncAllProviderModels(supabaseAdmin as unknown as { from: (t: string) => any }, "schedule");
        // Speed checks for "fastest model" selection, at the admin-chosen frequency.
        let speed: unknown = null;
        const { data: sp } = await supabaseAdmin.from("ai_platform_settings").select("model_selection, speed_check_hours, last_speed_check_at").eq("id", 1).maybeSingle();
        const { speedCheckDue } = await import("@/lib/ai-features");
        if (sp?.model_selection === "fastest" && speedCheckDue(sp.last_speed_check_at, sp.speed_check_hours)) {
          const { runSpeedChecks } = await import("@/lib/ai-speed.server");
          speed = await runSpeedChecks(supabaseAdmin as unknown as { from: (t: string) => any }).catch(() => null);
          await supabaseAdmin.from("ai_platform_settings").update({ last_speed_check_at: new Date().toISOString() }).eq("id", 1);
        }
        return Response.json({ providers: r.providers, added: r.added, errors: r.errors.length, speed });
      },
    },
  },
});
