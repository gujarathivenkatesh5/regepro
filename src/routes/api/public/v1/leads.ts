import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  authApiKey,
  clientIpFromRequest,
  PUBLIC_API_CORS_HEADERS,
  publicApiRateLimit,
  readCappedText,
} from "@/lib/public-api.server";
import { hashKey } from "@/lib/api-keys";
import { EMAIL_RE, PHONE_RE } from "@/lib/review-rules";
import { phoneKey } from "@/lib/crm-rules";
import { isDeletedLead } from "@/lib/crm-lead-assistant";
import { readAllPages } from "@/lib/complete-read";

const MAX_BODY_BYTES = 16_384;

const lead = z
  .object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(30).default(""),
    email: z.string().trim().max(200).default(""),
    interest: z.string().max(200).default(""),
    message: z.string().max(2000).default(""),
    source: z.string().max(40).default("api"),
    consent: z.boolean().optional(),
  })
  .refine((v) => !v.phone || PHONE_RE.test(v.phone))
  .refine((v) => !v.email || EMAIL_RE.test(v.email));

// POST /api/public/v1/leads — adds a lead to the key's own business (scope: leads.write).
export const Route = createFileRoute("/api/public/v1/leads")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      OPTIONS: () => new Response(null, { status: 204, headers: PUBLIC_API_CORS_HEADERS }),
      POST: async ({ request }) => {
        const ip = clientIpFromRequest(request);
        if (ip) {
          const ipHash = (await hashKey(`v1-leads-ip:${ip}`)).slice(0, 32);
          const ipLimit = await publicApiRateLimit(`v1-leads:ip:${ipHash}`, 120, 60);
          if (!ipLimit.allowed) {
            return Response.json(
              { error: "Too many requests. Please slow down." },
              { status: 429, headers: { ...PUBLIC_API_CORS_HEADERS, "retry-after": String(ipLimit.resetSeconds) } },
            );
          }
        }
        const auth = await authApiKey(request, "leads.write");
        if (auth instanceof Response) return auth;
        const keyLimit = await publicApiRateLimit(`v1-leads:key:${auth.keyId}`, 60, 60);
        if (!keyLimit.allowed) {
          return Response.json(
            { error: "Too many requests for this API key." },
            { status: 429, headers: { ...PUBLIC_API_CORS_HEADERS, "retry-after": String(keyLimit.resetSeconds) } },
          );
        }

        const raw = await readCappedText(request, MAX_BODY_BYTES);
        if (!raw.ok) {
          return Response.json({ error: "Payload too large" }, { status: 413, headers: PUBLIC_API_CORS_HEADERS });
        }
        let jsonBody: unknown;
        try {
          jsonBody = JSON.parse(raw.text);
        } catch {
          return Response.json({ error: "Invalid JSON body" }, { status: 400, headers: PUBLIC_API_CORS_HEADERS });
        }
        const parsed = lead.safeParse(jsonBody);
        if (!parsed.success) {
          return Response.json(
            { error: "Invalid request body. Check name, phone, email, and field lengths." },
            { status: 400, headers: PUBLIC_API_CORS_HEADERS },
          );
        }
        const body = parsed.data;
        if (!body.phone && !body.email) {
          return Response.json({ error: "Send a phone or email" }, { status: 400, headers: PUBLIC_API_CORS_HEADERS });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const targetPhoneKey = phoneKey(body.phone);
        const targetEmail = body.email.trim().toLowerCase();

        // Check for existing active/non-deleted lead duplicate within this business.
        try {
          const existing = await readAllPages<{
            id: string;
            phone: string;
            email: string;
            custom: import("@/integrations/supabase/types").Json;
          }>((from, to) =>
            supabaseAdmin
              .from("leads")
              .select("id, phone, email, custom")
              .eq("business_id", auth.businessId)
              .is("custom->>_deleted", null)
              .order("id")
              .range(from, to),
          );
          const duplicate = existing.some((row) => {
            if (isDeletedLead(row)) return false;
            if (targetPhoneKey.length >= 7 && phoneKey(row.phone ?? "") === targetPhoneKey) return true;
            if (targetEmail && (row.email ?? "").trim().toLowerCase() === targetEmail) return true;
            return false;
          });
          if (duplicate) {
            return Response.json(
              { error: "A lead with this phone or email already exists." },
              { status: 409, headers: PUBLIC_API_CORS_HEADERS },
            );
          }
        } catch (err) {
          console.error("lead duplicate check failed", err instanceof Error ? err.message : err);
          return Response.json(
            { error: "Could not verify lead right now. Please try again." },
            { status: 503, headers: PUBLIC_API_CORS_HEADERS },
          );
        }

        const { isContactBlockedByDncHistory } = await import("@/lib/crm-leads.functions");
        const { markLeadDncCustom } = await import("@/lib/crm-lead-assistant");
        let dncBlocked = false;
        try {
          dncBlocked = await isContactBlockedByDncHistory(auth.businessId, body.phone, body.email);
        } catch (err) {
          console.error("lead DNC check failed", err instanceof Error ? err.message : err);
          return Response.json(
            { error: "Could not verify lead right now. Please try again." },
            { status: 503, headers: PUBLIC_API_CORS_HEADERS },
          );
        }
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
            consent: dncBlocked ? false : (body.consent ?? true),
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
        if (error) {
          console.error("lead insert failed", error.message);
          return Response.json(
            { error: "Could not save the lead. Check the field lengths and try again." },
            { status: 400, headers: PUBLIC_API_CORS_HEADERS },
          );
        }
        return Response.json({ lead: data }, { status: 201, headers: PUBLIC_API_CORS_HEADERS });
      },
    },
  },
});
