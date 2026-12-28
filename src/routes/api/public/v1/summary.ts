import { createFileRoute } from "@tanstack/react-router";
import {
  authApiKey,
  clientIpFromRequest,
  PUBLIC_API_CORS_HEADERS,
  publicApiRateLimit,
} from "@/lib/public-api.server";
import { hashKey } from "@/lib/api-keys";

// GET /api/public/v1/summary — counts for the key's own business (scope: read).
export const Route = createFileRoute("/api/public/v1/summary")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: PUBLIC_API_CORS_HEADERS }),
      GET: async ({ request }) => {
        const ip = clientIpFromRequest(request);
        if (ip) {
          const ipHash = (await hashKey(`v1-summary-ip:${ip}`)).slice(0, 32);
          const ipLimit = await publicApiRateLimit(`v1-summary:ip:${ipHash}`, 120, 60);
          if (!ipLimit.allowed) {
            return Response.json(
              { error: "Too many requests. Please slow down." },
              { status: 429, headers: { ...PUBLIC_API_CORS_HEADERS, "retry-after": String(ipLimit.resetSeconds) } },
            );
          }
        }
        const auth = await authApiKey(request, "read");
        if (auth instanceof Response) return auth;
        const keyLimit = await publicApiRateLimit(`v1-summary:key:${auth.keyId}`, 60, 60);
        if (!keyLimit.allowed) {
          return Response.json(
            { error: "Too many requests for this API key." },
            { status: 429, headers: { ...PUBLIC_API_CORS_HEADERS, "retry-after": String(keyLimit.resetSeconds) } },
          );
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const id = auth.businessId;
        const [bizRes, leadsRes, customersRes, reviewsRes, appointmentsRes, ticketsRes] = await Promise.all([
          supabaseAdmin.from("businesses").select("id, bid, name").eq("id", id).maybeSingle(),
          supabaseAdmin.from("leads").select("id", { count: "exact", head: true }).eq("business_id", id).is("custom->>_deleted", null),
          supabaseAdmin.from("customers").select("id", { count: "exact", head: true }).eq("business_id", id),
          supabaseAdmin.from("review_inbox").select("id", { count: "exact", head: true }).eq("business_id", id),
          supabaseAdmin.from("appointments").select("id", { count: "exact", head: true }).eq("business_id", id),
          supabaseAdmin.from("support_tickets").select("id", { count: "exact", head: true }).eq("business_id", id),
        ]);
        const firstErr =
          bizRes.error ??
          leadsRes.error ??
          customersRes.error ??
          reviewsRes.error ??
          appointmentsRes.error ??
          ticketsRes.error;
        if (firstErr || !bizRes.data) {
          if (firstErr) console.error("[v1/summary] query failed:", firstErr.message);
          return Response.json(
            { error: "Service temporarily unavailable" },
            { status: 503, headers: PUBLIC_API_CORS_HEADERS },
          );
        }
        return Response.json(
          {
            business: bizRes.data,
            counts: {
              leads: leadsRes.count ?? 0,
              customers: customersRes.count ?? 0,
              reviews: reviewsRes.count ?? 0,
              appointments: appointmentsRes.count ?? 0,
              tickets: ticketsRes.count ?? 0,
            },
          },
          { headers: PUBLIC_API_CORS_HEADERS },
        );
      },
    },
  },
});
