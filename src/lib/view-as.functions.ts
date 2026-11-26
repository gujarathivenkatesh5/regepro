import { BUSINESS_ID_RE } from "@/lib/business-id";
// View-As sessions: started only here so the server can check a recent sign-in and record IP/browser.
// Assisted actions run with the service role, only for actions the session allowed, and are logged with before/after values.
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateTempPassword, TEMP_PASSWORD_DAYS } from "./account-rules";
import { ASSIST_ACTIONS, lastSignInFromClaims, signedInRecently, VIEW_AS_MAX_MINUTES } from "./platform-admin";

const businessId = z.string().regex(BUSINESS_ID_RE);
const actionKeys = ASSIST_ACTIONS.map((a) => a.key) as [string, ...string[]];

function clientIp(): string {
  const raw = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-real-ip") ?? getRequestHeader("x-forwarded-for") ?? "";
  return raw.split(",")[0]?.trim().slice(0, 80) ?? "";
}

export const startViewAs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      businessId,
      reason: z.string().trim().min(5).max(500),
      minutes: z.number().int().min(5).max(VIEW_AS_MAX_MINUTES),
      mode: z.enum(["read_only", "assist"]),
      actions: z.array(z.enum(actionKeys)).max(ASSIST_ACTIONS.length).default([]),
    }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_platform_permission", { _perm: "viewas.start" });
    if (!allowed) throw new Error("Your admin role cannot open View-As sessions.");
    if (!signedInRecently(lastSignInFromClaims(context.claims))) {
      throw new Error("For safety, please sign out and sign in again before opening View-As.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: sid, error } = await supabaseAdmin.rpc("view_as_start", {
      _admin: context.userId, _business_id: data.businessId, _reason: data.reason, _minutes: data.minutes,
      _mode: data.mode, _actions: data.mode === "assist" ? data.actions : [], _ip: clientIp(),
      _user_agent: (getRequestHeader("user-agent") ?? "").slice(0, 300),
    });
    if (error) throw new Error(error.message);
    return { sessionId: sid as string };
  });

const profileFields = z.object({
  name: z.string().trim().min(1).max(200),
  phone: z.string().trim().max(30),
  business_email: z.string().trim().max(255),
  website: z.string().trim().max(300),
  address: z.string().trim().max(500),
});

export const assistAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("profile.update"), confirm: z.literal(true), values: profileFields }),
      z.object({ action: z.literal("setup.complete"), confirm: z.literal(true) }),
      z.object({ action: z.literal("qr_message.update"), confirm: z.literal(true), message: z.string().trim().max(200) }),
      z.object({ action: z.literal("owner.reset_password"), confirm: z.literal(true) }),
    ]).parse(d))
  .handler(async ({ data, context }) => {
    // The session is read with the caller's own login, so it must be theirs and still open.
    const { data: raw } = await context.supabase.rpc("my_view_as");
    const s = raw as { id?: string; business_id?: string; mode?: string; allowed_actions?: string[] } | null;
    if (!s?.id || !s.business_id) throw new Error("Your View-As session has ended.");
    if (s.mode !== "assist" || !(s.allowed_actions ?? []).includes(data.action)) throw new Error("This action was not allowed for this session.");
    const { data: canAssist } = await context.supabase.rpc("has_platform_permission", { _perm: "viewas.assist" });
    if (!canAssist) throw new Error("Your admin role cannot use Support Assistance.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bid = s.business_id;
    const { data: before, error: be } = await supabaseAdmin.from("businesses")
      .select("name, phone, business_email, website, address, setup_completed, qr_message").eq("id", bid).single();
    if (be || !before) throw new Error("Business not found");
    let after: Record<string, unknown> = {};
    let result: { password?: string } = {};
    if (data.action === "profile.update") {
      after = data.values;
      const { error } = await supabaseAdmin.from("businesses").update(data.values).eq("id", bid);
      if (error) throw new Error(error.message);
    } else if (data.action === "setup.complete") {
      after = { setup_completed: true };
      const { error } = await supabaseAdmin.from("businesses").update({ setup_completed: true }).eq("id", bid);
      if (error) throw new Error(error.message);
    } else if (data.action === "qr_message.update") {
      after = { qr_message: data.message };
      const { error } = await supabaseAdmin.from("businesses").update({ qr_message: data.message }).eq("id", bid);
      if (error) throw new Error(error.message);
    } else {
      const { data: acc } = await supabaseAdmin.from("owner_accounts").select("user_id").eq("business_id", bid).maybeSingle();
      if (!acc) throw new Error("This business has no owner login.");
      const password = generateTempPassword();
      const { error } = await supabaseAdmin.auth.admin.updateUserById(acc.user_id, { password });
      if (error) throw new Error("Couldn't reset the password.");
      const { error: accErr } = await supabaseAdmin.from("owner_accounts").update({
        must_change_password: true, credentials_delivered: false, updated_at: new Date().toISOString(),
        temp_password_expires_at: new Date(Date.now() + TEMP_PASSWORD_DAYS * 86400_000).toISOString(),
      }).eq("user_id", acc.user_id);
      if (accErr) throw new Error("The password was reset, but the login record couldn't be updated. Please try again.");
      after = { owner_password: "reset (temporary, shown once)" };
      result = { password };
    }
    const beforeShown = data.action === "owner.reset_password" ? { owner_password: "unchanged" } : Object.fromEntries(Object.keys(after).map((k) => [k, (before as Record<string, unknown>)[k] ?? null]));
    const ip = clientIp();
    await supabaseAdmin.from("view_as_actions").insert({ session_id: s.id, admin_id: context.userId, business_id: bid, action: data.action, before: beforeShown as never, after: after as never, ip });
    await supabaseAdmin.from("audit_logs").insert({ actor_id: context.userId, business_id: bid, action: "view_as.assisted_action", details: { session: s.id, action: data.action, ip } });
    return result;
  });
