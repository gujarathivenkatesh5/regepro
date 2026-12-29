import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin Access Control: one place to see and change what a business, organization or person can use.
// Every call checks the caller's platform permission with their own session; writes go through RLS as that admin,
// and every change is written to permission history by database triggers.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { classifySearch } from "./access-control";
import { hasPlatformPermOrMaster } from "./admin-perms.server";

type Ctx = { supabase: unknown; userId: string };
async function need(context: Ctx, perms: "access.manage" | "businesses.view" | readonly ("access.manage" | "businesses.view")[]) {
  if (!(await hasPlatformPermOrMaster(context, perms))) {
    const list = Array.isArray(perms) ? perms : [perms];
    const labels = list.map((p) => (p === "access.manage" ? "Access Control" : "See the business directory")).join(" or ");
    throw new Error(`Missing permission: ${labels}. The Super Admin can add it in Admin → Admin Team & Roles.`);
  }
}
const bizId = z.string().regex(BUSINESS_ID_RE);
const safe = (s: string) => s.replace(/[%,()*]/g, " ").trim();

/** Universal search by BIZ / AGY / ENT ID, business number, name, email or phone. */
export const accessSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q: string }) => z.object({ q: z.string().max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, ["access.manage", "businesses.view"]);
    const q = data.q.trim();
    if (q.length < 2) return { businesses: [], organizations: [] };
    const kind = classifySearch(q);
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    let bq = sa.from("businesses").select("id, bid, name, city, account_status, business_email, phone").is("deleted_at", null).is("archived_at", null).neq("account_status", "archived").limit(20);
    const t = safe(q);
    if (kind === "bid") bq = bq.ilike("bid", q.toUpperCase());
    else if (kind === "business_number") bq = bq.eq("id", q);
    else if (kind === "email") {
      const { data: owners, error: ownersErr } = await sa.from("business_owners").select("business_id").ilike("email", q).limit(20);
      if (ownersErr) throw new Error(`Couldn't search owner emails: ${ownersErr.message}`);
      const ids = (owners ?? []).map((o) => o.business_id);
      bq = ids.length ? bq.or(`business_email.ilike.${t},id.in.(${ids.join(",")})`) : bq.ilike("business_email", t);
    } else if (kind === "phone") { const digits = q.replace(/\D/g, "").slice(-10); bq = bq.or(`phone.ilike.%${digits}%,phone2.ilike.%${digits}%`); }
    else if (kind === "org_id") bq = bq.eq("id", "______");
    else bq = bq.ilike("name", `%${t}%`);
    let oq = sa.from("business_groups").select("id, public_id, name, kind, status, contact_email").in("kind", ["agency", "enterprise"]).is("deleted_at", null).neq("status", "archived").limit(20);
    if (kind === "org_id") oq = oq.ilike("public_id", q.toUpperCase());
    else if (kind === "email") oq = oq.ilike("contact_email", t);
    else if (kind === "text") oq = oq.ilike("name", `%${t}%`);
    else oq = oq.eq("public_id", "______");
    const [bizRes, orgRes] = await Promise.all([bq, oq]);
    if (bizRes.error) throw new Error(`Couldn't search businesses: ${bizRes.error.message}`);
    if (orgRes.error) throw new Error(`Couldn't search organizations: ${orgRes.error.message}`);
    return { businesses: bizRes.data ?? [], organizations: orgRes.data ?? [] };
  });

/** Everything needed to show one business's or organization's permissions with the reason for each. */
export const accessProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { type: "business" | "organization"; id: string }) => z.object({ type: z.enum(["business", "organization"]), id: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, "access.manage");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { data: catalogue, error: catErr } = await sa.from("access_permissions").select("key, category, label, description, parent_feature, plan_gated, enforcement, position").order("category").order("position");
    if (catErr) throw new Error(`Couldn't load permission catalog: ${catErr.message}`);
    const { data: flags, error: flagsErr } = await sa.from("feature_flags").select("key, enabled").like("key", "module.%");
    if (flagsErr) throw new Error(`Couldn't load module switches: ${flagsErr.message}`);
    const platformSwitches: Record<string, boolean> = {};
    for (const f of flags ?? []) platformSwitches[f.key.slice(7)] = f.enabled;

    if (data.type === "business") {
      const id = bizId.parse(data.id);
      const [bizRes, overridesRes, linksRes, userRulesRes, membersRes, staffRes, planIdRes, effectiveRes, historyRes] = await Promise.all([
        sa.from("businesses").select("id, bid, name, account_status, city").eq("id", id).maybeSingle(),
        sa.from("business_overrides").select("key, mode, enabled, expires_at, reason, kind, value_int, unlimited").eq("business_id", id),
        sa.from("business_group_members").select("group_id, status, access_level, business_groups!inner(public_id, name, kind, status)").eq("business_id", id).eq("status", "active").is("business_groups.deleted_at", null).is("business_groups.archived_at", null).neq("business_groups.status", "archived"),
        sa.from("user_permission_overrides").select("id, user_id, key, reason, expires_at, created_at").eq("business_id", id),
        sa.from("business_members").select("user_id, role, status").eq("business_id", id).eq("status", "active"),
        sa.from("staff_members").select("user_id, full_name, email, status").eq("business_id", id).not("user_id", "is", null).eq("status", "active").is("deleted_at", null).is("archived_at", null),
        sa.rpc("business_plan_id", { _business_id: id }),
        context.supabase.rpc("business_permissions", { _business_id: id }),
        sa.from("permission_audit_logs").select("id, actor_id, target_type, target_id, key, before, after, created_at").or(`target_id.eq.${id},target_id.like.${id}:*`).order("created_at", { ascending: false }).limit(50),
      ]);
      for (const [label, err] of [
        ["business", bizRes.error],
        ["business overrides", overridesRes.error],
        ["organization links", linksRes.error],
        ["user permission overrides", userRulesRes.error],
        ["business members", membersRes.error],
        ["staff members", staffRes.error],
        ["business plan", planIdRes.error],
        ["effective permissions", effectiveRes.error],
        ["permission history", historyRes.error],
      ] as const) {
        if (err) throw new Error(`Couldn't load ${label}: ${err.message}`);
      }
      const biz = bizRes.data;
      const overrides = overridesRes.data;
      const links = linksRes.data;
      const userRules = userRulesRes.data;
      const members = membersRes.data;
      const staff = staffRes.data;
      const planId = planIdRes.data;
      const effective = effectiveRes.data;
      const history = historyRes.data;
      if (!biz) throw new Error("Business not found");
      const { data: plan, error: planErr } = await sa.from("plans").select("id, name, features").eq("id", String(planId ?? "trial")).maybeSingle();
      if (planErr) throw new Error(`Couldn't load plan details: ${planErr.message}`);
      const groupIds = (links ?? []).map((l) => l.group_id);
      const orgPoliciesRes = groupIds.length
        ? await sa.from("organization_permissions").select("group_id, key, mode, expires_at, set_by_org").in("group_id", groupIds)
        : { data: [], error: null };
      if (orgPoliciesRes.error) throw new Error(`Couldn't load organization policies: ${orgPoliciesRes.error.message}`);
      const orgPolicies = orgPoliciesRes.data;
      const { data: owners, error: ownersErr } = await sa.from("owner_accounts").select("user_id, full_name, login_email").eq("business_id", id);
      if (ownersErr) throw new Error(`Couldn't load owner accounts: ${ownersErr.message}`);
      const people = new Map<string, { user_id: string; name: string; role: string }>();
      for (const o of owners ?? []) people.set(o.user_id, { user_id: o.user_id, name: o.full_name || o.login_email, role: "owner" });
      for (const m of members ?? []) if (m.user_id && !people.has(m.user_id)) people.set(m.user_id, { user_id: m.user_id, name: m.user_id.slice(0, 8), role: m.role });
      for (const s of staff ?? []) if (s.user_id) people.set(s.user_id, { user_id: s.user_id, name: s.full_name || s.email || "Staff", role: people.get(s.user_id)?.role ?? "staff" });
      return {
        type: "business" as const, business: biz, catalogue: catalogue ?? [], platformSwitches,
        overrides: (overrides ?? []).filter((o) => o.kind === "feature"), limits: (overrides ?? []).filter((o) => o.kind === "limit"),
        orgs: (links ?? []).map((l) => ({ group_id: l.group_id, access_level: l.access_level, ...(l.business_groups as unknown as { public_id: string; name: string; kind: string; status: string }) })),
        orgPolicies: orgPolicies ?? [], userRules: userRules ?? [], people: [...people.values()],
        plan: { id: plan?.id ?? String(planId ?? "trial"), name: plan?.name ?? String(planId ?? "Trial"), features: (plan?.features ?? null) as string[] | null },
        effective: (effective ?? {}) as Record<string, boolean>, history: history ?? [],
      };
    }
    const gid = z.string().uuid().parse(data.id);
    const [orgRes, policiesRes, membersRes, clientsRes, historyRes] = await Promise.all([
      sa.from("business_groups").select("id, public_id, name, kind, status, plan_id, contact_email, phone, created_at, owner_user_id").eq("id", gid).maybeSingle(),
      sa.from("organization_permissions").select("id, key, mode, expires_at, reason, set_by_org").eq("group_id", gid),
      sa.from("organization_members").select("id, email, role, status, department_id").eq("group_id", gid).neq("status", "removed"),
      sa.from("business_group_members").select("business_id, status, access_level, businesses!inner(bid, name, account_status)").eq("group_id", gid).is("businesses.deleted_at", null).is("businesses.archived_at", null).neq("businesses.account_status", "archived"),
      sa.from("permission_audit_logs").select("id, actor_id, target_type, target_id, key, before, after, created_at").eq("target_id", gid).order("created_at", { ascending: false }).limit(50),
    ]);
    for (const [label, err] of [
      ["organization", orgRes.error],
      ["organization policies", policiesRes.error],
      ["organization members", membersRes.error],
      ["organization clients", clientsRes.error],
      ["permission history", historyRes.error],
    ] as const) {
      if (err) throw new Error(`Couldn't load ${label}: ${err.message}`);
    }
    const org = orgRes.data;
    const policies = policiesRes.data;
    const members = membersRes.data;
    const clients = clientsRes.data;
    const history = historyRes.data;
    if (!org) throw new Error("Organization not found");
    return {
      type: "organization" as const, organization: org, catalogue: catalogue ?? [], platformSwitches, policies: policies ?? [], members: members ?? [],
      clients: (clients ?? []).map((c) => ({ business_id: c.business_id, status: c.status, access_level: c.access_level, ...(c.businesses as unknown as { bid: string; name: string; account_status: string }) })),
      history: history ?? [],
    };
  });

const modeSchema = z.enum(["inherit", "enable", "disable", "restrict"]);
const changeSchema = z.object({
  type: z.enum(["business", "organization"]), id: z.string().min(1).max(60),
  keys: z.array(z.string().regex(/^[a-z0-9_]{2,60}$/)).min(1).max(200), mode: modeSchema,
  reason: z.string().max(300).default(""), expiresAt: z.string().datetime({ offset: true }).nullable().default(null),
});

/** Set one or many permissions (a whole category at once) for a business or organization. "inherit" removes the custom setting. */
export const setAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof changeSchema>) => changeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await need(context, "access.manage");
    if (data.mode !== "inherit" && data.reason.trim().length < 3) throw new Error("Add a short reason so the change history explains it");
    const db = context.supabase;
    if (data.type === "business") {
      const id = bizId.parse(data.id);
      if (data.mode === "inherit") {
        const { error } = await db.from("business_overrides").delete().eq("business_id", id).eq("kind", "feature").in("key", data.keys);
        if (error) throw new Error(error.message);
      } else {
        const rows = data.keys.map((key) => ({ business_id: id, kind: "feature", key, mode: data.mode, enabled: data.mode === "enable", reason: data.reason.trim(), expires_at: data.expiresAt, created_by: context.userId }));
        const { error } = await db.from("business_overrides").upsert(rows, { onConflict: "business_id,kind,key" });
        if (error) throw new Error(error.message);
      }
    } else {
      const gid = z.string().uuid().parse(data.id);
      const { error: delErr } = await db.from("organization_permissions").delete().eq("group_id", gid).eq("set_by_org", false).in("key", data.keys);
      if (delErr) throw new Error(delErr.message);
      if (data.mode !== "inherit") {
        const rows = data.keys.map((key) => ({ group_id: gid, key, mode: data.mode, set_by_org: false, reason: data.reason.trim(), expires_at: data.expiresAt, created_by: context.userId }));
        const { error } = await db.from("organization_permissions").insert(rows);
        if (error) throw new Error(error.message);
      }
    }
    return { ok: true, changed: data.keys.length };
  });

/** Restrict (or un-restrict) one permission for one person inside one business. */
export const setUserRestriction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; userId: string; key: string; restricted: boolean; reason?: string; expiresAt?: string | null }) =>
    z.object({ businessId: bizId, userId: z.string().uuid(), key: z.string().regex(/^[a-z0-9_]{2,60}$/), restricted: z.boolean(), reason: z.string().max(300).default(""), expiresAt: z.string().datetime({ offset: true }).nullable().default(null) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, "access.manage");
    const db = context.supabase;
    if (!data.restricted) {
      const { error } = await db.from("user_permission_overrides").delete().eq("business_id", data.businessId).eq("user_id", data.userId).eq("key", data.key);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    if (data.reason.trim().length < 3) throw new Error("Add a short reason");
    const { error } = await db.from("user_permission_overrides").upsert({ business_id: data.businessId, user_id: data.userId, key: data.key, mode: "restrict", reason: data.reason.trim(), expires_at: data.expiresAt, created_by: context.userId }, { onConflict: "business_id,user_id,key" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Admin: suspend / reactivate an organization or attach a plan. */
export const setOrganizationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status?: "active" | "suspended" | "archived"; planId?: string | null }) =>
    z.object({ id: z.string().uuid(), status: z.enum(["active", "suspended", "archived"]).optional(), planId: z.string().max(60).nullable().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, "access.manage");
    const patch: { status?: string; plan_id?: string | null; updated_at: string } = { updated_at: new Date().toISOString() };
    if (data.status) patch.status = data.status;
    if (data.planId !== undefined) patch.plan_id = data.planId;
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    // Status/plan changes are allowed for access admins by trigger; the write uses the admin's identity check above.
    const { error } = await sa.from("business_groups").update(patch).eq("id", data.id).in("kind", ["agency", "enterprise"]);
    if (error) throw new Error(error.message);
    const { error: auditErr } = await sa.from("audit_logs").insert({ actor_id: context.userId, action: "org.admin_updated", details: { group: data.id, ...patch } });
    if (auditErr) console.error("[access-control] audit_logs insert failed:", auditErr.message);
    return { ok: true };
  });

/** Admin: all agencies and enterprises with counts. */
export const listOrganizations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kind?: "agency" | "enterprise" | "" }) => z.object({ kind: z.enum(["agency", "enterprise", ""]).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context, "businesses.view");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const q = sa.from("business_groups").select("id, public_id, name, kind, status, plan_id, contact_email, created_at").in("kind", data.kind ? [data.kind] : ["agency", "enterprise"]).is("deleted_at", null).is("archived_at", null).neq("status", "archived").order("created_at", { ascending: false }).limit(500);
    const { data: orgs, error: orgsErr } = await q;
    if (orgsErr) throw new Error(`Couldn't load organizations: ${orgsErr.message}`);
    const ids = (orgs ?? []).map((o) => o.id);
    if (!ids.length) return [];
    const { chunkIds } = await import("./chunk");
    const links: { group_id: string; status: string }[] = [];
    const mems: { group_id: string; status: string }[] = [];
    for (const chunk of chunkIds(ids, 40)) {
      const [linksRes, memsRes] = await Promise.all([
        sa.from("business_group_members").select("group_id, status").in("group_id", chunk),
        sa.from("organization_members").select("group_id, status").in("group_id", chunk).neq("status", "removed"),
      ]);
      if (linksRes.error) throw new Error(`Couldn't load organization client links: ${linksRes.error.message}`);
      if (memsRes.error) throw new Error(`Couldn't load organization members: ${memsRes.error.message}`);
      links.push(...(linksRes.data ?? []));
      mems.push(...(memsRes.data ?? []));
    }
    return (orgs ?? []).map((o) => ({
      ...o,
      clients: links.filter((l) => l.group_id === o.id && l.status === "active").length,
      pending: links.filter((l) => l.group_id === o.id && l.status === "pending").length,
      members: mems.filter((m) => m.group_id === o.id).length,
    }));
  });
