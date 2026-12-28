import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { authApiKey } from "@/lib/public-api.server";

const lead = z.object({ name: z.string().trim().min(1).max(120), phone: z.string().trim().max(30).default(""), email: z.string().trim().max(200).default(""), interest: z.string().max(200).default(""), message: z.string().max(2000).default(""), source: z.string().max(40).default("api") });

// POST /api/public/v1/leads — adds a lead to the key's own business (scope: leads.write).
export const Route = createFileRoute("/api/public/v1/leads")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authApiKey(request, "leads.write");
        if (auth instanceof Response) return auth;
        let body: z.infer<typeof lead>;
        try { body = lead.parse(await request.json()); } catch (e) { return Response.json({ error: "Invalid body", detail: e instanceof Error ? e.message.slice(0, 500) : "" }, { status: 400 }); }
        if (!body.phone && !body.email) return Response.json({ error: "Send a phone or email" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { isContactBlockedByDncHistory } = await import("@/lib/crm-leads.functions");
        const { markLeadDncCustom } = await import("@/lib/crm-lead-assistant");
        const dncBlocked = await isContactBlockedByDncHistory(auth.businessId, body.phone, body.email);
        const { data, error } = await supabaseAdmin
          .from("leads")
          .insert({
            business_id: auth.businessId,
            name: body.name,
            phone: body.phone,
            email: body.email,
            interest: body.interest,
            message: body.message,
            source: body.source.replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "api",
            consent: dncBlocked ? false : true,
            ...(dncBlocked
              ? {
                  custom: markLeadDncCustom(
                    {},
                    "Do Not Contact preserved from previous record",
                  ) as NonNullable<import("@/integrations/supabase/types").Json>,
                }
              : {}),
          })
          .select("id, status, created_at")
          .single();
        if (error) { console.error("lead insert failed", error.message); return Response.json({ error: "Could not save the lead. Check the field lengths and try again." }, { status: 400 }); }
        return Response.json({ lead: data }, { status: 201 });
      },
    },
  },
});
