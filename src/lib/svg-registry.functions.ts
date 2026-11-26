import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sanitizeSvg, type IconCategory, type IconStyle } from "@/lib/icon-registry";

export const listCustomSvgAssets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("svg_icon_assets")
      .select("id, icon_key, label, category, style, svg_markup, mapped_targets, version, updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const saveCustomSvgAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { iconKey: string; label: string; category: IconCategory; style: IconStyle; svgMarkup: string; mappedTargets: string[] }) => d)
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only the main administrator can manage SVG icons and integrations.");
    const clean = sanitizeSvg(data.svgMarkup);
    if (!clean.ok) throw new Error(clean.error);
    const key = data.iconKey.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-");
    if (!key) throw new Error("Icon key is required.");
    const { data: existing } = await context.supabase.from("svg_icon_assets").select("id, version").eq("icon_key", key).maybeSingle();
    const { error } = await context.supabase.from("svg_icon_assets").upsert({
      icon_key: key,
      label: data.label.trim() || key,
      category: data.category,
      style: data.style,
      svg_markup: clean.svg,
      mapped_targets: data.mappedTargets.map((t) => t.trim()).filter(Boolean),
      version: (existing?.version ?? 0) + 1,
      created_by: context.userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: "icon_key" });
    if (error) throw new Error(error.message);
    return { ok: true, iconKey: key };
  });

export const deleteCustomSvgAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only the main administrator can manage SVG icons and integrations.");
    const { error } = await context.supabase.from("svg_icon_assets").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getPlatformIntegrationStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only the main administrator can manage SVG icons and integrations.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [gbp, webhooks, apiKeys, listings] = await Promise.all([
      supabaseAdmin.from("review_platforms").select("id", { count: "exact", head: true }).eq("platform_key", "google").not("external_location_id", "is", null),
      supabaseAdmin.from("webhook_endpoints").select("id", { count: "exact", head: true }).eq("active", true),
      supabaseAdmin.from("business_api_keys").select("id", { count: "exact", head: true }).is("revoked_at", null),
      supabaseAdmin.from("listings").select("id", { count: "exact", head: true }),
    ]);
    return {
      linkedGoogleProfiles: gbp.count ?? 0,
      activeWebhooks: webhooks.count ?? 0,
      activeApiKeys: apiKeys.count ?? 0,
      trackedListings: listings.count ?? 0,
    };
  });