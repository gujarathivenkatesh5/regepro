// Server functions for Centralized Icon, Custom Industry Categories, Multi-Image Galleries,
// and Extended Business Growth Profile (SEO, LocalBusiness schema, cover, amenities, pinned tools).
// Zero `any` types; strict server-side tenant authorization.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { externalMediaUrl } from "./media-rules";
import { asUntypedDb } from "./untyped-db";

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const BRAND_STUDIO_PERMS = ["marketing.manage", "seo.manage"];

async function requireBizManager(
  supabase: SupabaseClient<Database>,
  businessId: string,
  opts?: { write?: boolean },
) {
  const isWrite = opts?.write !== false;
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  const [canBiz, isAdmin, hasPerm, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_any_business_permission", {
      _business_id: businessId,
      _permissions: BRAND_STUDIO_PERMS,
    }),
    isWrite
      ? supabase.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (hasPerm.error) throw new Error(`Couldn't verify role permission: ${hasPerm.error.message}`);
  if (isWrite && viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (isWrite && viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true || hasPerm.data === true) return userId;
  throw new Error("You don't have permission to manage branding for this business.");
}

async function requireAdmin(supabase: SupabaseClient<Database>) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin !== true)
    throw new Error("Only Master Admin can manage global icons and industries.");
  return userId;
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export interface GalleryItemRow {
  id: string;
  business_id: string;
  media_asset_id: string;
  entity_type: string;
  entity_id: string;
  sort_order: number;
  is_primary: boolean;
  alt_text: string;
  caption: string;
  url?: string;
  thumbUrl?: string;
}

export interface GrowthProfileRow {
  business_id: string;
  cover_image_url: string;
  secondary_logo_url: string;
  tagline: string;
  languages_supported: string[];
  payment_methods: string[];
  amenities: string[];
  accessibility_notes: string;
  whatsapp_number: string;
  website_url: string;
  seo_title: string;
  seo_description: string;
  enable_local_schema: boolean;
  icon_style_pref: "circular" | "rounded_square" | "gradient" | "monochrome" | "outline" | "filled";
  pinned_tools: string[];
}

export interface CustomIndustryRow {
  id: string;
  slug: string;
  label: string;
  group_name: string;
  icon_name: string;
  accent_hex: string;
  description: string;
  cover_image_url: string;
  recommended_modules: string[];
  enabled: boolean;
}

export interface BrandIconConfigRow {
  target_key: string;
  target_kind: "industry" | "module" | "platform" | "action";
  lucide_name: string;
  accent_hex: string;
  style_variant: "circular" | "rounded_square" | "gradient" | "monochrome" | "outline" | "filled";
  enabled: boolean;
}

export const getGrowthBrandStudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId, { write: false });
    const db = await dbAdmin();
    const [profRes, galRes, customIndRes, custCountRes, ordRes, revRes] = await Promise.all([
      db
        .from<GrowthProfileRow>("business_growth_profiles")
        .select("*")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<GalleryItemRow>("business_media_galleries")
        .select("*")
        .eq("business_id", data.businessId)
        .order("sort_order"),
      db
        .from<CustomIndustryRow>("custom_industry_categories")
        .select("*")
        .eq("enabled", true)
        .order("label"),
      db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("business_id", data.businessId)
        .limit(500),
      db
        .from<{ id: string; grand_total: number; customer_id: string | null }>("customer_orders")
        .select("id, grand_total, customer_id")
        .eq("business_id", data.businessId)
        .limit(500),
      db
        .from<{ id: string; rating: number }>("feedback")
        .select("id, rating")
        .eq("business_id", data.businessId)
        .limit(500),
    ]);

    const orders = ordRes.data ?? [];
    const totalSales =
      Math.round(orders.reduce((s, o) => s + Number(o.grand_total ?? 0), 0) * 100) / 100;
    const avgOrderValue =
      orders.length > 0 ? Math.round((totalSales / orders.length) * 100) / 100 : 0;
    const reviews = revRes.data ?? [];
    const avgRating =
      reviews.length > 0
        ? Math.round(
            (reviews.reduce((s, r) => s + Number(r.rating ?? 0), 0) / reviews.length) * 10,
          ) / 10
        : 0;

    const galleryRows = galRes.data ?? [];
    const assetIds = [...new Set(galleryRows.map((g) => g.media_asset_id).filter(Boolean))];
    const assetUrls = new Map<string, string>();
    if (assetIds.length > 0) {
      const { data: mediaRows } = await db
        .from<{ id: string; variant_paths: unknown }>("vps_media_assets")
        .select("id, variant_paths")
        .in("id", assetIds);
      for (const m of mediaRows ?? []) {
        const ext = externalMediaUrl(m.variant_paths);
        if (ext) assetUrls.set(m.id, ext);
      }
    }

    return {
      profile: profRes.data ?? {
        business_id: data.businessId,
        cover_image_url: "",
        secondary_logo_url: "",
        tagline: "",
        languages_supported: ["English"],
        payment_methods: ["UPI", "Cash", "Card"],
        amenities: [],
        accessibility_notes: "",
        whatsapp_number: "",
        website_url: "",
        seo_title: "",
        seo_description: "",
        enable_local_schema: true,
        icon_style_pref: "rounded_square" as const,
        pinned_tools: [],
      },
      gallery: galleryRows.map((g) => {
        const ext = assetUrls.get(g.media_asset_id);
        return {
          ...g,
          url: ext ?? `/api/media/${g.media_asset_id}`,
          thumbUrl: ext ?? `/api/media/${g.media_asset_id}?variant=thumb`,
        };
      }),
      customIndustries: customIndRes.data ?? [],
      metrics: {
        totalCustomers: (custCountRes.data ?? []).length,
        totalOrders: orders.length,
        totalSales,
        avgOrderValue,
        reviewCount: reviews.length,
        avgRating,
      },
    };
  });

export const saveGrowthProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        coverImageUrl: z.string().max(500).default(""),
        secondaryLogoUrl: z.string().max(500).default(""),
        tagline: z.string().max(180).default(""),
        languagesSupported: z.array(z.string().max(40)).max(20).default(["English"]),
        paymentMethods: z.array(z.string().max(40)).max(15).default(["UPI", "Cash", "Card"]),
        amenities: z.array(z.string().max(60)).max(30).default([]),
        accessibilityNotes: z.string().max(300).default(""),
        whatsappNumber: z.string().max(24).default(""),
        websiteUrl: z.string().max(240).default(""),
        seoTitle: z.string().max(120).default(""),
        seoDescription: z.string().max(320).default(""),
        enableLocalSchema: z.boolean().default(true),
        iconStylePref: z
          .enum(["circular", "rounded_square", "gradient", "monochrome", "outline", "filled"])
          .default("rounded_square"),
        pinnedTools: z.array(z.string().max(50)).max(12).default([]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId, { write: false });
    const db = await dbAdmin();
    const { error } = await db.from("business_growth_profiles").upsert({
      business_id: data.businessId,
      cover_image_url: data.coverImageUrl,
      secondary_logo_url: data.secondaryLogoUrl,
      tagline: data.tagline,
      languages_supported: data.languagesSupported,
      payment_methods: data.paymentMethods,
      amenities: data.amenities,
      accessibility_notes: data.accessibilityNotes,
      whatsapp_number: data.whatsappNumber,
      website_url: data.websiteUrl,
      seo_title: data.seoTitle,
      seo_description: data.seoDescription,
      enable_local_schema: data.enableLocalSchema,
      icon_style_pref: data.iconStylePref,
      pinned_tools: data.pinnedTools,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const attachGalleryMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        mediaAssetId: uuid,
        entityType: z
          .enum([
            "business_logo",
            "business_cover",
            "business_gallery",
            "product",
            "service",
            "menu_item",
            "campaign",
            "loyalty_card",
            "room",
            "staff",
            "document",
            "social_post",
          ])
          .default("business_gallery"),
        entityId: z.string().max(80).default(""),
        altText: z.string().max(240).default(""),
        caption: z.string().max(300).default(""),
        isPrimary: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: mediaRow, error: mediaErr } = await db
      .from<{ id: string; variant_paths: unknown }>("vps_media_assets")
      .select("id, variant_paths")
      .eq("id", data.mediaAssetId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (mediaErr) throw new Error(mediaErr.message);
    if (!mediaRow) throw new Error("Media asset not found in this business.");
    const ext = externalMediaUrl(mediaRow.variant_paths);
    if (data.isPrimary) {
      const { error: resetErr } = await db
        .from("business_media_galleries")
        .update({ is_primary: false })
        .eq("business_id", data.businessId)
        .eq("entity_type", data.entityType)
        .eq("entity_id", data.entityId);
      if (resetErr) throw new Error(resetErr.message);
    }
    const { data: row, error } = await db
      .from<GalleryItemRow>("business_media_galleries")
      .insert({
        business_id: data.businessId,
        media_asset_id: data.mediaAssetId,
        entity_type: data.entityType,
        entity_id: data.entityId,
        alt_text: data.altText,
        caption: data.caption,
        is_primary: data.isPrimary,
        created_by: userId,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to attach media.");
    return {
      ...row,
      url: ext ?? `/api/media/${row.media_asset_id}`,
      thumbUrl: ext ?? `/api/media/${row.media_asset_id}?variant=thumb`,
    };
  });

export const removeGalleryMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId, { write: false });
    const db = await dbAdmin();
    const { error } = await db
      .from("business_media_galleries")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setGalleryPrimary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ businessId: bizId, id: uuid, entityType: z.string(), entityId: z.string() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId, { write: false });
    const db = await dbAdmin();
    const { error: clearErr } = await db
      .from("business_media_galleries")
      .update({ is_primary: false })
      .eq("business_id", data.businessId)
      .eq("entity_type", data.entityType)
      .eq("entity_id", data.entityId);
    if (clearErr) throw new Error(clearErr.message);
    const { error: setErr } = await db
      .from("business_media_galleries")
      .update({ is_primary: true })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (setErr) throw new Error(setErr.message);
    return { ok: true };
  });

// ---------- Master Admin Icon & Custom Industry Management ----------
export const getAdminIconBrandManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireAdmin(context.supabase);
    const db = await dbAdmin();
    const [customRes, cfgRes] = await Promise.all([
      db.from<CustomIndustryRow>("custom_industry_categories").select("*").order("label"),
      db.from<BrandIconConfigRow>("brand_icon_configs").select("*").order("target_key"),
    ]);
    return {
      customIndustries: customRes.data ?? [],
      overrides: cfgRes.data ?? [],
    };
  });

export const adminSaveCustomIndustry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        slug: z.string().regex(/^[a-z0-9_]{2,60}$/),
        label: z.string().trim().min(2).max(80),
        groupName: z.string().trim().min(2).max(60).default("Other businesses"),
        iconName: z.string().trim().min(1).max(40).default("Store"),
        accentHex: hex.default("#26D9E8"),
        description: z.string().max(240).default(""),
        coverImageUrl: z.string().max(500).default(""),
        recommendedModules: z.array(z.string().max(40)).max(15).default([]),
        enabled: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireAdmin(context.supabase);
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<CustomIndustryRow>("custom_industry_categories")
      .upsert(
        {
          slug: data.slug,
          label: data.label,
          group_name: data.groupName,
          icon_name: data.iconName,
          accent_hex: data.accentHex,
          description: data.description,
          cover_image_url: data.coverImageUrl,
          recommended_modules: data.recommendedModules,
          enabled: data.enabled,
          created_by: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "slug" },
      )
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save custom industry.");
    return row;
  });

export const adminSaveBrandIconConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        targetKey: z.string().trim().min(1).max(80),
        targetKind: z.enum(["industry", "module", "platform", "action"]),
        lucideName: z.string().trim().min(1).max(40),
        accentHex: hex,
        styleVariant: z
          .enum(["circular", "rounded_square", "gradient", "monochrome", "outline", "filled"])
          .default("rounded_square"),
        enabled: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireAdmin(context.supabase);
    const db = await dbAdmin();
    const { error } = await db.from("brand_icon_configs").upsert({
      target_key: data.targetKey,
      target_kind: data.targetKind,
      lucide_name: data.lucideName,
      accent_hex: data.accentHex,
      style_variant: data.styleVariant,
      enabled: data.enabled,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
