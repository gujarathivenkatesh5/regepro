// Live AI writing preferences: own row in user_preferences (RLS: own row only) plus a platform default
// set by AI admins. The default is read server-side because ai_platform_settings is service-role only.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { LIVE_STYLES, parseLivePrefs, type LiveStyle } from "./live-writing";

const prefsSchema = z.object({
  style: z.enum(LIVE_STYLES.map((s) => s.id) as [LiveStyle, ...LiveStyle[]]),
  cursor: z.boolean(), highlight: z.boolean(), autoScroll: z.boolean(),
  speed: z.number().int().min(1).max(3),
  showDetails: z.boolean().default(true),
});

export const getLiveWriting = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [own, platform] = await Promise.all([
    context.supabase.from("user_preferences").select("live_writing").eq("user_id", context.userId).maybeSingle(),
    supabaseAdmin.from("ai_platform_settings").select("live_writing_default").eq("id", 1).maybeSingle(),
  ]);
  const platformDefault = parseLivePrefs(platform.data?.live_writing_default ?? null);
  return { platformDefault, prefs: own.data?.live_writing ? parseLivePrefs(own.data.live_writing, platformDefault) : platformDefault, custom: !!own.data?.live_writing };
});

export const saveLiveWriting = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ prefs: prefsSchema.nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: row } = await context.supabase.from("user_preferences").select("user_id").eq("user_id", context.userId).maybeSingle();
    const r = row
      ? await context.supabase.from("user_preferences").update({ live_writing: data.prefs, updated_at: new Date().toISOString() }).eq("user_id", context.userId)
      : await context.supabase.from("user_preferences").insert({ user_id: context.userId, live_writing: data.prefs });
    if (r.error) throw new Error("Your live-writing settings couldn't be saved.");
    return { ok: true };
  });

export const saveLiveWritingDefault = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ prefs: prefsSchema }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) throw new Error("Only an admin with AI access can do this.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.from("ai_platform_settings").update({ live_writing_default: data.prefs }).eq("id", 1);
    if (r.error) throw new Error("The default couldn't be saved.");
    await supabaseAdmin.from("audit_logs").insert({ actor_id: context.userId, action: "ai.live_writing_default_saved", details: { style: data.prefs.style } });
    return { ok: true };
  });
