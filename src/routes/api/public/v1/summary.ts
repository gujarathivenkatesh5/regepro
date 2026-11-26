import { createFileRoute } from "@tanstack/react-router";
import { authApiKey } from "@/lib/public-api.server";

// GET /api/public/v1/summary — counts for the key's own business (scope: read).
export const Route = createFileRoute("/api/public/v1/summary")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authApiKey(request, "read");
        if (auth instanceof Response) return auth;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const id = auth.businessId;
        const count = async (t: "leads" | "customers" | "review_inbox" | "appointments" | "support_tickets") => (await supabaseAdmin.from(t).select("id", { count: "exact", head: true }).eq("business_id", id)).count ?? 0;
        const [{ data: b }, leads, customers, reviews, appointments, tickets] = await Promise.all([
          supabaseAdmin.from("businesses").select("id, bid, name").eq("id", id).maybeSingle(), count("leads"), count("customers"), count("review_inbox"), count("appointments"), count("support_tickets"),
        ]);
        return Response.json({ business: b, counts: { leads, customers, reviews, appointments, tickets } });
      },
    },
  },
});
