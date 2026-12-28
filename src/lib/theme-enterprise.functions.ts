// Server functions for Enterprise Global Theming, Custom Branding & Versioned Theme Studio.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { matchingCatalogThemeId, validateThemeImport, type ThemeTokens } from "./theme-catalog";
import { asUntypedDb } from "./untyped-db";

export interface CustomThemeRow {
  id: string;
  business_id: string;
  name: string;
  category: string;
  surface_target: "all" | "dashboard" | "customer_portal";
  mode: "light" | "dark" | "system";
  tokens: ThemeTokens;
  branding: Record<string, string> | null;
  status: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ThemeVersionRow {
  id: string;
  business_id: string;
  theme_id: string;
  version: number;
  name: string;
  mode: "light" | "dark" | "system";
  tokens: ThemeTokens;
  branding: Record<string, string> | null;
  published_at: string;
}

export interface PlatformCatalogSettingRow {
  theme_id: string;
  enabled: boolean;
  min_plan: string;
}

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const tokensSchema = z.object({
  colors: z.object({
    primary: hex,
    secondary: hex,
    accent: hex,
    background: hex,
    card: hex,
    foreground: hex,
    border: hex,
  }),
  fontFamily: z.string().min(1).max(60),
  headingFont: z.string().min(1).max(60),
  radius: z.enum(["rounded", "standard", "square"]),
  sidebar: z.enum(["tinted", "plain", "brand"]),
  effect: z.enum(["flat", "shadow", "elevated", "glass", "gradient", "minimal"]),
});

const brandingSchema = z.object({
  logoLightUrl: z.string().max(500).default(""),
  logoDarkUrl: z.string().max(500).default(""),
  faviconUrl: z.string().max(500).default(""),
  welcomeMessage: z.string().max(240).default(""),
});

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
  ]);
  if (canBiz.data === true || isAdmin.data === true) return userId;
  throw new Error("You don't have permission to customize branding for this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export const getThemeStudio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [themesRes, versionsRes, catalogRes] = await Promise.all([
      db
        .from<CustomThemeRow>("business_custom_themes")
        .select("*")
        .eq("business_id", data.businessId)
        .order("updated_at", { ascending: false }),
      db
        .from<ThemeVersionRow>("theme_versions")
        .select("*")
        .eq("business_id", data.businessId)
        .order("published_at", { ascending: false })
        .limit(25),
      db.from<PlatformCatalogSettingRow>("platform_theme_catalog_settings").select("*"),
    ]);
    return {
      themes: themesRes.data ?? [],
      versions: versionsRes.data ?? [],
      catalogSettings: catalogRes.data ?? [],
    };
  });

export const saveCustomThemeDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid.nullable().default(null),
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        category: z
          .enum(["business", "saas", "luxury", "dark", "light", "colorful", "industry", "custom"])
          .default("custom"),
        surfaceTarget: z.enum(["all", "dashboard", "customer_portal"]).default("all"),
        mode: z.enum(["light", "dark", "system"]).default("dark"),
        tokens: tokensSchema,
        branding: brandingSchema.default({
          logoLightUrl: "",
          logoDarkUrl: "",
          faviconUrl: "",
          welcomeMessage: "",
        }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.id) {
      const { data: existingRow } = await db
        .from<{ status: string; is_active: boolean }>("business_custom_themes")
        .select("status, is_active")
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      // Preserve live published status on the currently active theme so editing it never drops customer pages offline.
      const keepPublished = existingRow?.status === "published" && existingRow?.is_active === true;
      const { data: row, error } = await db
        .from<CustomThemeRow>("business_custom_themes")
        .update({
          name: data.name,
          category: data.category,
          surface_target: data.surfaceTarget,
          mode: data.mode,
          tokens: data.tokens,
          branding: data.branding,
          status: keepPublished ? "published" : "draft",
          updated_by: userId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return row;
    }
    const { data: row, error } = await db
      .from<CustomThemeRow>("business_custom_themes")
      .insert({
        business_id: data.businessId,
        name: data.name,
        category: data.category,
        surface_target: data.surfaceTarget,
        mode: data.mode,
        tokens: data.tokens,
        branding: data.branding,
        status: "draft",
        created_by: userId,
        updated_by: userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const publishCustomTheme = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, themeId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: t } = await db
      .from<CustomThemeRow>("business_custom_themes")
      .select("*")
      .eq("id", data.themeId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!t) throw new Error("Theme not found.");
    const nextVersion = Number(t.version ?? 0) + 1;
    const deactRes = await db
      .from("business_custom_themes")
      .update({ is_active: false })
      .eq("business_id", data.businessId);
    if (deactRes.error) throw new Error(deactRes.error.message);
    const pubRes = await db
      .from("business_custom_themes")
      .update({
        status: "published",
        is_active: true,
        version: nextVersion,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", t.id)
      .eq("business_id", data.businessId);
    if (pubRes.error) throw new Error(pubRes.error.message);
    const verRes = await db.from("theme_versions").insert({
      business_id: data.businessId,
      theme_id: t.id,
      version: nextVersion,
      name: t.name,
      mode: t.mode,
      tokens: t.tokens,
      branding: t.branding ?? {},
      published_by: userId,
    });
    if (verRes.error) throw new Error(verRes.error.message);
    const modeForBiz = t.mode === "light" ? "light" : "dark";
    const matchedPalette = matchingCatalogThemeId(t.tokens.colors) ?? "default";
    const btRes = await db.from("business_themes").upsert(
      {
        business_id: data.businessId,
        palette: matchedPalette,
        mode: modeForBiz,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (btRes.error) throw new Error(btRes.error.message);
    return { ok: true, version: nextVersion };
  });

export const restoreThemeVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, versionId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: v } = await db
      .from<ThemeVersionRow>("theme_versions")
      .select("*")
      .eq("id", data.versionId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!v) throw new Error("Version snapshot not found.");
    const deactV = await db
      .from("business_custom_themes")
      .update({ is_active: false })
      .eq("business_id", data.businessId);
    if (deactV.error) throw new Error(deactV.error.message);
    const { error } = await db
      .from("business_custom_themes")
      .update({
        name: v.name,
        mode: v.mode,
        tokens: v.tokens,
        branding: v.branding ?? {},
        status: "published",
        is_active: true,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", v.theme_id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    const modeForBiz = v.mode === "light" ? "light" : "dark";
    const matchedPalette = matchingCatalogThemeId(v.tokens.colors) ?? "default";
    const btV = await db.from("business_themes").upsert(
      {
        business_id: data.businessId,
        palette: matchedPalette,
        mode: modeForBiz,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (btV.error) throw new Error(btV.error.message);
    return { ok: true };
  });

export const deactivateCustomTheme = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("business_custom_themes")
      .update({ is_active: false, updated_by: userId, updated_at: new Date().toISOString() })
      .eq("business_id", data.businessId)
      .eq("is_active", true);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteCustomTheme = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, themeId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: t } = await db
      .from<{ is_active: boolean }>("business_custom_themes")
      .select("is_active")
      .eq("id", data.themeId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (t?.is_active) throw new Error("Publish another theme before deleting the active one.");
    const { error } = await db
      .from("business_custom_themes")
      .delete()
      .eq("id", data.themeId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const importCustomThemeJson = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, jsonText: z.string().min(2).max(20_000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const check = validateThemeImport(data.jsonText);
    if (!check.ok) throw new Error(check.error);
    const db = await dbAdmin();
    const { data: row, error } = await db
      .from<CustomThemeRow>("business_custom_themes")
      .insert({
        business_id: data.businessId,
        name: check.theme.name,
        category: check.theme.category,
        mode: check.theme.mode,
        tokens: check.theme.tokens as ThemeTokens,
        status: "draft",
        created_by: userId,
        updated_by: userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const adminToggleCatalogTheme = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        themeId: z.string().min(1).max(60),
        enabled: z.boolean(),
        minPlan: z.string().max(30).default("trial"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true)
      throw new Error("Only Master Admin can manage global theme availability.");
    const db = await dbAdmin();
    const { error } = await db.from("platform_theme_catalog_settings").upsert({
      theme_id: data.themeId,
      enabled: data.enabled,
      min_plan: data.minPlan,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
