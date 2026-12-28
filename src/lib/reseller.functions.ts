// Server functions for the Complete SaaS White-Label Reseller Model.
// All writes re-verify org_role(group_id) IN ('owner','admin') or platform admin permissions server-side.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { asUntypedDb } from "./untyped-db";
import { buildResellerPitch, normalizeCustomDomain } from "./reseller-rules";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const uuid = z.string().uuid();

async function assertOrgAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  groupId: string,
): Promise<boolean> {
  const [orgRoleRes, adminOk] = await Promise.all([
    supabase.rpc("org_role", { _group_id: groupId }),
    hasPlatformPermOrMaster({ supabase, userId }, "businesses.manage"),
  ]);
  const role = String(orgRoleRes.data ?? "");
  if (role === "owner" || role === "admin" || adminOk) return adminOk;
  throw new Error(
    "Only the organization owner/admin or Master Admin can manage reseller settings.",
  );
}

async function assertOrgMemberOrAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  groupId: string,
) {
  const [orgRoleRes, viewOk] = await Promise.all([
    supabase.rpc("org_role", { _group_id: groupId }),
    hasPlatformPermOrMaster({ supabase, userId }, "businesses.view"),
  ]);
  if (!orgRoleRes.data && !viewOk)
    throw new Error("You don't have access to this organization.");
  return String(orgRoleRes.data ?? "");
}

export type ResellerSettingsRow = {
  group_id: string;
  custom_domain: string;
  domain_verify_token: string;
  domain_status: "none" | "pending" | "verified" | "failed";
  domain_verified_at: string | null;
  domain_last_error: string;
  hide_powered_by: boolean;
  support_email: string;
  support_whatsapp: string;
  terms_url: string;
  privacy_url: string;
  welcome_message: string;
  seat_limit: number;
  wholesale_per_seat_paise: number;
  default_currency: string;
  smtp_from_name: string;
  smtp_from_email: string;
};

export type ResellerPlanRow = {
  id: string;
  group_id: string;
  name: string;
  description: string;
  monthly_price_paise: number;
  annual_price_paise: number;
  wholesale_cost_paise: number;
  included_ai_credits: number;
  included_locations: number;
  badge: string;
  features: string[];
  active: boolean;
  position: number;
};

export type ResellerLeadRow = {
  id: string;
  group_id: string;
  business_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  city: string;
  category: string;
  stage: "prospect" | "pitched" | "trial" | "won" | "lost";
  estimated_mrr_paise: number;
  plan_id: string | null;
  notes: string;
  last_pitched_at: string | null;
  created_at: string;
};

export const getResellerWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgMemberOrAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    // Ensure a 1:1 reseller_settings row exists for this org.
    const { error: seedErr } = await db
      .from("reseller_settings")
      .upsert({ group_id: data.groupId }, { onConflict: "group_id", ignoreDuplicates: true });
    if (seedErr) throw new Error(seedErr.message);

    const [orgRes, settingsRes, plansRes, leadsRes, membersRes] = await Promise.all([
      db
        .from("business_groups")
        .select(
          "id, name, public_id, kind, white_label_name, brand_color, logo_url, brand_rules, contact_email, phone",
        )
        .eq("id", data.groupId)
        .maybeSingle(),
      db.from("reseller_settings").select("*").eq("group_id", data.groupId).maybeSingle(),
      db
        .from("reseller_plans")
        .select("*")
        .eq("group_id", data.groupId)
        .order("position")
        .order("created_at"),
      db
        .from("reseller_leads")
        .select("*")
        .eq("group_id", data.groupId)
        .order("created_at", { ascending: false })
        .limit(200),
      db
        .from("business_group_members")
        .select("business_id", { count: "exact", head: true })
        .eq("group_id", data.groupId)
        .eq("status", "active"),
    ]);

    if (orgRes.error || !orgRes.data) throw new Error("Organization not found.");
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (plansRes.error) throw new Error(plansRes.error.message);
    if (leadsRes.error) throw new Error(leadsRes.error.message);
    if (membersRes.error) throw new Error(membersRes.error.message);
    return {
      org: orgRes.data as {
        id: string;
        name: string;
        public_id: string;
        kind: string;
        white_label_name: string;
        brand_color: string;
        logo_url: string;
        brand_rules: string;
        contact_email: string;
        phone: string;
      },
      settings: (settingsRes.data ?? null) as ResellerSettingsRow | null,
      plans: (plansRes.data ?? []) as ResellerPlanRow[],
      leads: (leadsRes.data ?? []) as ResellerLeadRow[],
      activeClients: membersRes.count ?? 0,
    };
  });

export const saveResellerBranding = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: uuid,
        whiteLabelName: z.string().trim().max(120).default(""),
        brandColor: z
          .string()
          .trim()
          .regex(/^(|#[0-9a-fA-F]{6})$/, "Use hex color like #26D9E8")
          .default(""),
        logoUrl: z
          .string()
          .trim()
          .max(400000)
          .refine(
            (v) =>
              !v ||
              v.startsWith("https://") ||
              /^data:image\/(png|jpe?g|webp|gif|avif|bmp);/i.test(v),
            "Use https:// or a PNG, JPG, WebP, or GIF image data URL (SVG data URLs are not allowed)",
          )
          .default(""),
        brandRules: z.string().trim().max(4000).default(""),
        customDomain: z.string().trim().max(253).default(""),
        hidePoweredBy: z.boolean().default(false),
        supportEmail: z
          .string()
          .trim()
          .max(255)
          .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email")
          .default(""),
        supportWhatsapp: z.string().trim().max(30).default(""),
        termsUrl: z
          .string()
          .trim()
          .max(500)
          .refine((v) => !v || v.startsWith("https://"), "Use https:// URL")
          .default(""),
        privacyUrl: z
          .string()
          .trim()
          .max(500)
          .refine((v) => !v || v.startsWith("https://"), "Use https:// URL")
          .default(""),
        welcomeMessage: z.string().trim().max(1000).default(""),
        smtpFromName: z.string().trim().max(120).default(""),
        smtpFromEmail: z
          .string()
          .trim()
          .max(255)
          .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid sender email")
          .default(""),
        defaultCurrency: z.string().trim().length(3).default("INR"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const domainCheck = normalizeCustomDomain(data.customDomain);
    if (!domainCheck.ok) throw new Error(domainCheck.error);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const { error: orgErr } = await db
      .from("business_groups")
      .update({
        white_label_name: data.whiteLabelName,
        brand_color: data.brandColor,
        logo_url: data.logoUrl,
        brand_rules: data.brandRules,
      })
      .eq("id", data.groupId);
    if (orgErr) throw new Error(orgErr.message);

    const existing = await db
      .from<{ custom_domain: string | null; domain_status: string | null }>("reseller_settings")
      .select("custom_domain, domain_status")
      .eq("group_id", data.groupId)
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    const domainChanged = (existing.data?.custom_domain ?? "") !== domainCheck.domain;
    const nextDomainStatus = !domainCheck.domain
      ? "none"
      : domainChanged
        ? "pending"
        : (existing.data?.domain_status ?? "pending");

    const { error: setErr } = await db.from("reseller_settings").upsert(
      {
        group_id: data.groupId,
        custom_domain: domainCheck.domain,
        domain_status: nextDomainStatus,
        ...(domainChanged ? { domain_verified_at: null, domain_last_error: "" } : {}),
        hide_powered_by: data.hidePoweredBy,
        support_email: data.supportEmail,
        support_whatsapp: data.supportWhatsapp,
        terms_url: data.termsUrl,
        privacy_url: data.privacyUrl,
        welcome_message: data.welcomeMessage,
        smtp_from_name: data.smtpFromName,
        smtp_from_email: data.smtpFromEmail,
        default_currency: data.defaultCurrency.toUpperCase(),
      },
      { onConflict: "group_id" },
    );
    if (setErr) {
      if (String(setErr.code) === "23505")
        throw new Error("This custom domain is already claimed by another agency.");
      throw new Error(setErr.message);
    }
    return { ok: true, customDomain: domainCheck.domain, domainStatus: nextDomainStatus };
  });

/** Real DNS TXT verification against _rgp-verify.<domain> using Node's dns/promises resolver. */
export const verifyResellerDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const { data: settings, error } = await db
      .from<{ custom_domain: string | null; domain_verify_token: string | null }>(
        "reseller_settings",
      )
      .select("custom_domain, domain_verify_token")
      .eq("group_id", data.groupId)
      .maybeSingle();
    if (error || !settings?.custom_domain)
      throw new Error("Save a custom domain before verifying.");

    const domain = String(settings.custom_domain);
    const token = String(settings.domain_verify_token);
    const dns = await import("node:dns/promises");
    let matched = false;
    let lastError = "";
    try {
      const records = await dns.resolveTxt(`_rgp-verify.${domain}`);
      const values = records.map((parts) => parts.join("").trim());
      matched = values.includes(token);
      if (!matched)
        lastError = `TXT record found on _rgp-verify.${domain}, but token did not match.`;
    } catch {
      lastError = `No TXT record found at _rgp-verify.${domain} yet. DNS changes can take up to 15 minutes.`;
    }

    const status = matched ? "verified" : "failed";
    const { error: updErr } = await db
      .from("reseller_settings")
      .update({
        domain_status: status,
        domain_verified_at: matched ? new Date().toISOString() : null,
        domain_last_error: matched ? "" : lastError,
      })
      .eq("group_id", data.groupId);
    if (updErr) throw new Error(updErr.message);
    return { ok: matched, status, error: lastError };
  });

export const saveResellerPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: uuid,
        id: uuid.optional(),
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(400).default(""),
        monthlyPricePaise: z.number().int().min(0).max(100_000_000),
        annualPricePaise: z.number().int().min(0).max(1_200_000_000),
        wholesaleCostPaise: z.number().int().min(0).max(100_000_000),
        includedAiCredits: z.number().int().min(0).max(1_000_000).default(500),
        includedLocations: z.number().int().min(1).max(1000).default(1),
        badge: z.string().trim().max(40).default(""),
        features: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
        active: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const row = {
      group_id: data.groupId,
      name: data.name,
      description: data.description,
      monthly_price_paise: data.monthlyPricePaise,
      annual_price_paise: data.annualPricePaise,
      wholesale_cost_paise: data.wholesaleCostPaise,
      included_ai_credits: data.includedAiCredits,
      included_locations: data.includedLocations,
      badge: data.badge,
      features: data.features,
      active: data.active,
    };
    const res = data.id
      ? await db
          .from<{ id: string }>("reseller_plans")
          .update(row)
          .eq("id", data.id)
          .eq("group_id", data.groupId)
          .select("id")
          .single()
      : await db.from<{ id: string }>("reseller_plans").insert(row).select("id").single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save plan.");
    return { ok: true, id: String(res.data.id) };
  });

export const deleteResellerPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: uuid, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await asUntypedDb(supabaseAdmin)
      .from("reseller_plans")
      .delete()
      .eq("id", data.id)
      .eq("group_id", data.groupId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveResellerLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: uuid,
        id: uuid.optional(),
        businessName: z.string().trim().min(1).max(120),
        contactName: z.string().trim().max(120).default(""),
        contactEmail: z
          .string()
          .trim()
          .max(255)
          .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email")
          .default(""),
        contactPhone: z.string().trim().max(30).default(""),
        city: z.string().trim().max(100).default(""),
        category: z.string().trim().max(80).default(""),
        stage: z.enum(["prospect", "pitched", "trial", "won", "lost"]).default("prospect"),
        estimatedMrrPaise: z.number().int().min(0).max(100_000_000).default(149900),
        planId: uuid.nullable().optional(),
        notes: z.string().trim().max(2000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    if (data.planId) {
      const { data: planRow, error: planErr } = await db
        .from<{ id: string }>("reseller_plans")
        .select("id")
        .eq("id", data.planId)
        .eq("group_id", data.groupId)
        .maybeSingle();
      if (planErr) throw new Error(planErr.message);
      if (!planRow) throw new Error("Selected reseller plan does not belong to this organization.");
    }
    const row = {
      group_id: data.groupId,
      business_name: data.businessName,
      contact_name: data.contactName,
      contact_email: data.contactEmail,
      contact_phone: data.contactPhone,
      city: data.city,
      category: data.category,
      stage: data.stage,
      estimated_mrr_paise: data.estimatedMrrPaise,
      plan_id: data.planId ?? null,
      notes: data.notes,
    };
    const res = data.id
      ? await db
          .from<{ id: string }>("reseller_leads")
          .update(row)
          .eq("id", data.id)
          .eq("group_id", data.groupId)
          .select("id")
          .single()
      : await db
          .from<{ id: string }>("reseller_leads")
          .insert({ ...row, created_by: context.userId })
          .select("id")
          .single();
    if (res.error || !res.data) throw new Error(res.error?.message ?? "Failed to save lead.");
    return { ok: true, id: String(res.data.id) };
  });

export const updateResellerLeadStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: uuid,
        id: uuid,
        stage: z.enum(["prospect", "pitched", "trial", "won", "lost"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await asUntypedDb(supabaseAdmin)
      .from("reseller_leads")
      .update({ stage: data.stage })
      .eq("id", data.id)
      .eq("group_id", data.groupId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteResellerLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: uuid, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await asUntypedDb(supabaseAdmin)
      .from("reseller_leads")
      .delete()
      .eq("id", data.id)
      .eq("group_id", data.groupId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const sendResellerPitchEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: uuid, leadId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context.supabase, context.userId, data.groupId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const [orgRes, setRes, leadRes] = await Promise.all([
      db
        .from<{
          name: string | null;
          white_label_name: string | null;
          contact_email: string | null;
        }>("business_groups")
        .select("name, white_label_name, contact_email")
        .eq("id", data.groupId)
        .maybeSingle(),
      db
        .from<{
          smtp_from_name: string | null;
          smtp_from_email: string | null;
          support_email: string | null;
          default_currency: string | null;
        }>("reseller_settings")
        .select("smtp_from_name, smtp_from_email, support_email, default_currency")
        .eq("group_id", data.groupId)
        .maybeSingle(),
      db
        .from<ResellerLeadRow>("reseller_leads")
        .select("*")
        .eq("id", data.leadId)
        .eq("group_id", data.groupId)
        .maybeSingle(),
    ]);
    if (orgRes.error) throw new Error(orgRes.error.message);
    if (setRes.error) throw new Error(setRes.error.message);
    if (leadRes.error) throw new Error(leadRes.error.message);
    const lead = leadRes.data as ResellerLeadRow | null;
    if (!lead) throw new Error("Lead not found.");
    if (!lead.contact_email)
      throw new Error("Add a contact email to this lead before sending a pitch.");

    const agencyName = String(
      orgRes.data?.white_label_name || orgRes.data?.name || "ReviewGeniePro Partner",
    );
    const pitch = buildResellerPitch({
      agencyName,
      businessName: lead.business_name,
      city: lead.city,
      category: lead.category,
      monthlyPricePaise: lead.estimated_mrr_paise,
      currency: String(setRes.data?.default_currency || "INR"),
      contactName: lead.contact_name,
    });

    const { enqueueEmail } = await import("./email.server");
    const { renderBrandedEmailHtml } = await import("./email-layout");
    const html = renderBrandedEmailHtml({
      heading: pitch.subject,
      body: pitch.body,
      brandName: agencyName,
      whiteLabel: true,
    });
    const replyTo =
      String(setRes.data?.support_email || orgRes.data?.contact_email || "").trim() || undefined;
    const fromName = String(setRes.data?.smtp_from_name || agencyName).trim();

    const r = await enqueueEmail({
      to: lead.contact_email,
      subject: pitch.subject,
      text: pitch.body,
      html,
      fromName,
      ...(replyTo ? { replyTo } : {}),
      template: "reseller_pitch",
      groupId: data.groupId,
      createdBy: context.userId,
    });

    const { error: pitchUpdErr } = await db
      .from("reseller_leads")
      .update({
        last_pitched_at: new Date().toISOString(),
        ...(lead.stage === "prospect" ? { stage: "pitched" } : {}),
      })
      .eq("id", lead.id)
      .eq("group_id", data.groupId);
    if (pitchUpdErr) {
      console.error("[reseller] failed updating last_pitched_at:", pitchUpdErr.message);
    }

    return {
      ok: true,
      queued: r.queued,
      ...(r.provider ? { provider: r.provider } : {}),
      fallbackUsed: Boolean(r.fallbackUsed),
      leadUpdated: !pitchUpdErr,
      ...(pitchUpdErr ? { leadUpdateError: pitchUpdErr.message } : {}),
    };
  });

export const adminUpdateResellerLimits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        groupId: uuid,
        seatLimit: z.number().int().min(1).max(10000),
        wholesalePerSeatPaise: z.number().int().min(0).max(100_000_000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (!(await hasPlatformPermOrMaster(context, "businesses.manage"))) throw new Error("Missing Master Admin permission.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await asUntypedDb(supabaseAdmin).from("reseller_settings").upsert(
      {
        group_id: data.groupId,
        seat_limit: data.seatLimit,
        wholesale_per_seat_paise: data.wholesalePerSeatPaise,
      },
      { onConflict: "group_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });
