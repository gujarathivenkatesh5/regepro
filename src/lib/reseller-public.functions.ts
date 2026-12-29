// Narrow public agency storefront reader using supabaseAdmin with strict non-secret column projection.
// Never exposes wholesale_cost_paise, DNS verify tokens, SMTP settings, leads, or member emails.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { asUntypedDb } from "./untyped-db";

export type PublicAgencyPlan = {
  id: string;
  name: string;
  description: string;
  monthly_price_paise: number;
  annual_price_paise: number;
  included_ai_credits: number;
  included_locations: number;
  badge: string;
  features: string[];
};

export type PublicAgencyStorefront = {
  publicId: string;
  displayName: string;
  kind: string;
  brandColor: string;
  logoUrl: string;
  hidePoweredBy: boolean;
  supportEmail: string;
  supportWhatsapp: string;
  termsUrl: string;
  privacyUrl: string;
  welcomeMessage: string;
  currency: string;
  plans: PublicAgencyPlan[];
};

export const getPublicAgencyStorefront = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ publicId: z.string().trim().min(2).max(60).regex(/^[A-Za-z0-9_-]+$/) }).parse(d),
  )
  .handler(async ({ data }): Promise<PublicAgencyStorefront | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const { data: org, error } = await db
      .from<{
        id: string;
        public_id: string;
        name: string;
        kind: string;
        status: string;
        white_label_name: string | null;
        brand_color: string | null;
        logo_url: string | null;
      }>("business_groups")
      .select("id, public_id, name, kind, status, white_label_name, brand_color, logo_url")
      .eq("public_id", data.publicId)
      .is("deleted_at", null)
      .is("archived_at", null)
      .eq("status", "active")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!org) return null;

    const [settingsRes, plansRes] = await Promise.all([
      db
        .from<{
          hide_powered_by: boolean | null;
          support_email: string | null;
          support_whatsapp: string | null;
          terms_url: string | null;
          privacy_url: string | null;
          welcome_message: string | null;
          default_currency: string | null;
        }>("reseller_settings")
        .select(
          "hide_powered_by, support_email, support_whatsapp, terms_url, privacy_url, welcome_message, default_currency",
        )
        .eq("group_id", org.id)
        .maybeSingle(),
      db
        .from<PublicAgencyPlan>("reseller_plans")
        .select(
          "id, name, description, monthly_price_paise, annual_price_paise, included_ai_credits, included_locations, badge, features",
        )
        .eq("group_id", org.id)
        .eq("active", true)
        .order("position")
        .order("created_at"),
    ]);

    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (plansRes.error) throw new Error(plansRes.error.message);

    const s = settingsRes.data;
    const rawColor = (org.brand_color ?? "").trim();
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "";

    return {
      publicId: org.public_id,
      displayName: (org.white_label_name ?? "").trim() || org.name,
      kind: org.kind,
      brandColor: safeColor,
      logoUrl: (org.logo_url ?? "").trim(),
      hidePoweredBy: s?.hide_powered_by === true,
      supportEmail: (s?.support_email ?? "").trim(),
      supportWhatsapp: (s?.support_whatsapp ?? "").trim(),
      termsUrl: (s?.terms_url ?? "").trim(),
      privacyUrl: (s?.privacy_url ?? "").trim(),
      welcomeMessage: (s?.welcome_message ?? "").trim(),
      currency: (s?.default_currency ?? "INR").trim() || "INR",
      plans: (plansRes.data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description ?? "",
        monthly_price_paise: Number(p.monthly_price_paise ?? 0),
        annual_price_paise: Number(p.annual_price_paise ?? 0),
        included_ai_credits: Number(p.included_ai_credits ?? 0),
        included_locations: Math.max(1, Number(p.included_locations ?? 1)),
        badge: p.badge ?? "",
        features: Array.isArray(p.features) ? p.features : [],
      })),
    };
  });
