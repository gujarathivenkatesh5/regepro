import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin – Manage All Accounts. Every function checks the caller's platform permission with their own session first;
// the service-role client is used only for the auth-server sign-in ban and the Admin Access start record.
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { banDurationFor, canChangePersonStatus, PERSON_STATUSES, type AccountRow } from "./account-control";
import { lastSignInFromClaims, signedInRecently } from "./platform-admin";
import { hasPlatformPermOrMaster } from "./admin-perms.server";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

async function perm(ctx: Ctx, p: string): Promise<boolean> {
  return hasPlatformPermOrMaster(ctx, p);
}
async function need(ctx: Ctx, p: string) {
  if (!(await perm(ctx, p))) throw new Error("Your admin role can't do this.");
}
function clientIp(): string {
  const raw = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-real-ip") ?? getRequestHeader("x-forwarded-for") ?? "";
  return raw.split(",")[0]?.trim().slice(0, 80) ?? "";
}

export const listAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    type: z.string().max(30).default(""), status: z.string().max(20).default(""), q: z.string().max(120).default(""),
    limit: z.number().int().min(1).max(500).default(50), offset: z.number().int().min(0).default(0),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    if (data.offset === 0) await sb.rpc("admin_backfill_user_ids");
    const { data: rows, error } = await sb.rpc("admin_accounts", { _type: data.type, _status: data.status, _q: data.q, _limit: data.limit, _offset: data.offset });
    if (error) throw new Error(error.message.includes("Not allowed") ? "Your admin role can't see accounts." : "Couldn't load accounts.");
    const list = (rows ?? []) as (AccountRow & { total: number })[];
    return { rows: list.map(({ total: _t, ...r }) => r as AccountRow), total: Number(list[0]?.total ?? 0) };
  });

export type GlobalOverview = Record<string, unknown>;
export const globalOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("admin_global_overview");
    if (error) throw new Error("Couldn't load the overview.");
    return JSON.stringify(data ?? {});
  });

export const setAccountStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    userId: z.string().uuid(), status: z.enum(PERSON_STATUSES), reason: z.string().trim().max(500).default(""), confirm: z.literal(true),
  }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.status !== "active" && data.reason.length < 5) throw new Error("Write the reason (at least 5 characters).");
    const [manageAccounts, manageAdmins] = await Promise.all([perm(context, "accounts.manage"), perm(context, "admins.manage")]);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: roles, error: rolesErr }, { data: padmin, error: padminErr }] = await Promise.all([
      supabaseAdmin.from("user_roles").select("role").eq("user_id", data.userId).eq("role", "admin"),
      supabaseAdmin.from("platform_admins").select("id").eq("user_id", data.userId).eq("active", true),
    ]);
    if (rolesErr) throw new Error(`Couldn't verify target admin roles: ${rolesErr.message}`);
    if (padminErr) throw new Error(`Couldn't verify target platform admin status: ${padminErr.message}`);
    const check = canChangePersonStatus({
      actorId: context.userId, targetId: data.userId, actorCanManageAccounts: manageAccounts, actorCanManageAdmins: manageAdmins,
      targetIsMainAdmin: (roles ?? []).length > 0, targetIsPlatformAdmin: (padmin ?? []).length > 0,
    });
    if (!check.ok) throw new Error(check.reason);
    const { data: before, error: beforeErr } = await supabaseAdmin.from("account_controls").select("status").eq("user_id", data.userId).maybeSingle();
    if (beforeErr) throw new Error(`Couldn't read the current account status: ${beforeErr.message}`);
    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(data.userId, { ban_duration: banDurationFor(data.status) });
    if (banErr) throw new Error("Couldn't update the sign-in status.");
    const { error: ctlErr } = await supabaseAdmin.from("account_controls").upsert({ user_id: data.userId, status: data.status, reason: data.reason, changed_by: context.userId, changed_at: new Date().toISOString() });
    if (ctlErr) throw new Error("Sign-in was updated, but the account status couldn't be saved. Please try again.");
    const { error: auditErr } = await supabaseAdmin.from("audit_logs").insert({ actor_id: context.userId, action: "account.status_changed",
      details: { user: data.userId, from: before?.status ?? "active", to: data.status, reason: data.reason, ip: clientIp() } });
    if (auditErr) throw new Error("Account status was updated, but recording the audit log failed. Please check Activity logs.");
    return { ok: true };
  });

export type HistoryItem = { at: string; action: string; detail: string; actor: string };
export const accountHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["person", "organization", "business"]), ref: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await perm(context, "activity.view"))) throw new Error("Your admin role can't see history.");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    let q = sa.from("audit_logs").select("action, details, created_at, actor_id, business_id").order("created_at", { ascending: false }).limit(100);
    if (data.kind === "business") q = q.eq("business_id", data.ref);
    else if (data.kind === "person") q = q.or(`actor_id.eq.${z.string().uuid().parse(data.ref)},details->>user.eq.${data.ref}`);
    else q = q.or(`details->>group.eq.${z.string().uuid().parse(data.ref)},details->>target.eq.${data.ref}`);
    const { data: rows, error: rowsErr } = await q;
    if (rowsErr) throw new Error(`Couldn't load audit history: ${rowsErr.message}`);
    const sessions = data.kind === "person" ? { data: [], error: null } : await sa.from("admin_access_sessions").select("id, admin_id, reason, started_at, ended_at")
      .eq("target_type", data.kind).eq("target_id", data.ref).order("started_at", { ascending: false }).limit(20);
    if (sessions.error) throw new Error(`Couldn't load Admin Access history: ${sessions.error.message}`);
    const actorIds = [...new Set([...(rows ?? []).map((r) => r.actor_id), ...((sessions.data ?? []) as { admin_id: string }[]).map((s) => s.admin_id)].filter(Boolean) as string[])];
    const emails = new Map<string, string>();
    for (const id of actorIds.slice(0, 30)) {
      const { data: u, error: uErr } = await sa.auth.admin.getUserById(id);
      if (uErr) console.error("[accountHistory] getUserById failed:", id, uErr.message);
      else if (u?.user?.email) emails.set(id, u.user.email);
    }
    const items: HistoryItem[] = (rows ?? []).map((r) => ({ at: r.created_at, action: r.action, detail: JSON.stringify(r.details ?? {}).slice(0, 400), actor: r.actor_id ? (emails.get(r.actor_id) ?? "") : "" }));
    return items;
  });

export const startAdminAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    type: z.enum(["business", "organization"]), id: z.string().min(1).max(60), reason: z.string().trim().min(5).max(500),
    minutes: z.number().int().min(5).max(240), confirm: z.literal(true),
  }).parse(d))
  .handler(async ({ data, context }) => {
    if (data.type === "business") z.string().regex(BUSINESS_ID_RE).parse(data.id); else z.string().uuid().parse(data.id);
    await need(context, "accounts.access");
    if (!signedInRecently(lastSignInFromClaims(context.claims))) throw new Error("For safety, please sign out and sign in again before opening Admin Access.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: sid, error } = await supabaseAdmin.rpc("admin_access_start", {
      _admin: context.userId, _type: data.type, _id: data.id, _reason: data.reason, _minutes: data.minutes,
      _ip: clientIp(), _user_agent: (getRequestHeader("user-agent") ?? "").slice(0, 300),
    });
    if (error) throw new Error(error.message);
    return { sessionId: sid as string };
  });

export const assignBusinessToOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ groupId: z.string().uuid(), businessId: z.string().regex(BUSINESS_ID_RE), access: z.enum(["view", "manage"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("admin_assign_business", { _group_id: data.groupId, _business_id: data.businessId, _access: data.access });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const approveBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("admin_approve_business", { _business_id: data.businessId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const bulkAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    scope: z.enum(["all_businesses", "all_agencies", "all_enterprises", "branch", "department", "team"]),
    scopeId: z.string().max(120).default(""), businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    keys: z.array(z.string().regex(/^[a-z0-9_]{2,60}$/)).min(1).max(100), mode: z.enum(["enable", "disable", "restrict", "inherit"]),
    reason: z.string().max(300).default(""), expiresAt: z.string().datetime({ offset: true }).nullable().default(null),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: n, error } = await context.supabase.rpc("admin_bulk_access", {
      _scope: data.scope, _scope_id: data.scopeId, _business_id: data.businessId as string, _keys: data.keys, _mode: data.mode,
      _reason: data.reason, _expires: data.expiresAt as string,
    });
    if (error) throw new Error(error.message);
    return { targets: Number(n ?? 0) };
  });
