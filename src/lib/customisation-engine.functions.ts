// Server functions for the Universal Business Feature Customisation Engine.
// All writes verify tenant access via can_manage_business() before mutating data.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { asUntypedDb, type JsonValue } from "@/lib/untyped-db";
import {
  aggregateProjectTeamFromSessions,
  buildProjectScheduleFromQuote,
  mergeCategoryTeamsIntoSessionFields,
  normalizeCategoryTeams,
  sanitizePublicQuoteItems,
  type CategoryTeamAssignment,
  type MultiSessionQuoteItem,
} from "@/lib/multi-session-quote";
import {
  DEFAULT_WORKFLOW_STAGES,
  filterWidgetsForModels,
  slugStageKey,
} from "@/lib/customisation-engine-rules";

const bid = z.string().regex(BUSINESS_ID_RE);

const categoryTeamSchema = z.object({
  category: z.string().trim().min(1).max(80),
  staffIds: z.array(z.string().max(80)).max(30).default([]),
  staffNames: z.array(z.string().max(80)).max(30).default([]),
});

const sessionLineItemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(300).optional(),
  qty: z.number().positive().max(100_000).default(1),
  unit: z.string().max(20).optional(),
  price: z.number().min(0).max(100_000_000).default(0),
  estimated_cost: z.number().min(0).max(100_000_000).optional(),
  item_type: z.enum(["service", "product", "package"]).optional(),
  product_id: z.string().max(80).nullable().optional(),
  service_role: z.string().max(80).optional(),
});

async function updateProjectDayEndDate(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  projectId: string,
  dayId: string,
  endDate: string | null | undefined,
): Promise<void> {
  if (endDate === undefined) return;
  const projRes = await db
    .from<{ custom: unknown }>("projects")
    .select("custom")
    .eq("id", projectId)
    .eq("business_id", businessId)
    .maybeSingle();
  const baseCustom =
    projRes.data?.custom && typeof projRes.data.custom === "object" && !Array.isArray(projRes.data.custom)
      ? ({ ...(projRes.data.custom as Record<string, unknown>) })
      : {};
  const rawMap =
    baseCustom["day_end_dates"] &&
    typeof baseCustom["day_end_dates"] === "object" &&
    !Array.isArray(baseCustom["day_end_dates"])
      ? { ...(baseCustom["day_end_dates"] as Record<string, unknown>) }
      : {};
  const clean = (endDate ?? "").trim();
  if (clean) {
    rawMap[dayId] = clean;
  } else {
    delete rawMap[dayId];
  }
  baseCustom["day_end_dates"] = rawMap as JsonValue;
  await db
    .from("projects")
    .update({ custom: baseCustom })
    .eq("id", projectId)
    .eq("business_id", businessId);
}

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const MULTI_DAY_READ_PERMS = ["projects.view", "projects.manage", "shoots.manage", "bookings.view", "bookings.manage", "crm.view", "crm.manage"];
const MULTI_DAY_WRITE_PERMS = ["projects.manage", "shoots.manage", "bookings.manage", "crm.manage"];

async function resolveActiveStaff(
  supabase: unknown,
  businessId: string,
  userId: string | undefined,
): Promise<{ id: string; full_name: string; display_name: string } | null> {
  if (!userId) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  const { data } = await db
    .from<{ id: string; full_name: string; display_name?: string | null }>("staff_members")
    .select("id, full_name, display_name")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .is("deleted_at", null)
    .is("archived_at", null)
    .maybeSingle();
  void supabase;
  if (!data) return null;
  return {
    id: data.id,
    full_name: data.full_name,
    display_name: (data.display_name ?? "").trim() || data.full_name,
  };
}

function sessionMatchesStaff(
  sess: { assigned_staff?: unknown; custom_values?: unknown },
  staff: { id: string; full_name: string; display_name: string },
): boolean {
  const tokens = new Set(
    [staff.id, staff.full_name, staff.display_name]
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  if (Array.isArray(sess.assigned_staff)) {
    for (const raw of sess.assigned_staff) {
      const s = String(raw ?? "").trim().toLowerCase();
      if (!s) continue;
      if (tokens.has(s)) return true;
      const base = s.replace(/\s*\([^)]*\)\s*$/, "").trim();
      if (base && tokens.has(base)) return true;
    }
  }
  const cv =
    sess.custom_values && typeof sess.custom_values === "object" && !Array.isArray(sess.custom_values)
      ? (sess.custom_values as Record<string, unknown>)
      : null;
  for (const ct of normalizeCategoryTeams(cv?.["category_teams"])) {
    if (ct.staffIds.includes(staff.id)) return true;
    if (
      ct.staffNames.some((n) => {
        const l = n.trim().toLowerCase();
        return tokens.has(l);
      })
    ) {
      return true;
    }
  }
  return false;
}

function projectCustomMatchesStaff(
  custom: unknown,
  staff: { id: string; full_name: string; display_name: string },
): boolean {
  if (!custom || typeof custom !== "object" || Array.isArray(custom)) return false;
  const obj = custom as Record<string, unknown>;
  if (Array.isArray(obj["team_ids"]) && obj["team_ids"].some((id) => String(id) === staff.id)) {
    return true;
  }
  const tokens = new Set([staff.full_name.toLowerCase(), staff.display_name.toLowerCase()]);
  for (const ct of normalizeCategoryTeams(obj["category_teams"])) {
    if (ct.staffIds.includes(staff.id)) return true;
    if (ct.staffNames.some((nm) => tokens.has(nm.trim().toLowerCase()))) return true;
  }
  return false;
}

async function isStaffAssignedToProject(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  projectId: string,
  staff: { id: string; full_name: string; display_name: string },
): Promise<boolean> {
  const [projRes, itemsRes, sessRes] = await Promise.all([
    db
      .from<{ manager_staff_id: string | null; custom: unknown }>("projects")
      .select("manager_staff_id, custom")
      .eq("id", projectId)
      .eq("business_id", businessId)
      .maybeSingle(),
    db
      .from<{ id: string }>("project_items")
      .select("id")
      .eq("project_id", projectId)
      .eq("business_id", businessId)
      .eq("assignee_staff_id", staff.id)
      .limit(1),
    db
      .from<{ assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
      .select("assigned_staff, custom_values")
      .eq("project_id", projectId)
      .eq("business_id", businessId)
      .limit(200),
  ]);
  if (projRes.data?.manager_staff_id === staff.id) return true;
  if (projectCustomMatchesStaff(projRes.data?.custom, staff)) return true;
  if ((itemsRes.data?.length ?? 0) > 0) return true;
  return (sessRes.data ?? []).some((s) => sessionMatchesStaff(s, staff));
}

async function syncProjectTeamMetadata(
  db: ReturnType<typeof asUntypedDb>,
  businessId: string,
  projectId: string,
): Promise<void> {
  const [projRes, sessRes, daysRes] = await Promise.all([
    db
      .from<{ start_date: string | null; due_date: string | null; custom: unknown }>("projects")
      .select("start_date, due_date, custom")
      .eq("id", projectId)
      .eq("business_id", businessId)
      .maybeSingle(),
    db
      .from<{ assigned_staff: unknown; categories: unknown; custom_values: unknown }>("universal_project_sessions")
      .select("assigned_staff, categories, custom_values")
      .eq("project_id", projectId)
      .eq("business_id", businessId)
      .limit(300),
    db
      .from<{ day_date: string | null }>("universal_project_days")
      .select("day_date")
      .eq("project_id", projectId)
      .eq("business_id", businessId)
      .not("day_date", "is", null)
      .order("day_date", { ascending: true }),
  ]);
  if (!projRes.data) return;
  const agg = aggregateProjectTeamFromSessions(sessRes.data ?? [], projRes.data.custom);
  const baseCustom =
    projRes.data.custom && typeof projRes.data.custom === "object" && !Array.isArray(projRes.data.custom)
      ? (projRes.data.custom as Record<string, unknown>)
      : {};
  const dates = (daysRes.data ?? [])
    .map((d) => d.day_date)
    .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)))
    .sort();
  await db
    .from("projects")
    .update({
      ...(dates.length > 0 && !projRes.data.start_date ? { start_date: dates[0] } : {}),
      ...(dates.length > 0 && !projRes.data.due_date ? { due_date: dates[dates.length - 1] } : {}),
      custom: {
        ...baseCustom,
        multi_session: (sessRes.data?.length ?? 0) > 0 || Boolean(baseCustom["multi_session"]),
        team_ids: agg.teamIds,
        team_names: agg.teamNames,
        category_teams: agg.categoryTeams,
      },
    })
    .eq("id", projectId)
    .eq("business_id", businessId);
}

async function assertManage(
  supabase: unknown,
  businessId: string,
  opts?: { write?: boolean; perms?: readonly string[]; projectId?: string },
) {
  const rpc = (supabase as RpcCaller).rpc.bind(supabase);
  const auth = (supabase as { auth?: { getUser?: () => Promise<{ data: { user: { id: string } | null } }> } }).auth;
  const userId = auth?.getUser ? (await auth.getUser()).data.user?.id : undefined;
  const isWrite = opts?.write !== false;
  const permKeys = opts?.perms ? [...opts.perms] : MULTI_DAY_WRITE_PERMS;
  const [canRes, adminRes, permRes, viewAsRes] = await Promise.all([
    rpc("can_manage_business", { _business_id: businessId }),
    userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false }),
    permKeys.length
      ? rpc("has_any_business_permission", { _business_id: businessId, _permissions: permKeys })
      : Promise.resolve({ data: false }),
    isWrite ? rpc("view_as_active_for", { _business_id: businessId }) : Promise.resolve({ data: false }),
  ]);
  if (isWrite && viewAsRes.data === true && adminRes.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canRes.data === true || adminRes.data === true || permRes.data === true) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return asUntypedDb(supabaseAdmin);
  }
  if (!isWrite && opts?.projectId) {
    const staff = await resolveActiveStaff(supabase, businessId, userId);
    if (staff) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const adminDb = asUntypedDb(supabaseAdmin);
      if (await isStaffAssignedToProject(adminDb, businessId, opts.projectId, staff)) {
        return adminDb;
      }
    }
  }
  throw new Error("You don't have permission to manage multi-day projects for this business.");
}

export type FeaturePackageRow = {
  id: string;
  package_key: string;
  name: string;
  industry_group: string;
  description: string;
  modules: string[];
  default_widgets: string[];
  recommended_models: string[];
  is_addon: boolean;
  monthly_price: number;
  is_active: boolean;
};

export type BusinessFeatureConfigRow = {
  business_id: string;
  operational_models: string[];
  enabled_widgets: string[];
  completed_wizard_steps: number[];
  active_package_keys: string[];
};

export type ModuleCategoryRow = {
  id: string;
  business_id: string;
  module_key: string;
  parent_id: string | null;
  name: string;
  description: string;
  icon: string;
  color: string;
  image_url: string;
  default_price: number;
  default_duration_min: number;
  sort_order: number;
  is_active: boolean;
  is_archived: boolean;
};

export type WorkflowStageRow = {
  id: string;
  module_key: string;
  category_id: string | null;
  stage_key: string;
  label: string;
  color: string;
  sort_order: number;
  requires_approval: boolean;
  notify_customer: boolean;
  is_terminal: boolean;
};

export type ProjectSummaryRow = {
  id: string;
  name: string;
  number: string;
  status: string;
  start_date: string | null;
  due_date: string | null;
  manager_staff_id: string | null;
  customer_id: string | null;
  budget: number;
  description: string;
  custom: Record<string, JsonValue>;
};

export type ProjectDayRow = {
  id: string;
  project_id: string;
  day_number: number;
  day_date: string | null;
  day_end_date?: string | null;
  label: string;
  location: string;
  notes: string;
};

export type ProjectSessionRow = {
  id: string;
  project_id: string;
  day_id: string | null;
  session_number: number;
  session_name: string;
  session_type: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  status: string;
  budget: number;
  estimated_cost: number;
  actual_cost: number;
  categories: string[];
  assigned_staff: string[];
  assigned_resources: string[];
  deliverables: string[];
  notes: string;
  custom_values: Record<string, JsonValue>;
  client_approved: boolean;
};

// -------- Feature Packages & Business Feature Config --------
export const loadCustomisationState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      packages: FeaturePackageRow[];
      config: BusinessFeatureConfigRow;
    }> => {
      const db = await assertManage(context.supabase, data.businessId, {
        write: false,
        perms: MULTI_DAY_READ_PERMS,
      });
      const [pkgs, cfg] = await Promise.all([
        db
          .from("feature_packages")
          .select(
            "id, package_key, name, industry_group, description, modules, default_widgets, recommended_models, is_addon, monthly_price, is_active",
          )
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        db
          .from("business_feature_configs")
          .select(
            "business_id, operational_models, enabled_widgets, completed_wizard_steps, active_package_keys",
          )
          .eq("business_id", data.businessId)
          .maybeSingle(),
      ]);
      if (pkgs.error) throw new Error(pkgs.error.message);
      const row = cfg.data as BusinessFeatureConfigRow | null;
      return {
        packages: ((pkgs.data ?? []) as FeaturePackageRow[]).map((p) => ({
          ...p,
          monthly_price: Number(p.monthly_price ?? 0),
        })),
        config: row ?? {
          business_id: data.businessId,
          operational_models: [],
          enabled_widgets: [],
          completed_wizard_steps: [],
          active_package_keys: [],
        },
      };
    },
  );

export const saveBusinessFeatureConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        operational_models: z.array(z.string().max(60)).max(30),
        enabled_widgets: z.array(z.string().max(60)).max(40),
        completed_wizard_steps: z.array(z.number().int().min(1).max(13)).max(13),
        active_package_keys: z.array(z.string().max(60)).max(20),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const safeWidgets = filterWidgetsForModels(data.enabled_widgets, data.operational_models);
    const { error } = await db.from("business_feature_configs").upsert(
      {
        business_id: data.businessId,
        operational_models: data.operational_models,
        enabled_widgets: safeWidgets,
        completed_wizard_steps: [...new Set(data.completed_wizard_steps)].sort((a, b) => a - b),
        active_package_keys: data.active_package_keys,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true, enabled_widgets: safeWidgets };
  });

// -------- Contextual Category & Subcategory Builder --------
export const listModuleCategories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, moduleKey: z.string().min(1).max(60) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<ModuleCategoryRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: MULTI_DAY_READ_PERMS,
    });
    const { data: rows, error } = await db
      .from("module_categories")
      .select("*")
      .eq("business_id", data.businessId)
      .eq("module_key", data.moduleKey)
      .eq("is_archived", false)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return ((rows ?? []) as ModuleCategoryRow[]).map((r) => ({
      ...r,
      default_price: Number(r.default_price ?? 0),
    }));
  });

export const saveModuleCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        module_key: z.string().trim().min(1).max(60),
        parent_id: z.string().uuid().nullable().default(null),
        name: z.string().trim().min(1).max(120),
        description: z.string().max(400).default(""),
        icon: z.string().max(40).default("Tag"),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{3,8}$/)
          .default("#26D9E8"),
        image_url: z.string().max(1000).default(""),
        default_price: z.number().min(0).max(100_000_000).default(0),
        default_duration_min: z.number().int().min(0).max(10080).default(0),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { businessId, ...rest } = data;
    const { error } = await db.from("module_categories").insert({
      business_id: businessId,
      ...rest,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const archiveModuleCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db
      .from("module_categories")
      .update({ is_archived: true, is_active: false })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Dynamic Workflow Stages Builder --------
export const listWorkflowStages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, moduleKey: z.string().min(1).max(60) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<WorkflowStageRow[]> => {
    const db = await assertManage(context.supabase, data.businessId, {
      write: false,
      perms: MULTI_DAY_READ_PERMS,
    });
    const { data: rows, error } = await db
      .from("category_workflow_stages")
      .select(
        "id, module_key, category_id, stage_key, label, color, sort_order, requires_approval, notify_customer, is_terminal",
      )
      .eq("business_id", data.businessId)
      .eq("module_key", data.moduleKey)
      .order("sort_order", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []) as WorkflowStageRow[];
  });

export const seedDefaultWorkflow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, moduleKey: z.string().min(1).max(60) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db.from("category_workflow_stages").insert(
      DEFAULT_WORKFLOW_STAGES.map((s, idx) => ({
        business_id: data.businessId,
        module_key: data.moduleKey,
        ...s,
        sort_order: idx,
      })),
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const addWorkflowStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        moduleKey: z.string().min(1).max(60),
        label: z.string().trim().min(1).max(60),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{3,8}$/)
          .default("#3b82f6"),
        requires_approval: z.boolean().default(false),
        notify_customer: z.boolean().default(false),
        is_terminal: z.boolean().default(false),
        sort_order: z.number().int().min(0).max(500).default(10),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db.from("category_workflow_stages").insert({
      business_id: data.businessId,
      module_key: data.moduleKey,
      stage_key: slugStageKey(data.label),
      label: data.label,
      color: data.color,
      requires_approval: data.requires_approval,
      notify_customer: data.notify_customer,
      is_terminal: data.is_terminal,
      sort_order: data.sort_order,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteWorkflowStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db
      .from("category_workflow_stages")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Universal Multi-Day & Multi-Session Engine --------
export const listUniversalProjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }): Promise<ProjectSummaryRow[]> => {
    const rpc = (context.supabase as RpcCaller).rpc.bind(context.supabase);
    const { data: userData } = await context.supabase.auth.getUser();
    const userId = userData.user?.id;
    const [canRes, adminRes, permRes] = await Promise.all([
      rpc("can_manage_business", { _business_id: data.businessId }),
      userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false }),
      rpc("has_any_business_permission", {
        _business_id: data.businessId,
        _permissions: [...MULTI_DAY_READ_PERMS],
      }),
    ]);
    const canViewAll = canRes.data === true || adminRes.data === true || permRes.data === true;
    const staff = canViewAll ? null : await resolveActiveStaff(context.supabase, data.businessId, userId);
    if (!canViewAll && !staff) {
      throw new Error("You don't have permission to view multi-day projects for this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const { data: rows, error } = await db
      .from<ProjectSummaryRow>("projects")
      .select("id, name, number, status, start_date, due_date, manager_staff_id, customer_id, budget, description, custom")
      .eq("business_id", data.businessId)
      .order("created_at", { ascending: false })
      .limit(150);
    if (error) throw new Error(error.message);

    const allRows = (rows ?? []).map((r) => ({
      ...r,
      budget: Number(r.budget ?? 0),
      description: r.description ?? "",
      number: r.number ?? "",
      custom: r.custom && typeof r.custom === "object" && !Array.isArray(r.custom) ? r.custom : {},
    }));
    if (canViewAll || !staff) return allRows;

    const [itemsRes, sessRes] = await Promise.all([
      db
        .from<{ project_id: string }>("project_items")
        .select("project_id")
        .eq("business_id", data.businessId)
        .eq("assignee_staff_id", staff.id),
      db
        .from<{ project_id: string; assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
        .select("project_id, assigned_staff, custom_values")
        .eq("business_id", data.businessId)
        .limit(500),
    ]);
    const matchedIds = new Set<string>();
    for (const pi of itemsRes.data ?? []) matchedIds.add(pi.project_id);
    for (const ses of sessRes.data ?? []) {
      if (sessionMatchesStaff(ses, staff)) matchedIds.add(ses.project_id);
    }
    return allRows.filter(
      (p) =>
        p.manager_staff_id === staff.id ||
        matchedIds.has(p.id) ||
        projectCustomMatchesStaff(p.custom, staff),
    );
  });

export const createUniversalProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        name: z.string().trim().min(2).max(160),
        start_date: z.string().nullable().default(null),
        due_date: z.string().nullable().default(null),
        budget: z.number().min(0).max(100_000_000).default(0),
        manager_staff_id: z.string().uuid().nullable().optional(),
        description: z.string().max(1000).default(""),
        category_teams: z.array(categoryTeamSchema).max(30).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const mergedTeams = mergeCategoryTeamsIntoSessionFields({
      categoryTeams: data.category_teams,
    });
    const teamIds = mergedTeams.assignedStaff.filter((s) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
    );
    const { data: row, error } = await db
      .from("projects")
      .insert({
        business_id: data.businessId,
        name: data.name,
        start_date: data.start_date || null,
        due_date: data.due_date || null,
        budget: data.budget,
        manager_staff_id: data.manager_staff_id || null,
        description: data.description,
        status: "planning",
        custom: {
          multi_session: true,
          team_ids: teamIds,
          category_teams: mergedTeams.categoryTeams,
        },
      })
      .select("id")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Could not create project");
    return { id: String((row as { id: string }).id) };
  });

export const updateUniversalProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        projectId: z.string().uuid(),
        name: z.string().trim().min(2).max(160),
        status: z.enum(["planning", "active", "on_hold", "completed", "cancelled"]).default("planning"),
        start_date: z.string().nullable().default(null),
        due_date: z.string().nullable().default(null),
        budget: z.number().min(0).max(100_000_000).default(0),
        manager_staff_id: z.string().uuid().nullable().default(null),
        description: z.string().max(1000).default(""),
        category_teams: z.array(categoryTeamSchema).max(30).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const existing = await db
      .from<{ custom: unknown }>("projects")
      .select("custom")
      .eq("id", data.projectId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    const baseCustom =
      existing.data?.custom && typeof existing.data.custom === "object" && !Array.isArray(existing.data.custom)
        ? (existing.data.custom as Record<string, unknown>)
        : {};
    let nextCustom: Record<string, unknown> = baseCustom;
    if (data.category_teams !== undefined) {
      const merged = mergeCategoryTeamsIntoSessionFields({ categoryTeams: data.category_teams });
      const teamIds = merged.assignedStaff.filter((s) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
      );
      nextCustom = {
        ...baseCustom,
        multi_session: true,
        category_teams: merged.categoryTeams,
        team_ids: teamIds,
      };
    }
    const { error } = await db
      .from("projects")
      .update({
        name: data.name,
        status: data.status,
        start_date: data.start_date || null,
        due_date: data.due_date || null,
        budget: data.budget,
        manager_staff_id: data.manager_staff_id || null,
        description: data.description,
        custom: nextCustom,
      })
      .eq("id", data.projectId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    await syncProjectTeamMetadata(db, data.businessId, data.projectId);
    return { ok: true };
  });

export const loadProjectTimeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, projectId: z.string().uuid() }).parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ days: ProjectDayRow[]; sessions: ProjectSessionRow[] }> => {
      const db = await assertManage(context.supabase, data.businessId, {
        write: false,
        perms: MULTI_DAY_READ_PERMS,
        projectId: data.projectId,
      });
      const [daysRes, sessRes, projRes] = await Promise.all([
        db
          .from("universal_project_days")
          .select("*")
          .eq("business_id", data.businessId)
          .eq("project_id", data.projectId)
          .order("day_number", { ascending: true }),
        db
          .from("universal_project_sessions")
          .select("*")
          .eq("business_id", data.businessId)
          .eq("project_id", data.projectId)
          .order("session_number", { ascending: true }),
        db
          .from<{ custom: unknown }>("projects")
          .select("custom")
          .eq("id", data.projectId)
          .eq("business_id", data.businessId)
          .maybeSingle(),
      ]);
      if (daysRes.error) throw new Error(daysRes.error.message);
      if (sessRes.error) throw new Error(sessRes.error.message);
      const projCustom =
        projRes.data?.custom && typeof projRes.data.custom === "object" && !Array.isArray(projRes.data.custom)
          ? (projRes.data.custom as Record<string, unknown>)
          : {};
      const dayEndMap =
        projCustom["day_end_dates"] &&
        typeof projCustom["day_end_dates"] === "object" &&
        !Array.isArray(projCustom["day_end_dates"])
          ? (projCustom["day_end_dates"] as Record<string, unknown>)
          : {};
      return {
        days: ((daysRes.data ?? []) as ProjectDayRow[]).map((d) => ({
          ...d,
          day_end_date: typeof dayEndMap[d.id] === "string" ? (dayEndMap[d.id] as string) : null,
        })),
        sessions: ((sessRes.data ?? []) as ProjectSessionRow[]).map((s) => ({
          ...s,
          budget: Number(s.budget ?? 0),
          estimated_cost: Number(s.estimated_cost ?? 0),
          actual_cost: Number(s.actual_cost ?? 0),
          custom_values:
            s.custom_values && typeof s.custom_values === "object" && !Array.isArray(s.custom_values)
              ? s.custom_values
              : {},
        })),
      };
    },
  );

export const addProjectDay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        projectId: z.string().uuid(),
        day_number: z.number().int().min(1).max(365),
        day_date: z.string().nullable().default(null),
        day_end_date: z.string().nullable().optional(),
        label: z.string().trim().min(1).max(120),
        location: z.string().max(200).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const existingDays = await db
      .from<{ day_number: number }>("universal_project_days")
      .select("day_number")
      .eq("business_id", data.businessId)
      .eq("project_id", data.projectId);
    const maxDayNo = (existingDays.data ?? []).reduce(
      (max, row) => Math.max(max, Number(row.day_number ?? 0)),
      0,
    );
    const safeDayNumber =
      (existingDays.data ?? []).some((row) => Number(row.day_number) === data.day_number)
        ? maxDayNo + 1
        : data.day_number;

    const { data: inserted, error } = await db
      .from<{ id: string }>("universal_project_days")
      .insert({
        business_id: data.businessId,
        project_id: data.projectId,
        day_number: safeDayNumber,
        day_date: data.day_date || null,
        label: data.label,
        location: data.location,
      })
      .select("id")
      .single();
    if (error || !inserted) throw new Error(error?.message ?? "Could not add day / phase");
    if (data.day_end_date !== undefined) {
      await updateProjectDayEndDate(
        db,
        data.businessId,
        data.projectId,
        inserted.id,
        data.day_end_date,
      );
    }
    return { ok: true, id: inserted.id };
  });

export const addProjectSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        projectId: z.string().uuid(),
        dayId: z.string().uuid().nullable().default(null),
        dayDate: z.string().nullable().default(null),
        session_date: z.string().max(40).nullable().optional(),
        session_number: z.number().int().min(1).max(99).default(1),
        session_name: z.string().trim().min(1).max(160),
        session_type: z.string().max(80).default(""),
        start_time: z.string().nullable().default(null),
        end_time: z.string().nullable().default(null),
        location: z.string().max(200).default(""),
        budget: z.number().min(0).max(100_000_000).default(0),
        estimated_cost: z.number().min(0).max(100_000_000).default(0),
        categories: z.array(z.string().max(80)).max(30).default([]),
        assigned_staff: z.array(z.string().max(80)).max(30).default([]),
        category_teams: z.array(categoryTeamSchema).max(30).optional(),
        line_items: z.array(sessionLineItemSchema).max(100).optional(),
        assigned_resources: z.array(z.string().max(80)).max(30).default([]),
        deliverables: z.array(z.string().max(120)).max(30).default([]),
        notes: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const merged = mergeCategoryTeamsIntoSessionFields({
      categoryTeams: data.category_teams,
      categories: data.categories,
      assignedStaff: data.assigned_staff,
    });
    const effectiveDate = (data.session_date ?? "").trim() || data.dayDate;
    let conflicts: {
      conflict_session_id: string;
      conflict_session_name: string;
      overlapping_staff: string[];
      overlapping_resources: string[];
    }[] = [];
    if (effectiveDate && data.start_time && data.end_time) {
      const cf = await (context.supabase as RpcCaller).rpc("check_session_conflicts", {
        _business_id: data.businessId,
        _day_date: effectiveDate,
        _start_time: data.start_time,
        _end_time: data.end_time,
        _staff: merged.assignedStaff,
        _resources: data.assigned_resources,
        _exclude_session_id: null,
      });
      conflicts = (cf.data as typeof conflicts | null) ?? [];
    }
    const { error } = await db.from("universal_project_sessions").insert({
      business_id: data.businessId,
      project_id: data.projectId,
      day_id: data.dayId,
      session_number: data.session_number,
      session_name: data.session_name,
      session_type: data.session_type,
      start_time: data.start_time || null,
      end_time: data.end_time || null,
      location: data.location,
      budget: data.budget,
      estimated_cost: data.estimated_cost,
      categories: merged.categories,
      assigned_staff: merged.assignedStaff,
      assigned_resources: data.assigned_resources,
      deliverables: data.deliverables,
      notes: data.notes,
      custom_values: {
        category_teams: merged.categoryTeams,
        ...(data.session_date?.trim() ? { session_date: data.session_date.trim() } : {}),
        ...(data.line_items?.length ? { line_items: data.line_items } : {}),
      },
      status: "scheduled",
    });
    if (error) throw new Error(error.message);
    await syncProjectTeamMetadata(db, data.businessId, data.projectId);
    return { ok: true, conflicts };
  });

export const updateSessionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        status: z.string().min(1).max(40).optional(),
        client_approved: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const rpc = (context.supabase as RpcCaller).rpc.bind(context.supabase);
    const { data: userData } = await context.supabase.auth.getUser();
    const userId = userData.user?.id;
    const [canRes, adminRes, permRes, viewAsRes] = await Promise.all([
      rpc("can_manage_business", { _business_id: data.businessId }),
      userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false }),
      rpc("has_any_business_permission", { _business_id: data.businessId, _permissions: MULTI_DAY_WRITE_PERMS }),
      rpc("view_as_active_for", { _business_id: data.businessId }),
    ]);
    if (viewAsRes.data === true && adminRes.data !== true) {
      throw new Error("Exit View-As before making changes.");
    }
    const isManager = canRes.data === true || adminRes.data === true || permRes.data === true;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    if (!isManager) {
      const staff = await resolveActiveStaff(context.supabase, data.businessId, userId);
      const sessRes = await db
        .from<{ assigned_staff: unknown; custom_values: unknown }>("universal_project_sessions")
        .select("assigned_staff, custom_values")
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (!staff || !sessRes.data || !sessionMatchesStaff(sessRes.data, staff)) {
        throw new Error("You don't have permission to update this session.");
      }
      if (data.client_approved !== undefined) {
        throw new Error("Only project managers can record client approval.");
      }
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (data.status !== undefined) patch["status"] = data.status;
    if (data.client_approved !== undefined) patch["client_approved"] = data.client_approved;
    const { error } = await db
      .from("universal_project_sessions")
      .update(patch)
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listProjectTeamMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }) => {
    const rpc = (context.supabase as RpcCaller).rpc.bind(context.supabase);
    const { data: userData } = await context.supabase.auth.getUser();
    const userId = userData.user?.id;
    const [canRes, adminRes, permRes, staff] = await Promise.all([
      rpc("can_manage_business", { _business_id: data.businessId }),
      userId ? rpc("has_role", { _user_id: userId, _role: "admin" }) : Promise.resolve({ data: false }),
      rpc("has_any_business_permission", { _business_id: data.businessId, _permissions: MULTI_DAY_READ_PERMS }),
      resolveActiveStaff(context.supabase, data.businessId, userId),
    ]);
    if (canRes.data !== true && adminRes.data !== true && permRes.data !== true && !staff) {
      throw new Error("You don't have permission to view project team members.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const res = await db
      .from<{
        id: string;
        full_name: string;
        display_name?: string | null;
        business_roles?: { name?: string | null } | { name?: string | null }[] | null;
      }>("staff_members")
      .select("id, full_name, display_name, business_roles(name)")
      .eq("business_id", data.businessId)
      .eq("status", "active")
      .is("deleted_at", null)
      .is("archived_at", null)
      .order("full_name");
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? []).map((s) => {
      const br = Array.isArray(s.business_roles) ? s.business_roles[0] : s.business_roles;
      return {
        id: s.id,
        full_name: (s.display_name ?? "").trim() || s.full_name,
        role_name: (br?.name ?? "").trim(),
      };
    });
  });

export const updateProjectDay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        label: z.string().trim().min(1).max(120),
        day_date: z.string().nullable().default(null),
        day_end_date: z.string().nullable().optional(),
        location: z.string().max(200).default(""),
        notes: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { data: updRow, error } = await db
      .from<{ project_id: string }>("universal_project_days")
      .update({
        label: data.label,
        day_date: data.day_date || null,
        location: data.location,
        notes: data.notes,
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("project_id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (updRow?.project_id) {
      if (data.day_end_date !== undefined) {
        await updateProjectDayEndDate(
          db,
          data.businessId,
          updRow.project_id,
          data.id,
          data.day_end_date,
        );
      }
      await syncProjectTeamMetadata(db, data.businessId, updRow.project_id);
    }
    return { ok: true };
  });

export const deleteProjectDay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const dayRow = await db
      .from<{ project_id: string }>("universal_project_days")
      .select("project_id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    await db
      .from("universal_project_sessions")
      .delete()
      .eq("day_id", data.id)
      .eq("business_id", data.businessId);
    const { error } = await db
      .from("universal_project_days")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (dayRow.data?.project_id) {
      await updateProjectDayEndDate(db, data.businessId, dayRow.data.project_id, data.id, null);
      await syncProjectTeamMetadata(db, data.businessId, dayRow.data.project_id);
    }
    return { ok: true };
  });

export const updateProjectSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        id: z.string().uuid(),
        dayId: z.string().uuid().nullable().default(null),
        dayDate: z.string().nullable().default(null),
        session_date: z.string().max(40).nullable().optional(),
        session_name: z.string().trim().min(1).max(160),
        session_type: z.string().max(80).default(""),
        start_time: z.string().nullable().default(null),
        end_time: z.string().nullable().default(null),
        location: z.string().max(200).default(""),
        budget: z.number().min(0).max(100_000_000).default(0),
        estimated_cost: z.number().min(0).max(100_000_000).default(0),
        categories: z.array(z.string().max(80)).max(30).default([]),
        assigned_staff: z.array(z.string().max(80)).max(30).default([]),
        category_teams: z.array(categoryTeamSchema).max(30).optional(),
        line_items: z.array(sessionLineItemSchema).max(100).optional(),
        assigned_resources: z.array(z.string().max(80)).max(30).default([]),
        deliverables: z.array(z.string().max(120)).max(30).default([]),
        notes: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const merged = mergeCategoryTeamsIntoSessionFields({
      categoryTeams: data.category_teams,
      categories: data.categories,
      assignedStaff: data.assigned_staff,
    });
    const effectiveDate = (data.session_date ?? "").trim() || data.dayDate;
    let conflicts: {
      conflict_session_id: string;
      conflict_session_name: string;
      overlapping_staff: string[];
      overlapping_resources: string[];
    }[] = [];
    if (effectiveDate && data.start_time && data.end_time) {
      const cf = await (context.supabase as RpcCaller).rpc("check_session_conflicts", {
        _business_id: data.businessId,
        _day_date: effectiveDate,
        _start_time: data.start_time,
        _end_time: data.end_time,
        _staff: merged.assignedStaff,
        _resources: data.assigned_resources,
        _exclude_session_id: data.id,
      });
      conflicts = (cf.data as typeof conflicts | null) ?? [];
    }
    const existingRow = await db
      .from<{ project_id: string; custom_values: unknown }>("universal_project_sessions")
      .select("project_id, custom_values")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    const prevCustom =
      existingRow.data?.custom_values &&
      typeof existingRow.data.custom_values === "object" &&
      !Array.isArray(existingRow.data.custom_values)
        ? ({ ...(existingRow.data.custom_values as Record<string, unknown>) })
        : {};
    if (data.session_date !== undefined) {
      if (data.session_date?.trim()) prevCustom["session_date"] = data.session_date.trim();
      else delete prevCustom["session_date"];
    }
    if (data.line_items !== undefined) {
      prevCustom["line_items"] = data.line_items as unknown as JsonValue;
    }
    prevCustom["category_teams"] = merged.categoryTeams as unknown as JsonValue;
    const { error } = await db
      .from("universal_project_sessions")
      .update({
        day_id: data.dayId,
        session_name: data.session_name,
        session_type: data.session_type,
        start_time: data.start_time || null,
        end_time: data.end_time || null,
        location: data.location,
        budget: data.budget,
        estimated_cost: data.estimated_cost,
        categories: merged.categories,
        assigned_staff: merged.assignedStaff,
        assigned_resources: data.assigned_resources,
        deliverables: data.deliverables,
        notes: data.notes,
        custom_values: prevCustom,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (existingRow.data?.project_id) {
      await syncProjectTeamMetadata(db, data.businessId, existingRow.data.project_id);
    }
    return { ok: true, conflicts };
  });

export const deleteProjectSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const existingRow = await db
      .from<{ project_id: string }>("universal_project_sessions")
      .select("project_id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    const { error } = await db
      .from("universal_project_sessions")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    if (existingRow.data?.project_id) {
      await syncProjectTeamMetadata(db, data.businessId, existingRow.data.project_id);
    }
    return { ok: true };
  });

export const syncQuoteToProjectSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bid, quotationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const quoteRes = await db
      .from<{
        id: string;
        number: string;
        title: string;
        status: string;
        customer_id: string | null;
        lead_id: string | null;
        assigned_staff_id: string | null;
        total: number;
        items: unknown;
      }>("quotations")
      .select("id, number, title, status, customer_id, lead_id, assigned_staff_id, total, items")
      .eq("id", data.quotationId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (quoteRes.error) throw new Error(quoteRes.error.message);
    const quote = quoteRes.data;
    if (!quote) throw new Error("Quotation not found.");

    const schedule = buildProjectScheduleFromQuote(quote.items);
    if (schedule.days.length === 0 || schedule.sessions.length === 0) {
      throw new Error("Add at least one Day & Session on this quotation before syncing to a multi-day schedule.");
    }

    const existingRes = await db
      .from<{ id: string }>("projects")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("custom->>quotation_id", quote.id)
      .limit(1)
      .maybeSingle();
    if (existingRes.error) throw new Error(existingRes.error.message);

    const projectName = (quote.title?.trim() || `Event ${quote.number}`).slice(0, 160);
    const projectBudget = Math.max(0, Number(quote.total ?? schedule.totalBudget) || schedule.totalBudget);
    const projectCustom = {
      quotation_id: quote.id,
      quotation_number: quote.number,
      lead_id: quote.lead_id,
      multi_session: true,
      team_ids: schedule.teamIds,
      team_names: schedule.teamNames,
      category_teams: schedule.projectCategoryTeams,
    };

    let projectId = existingRes.data?.id ?? null;
    if (projectId) {
      const upd = await db
        .from("projects")
        .update({
          name: projectName,
          customer_id: quote.customer_id,
          manager_staff_id: quote.assigned_staff_id,
          start_date: schedule.startDate,
          due_date: schedule.dueDate,
          budget: projectBudget,
          status: quote.status === "accepted" ? "active" : "planning",
          custom: projectCustom,
        })
        .eq("id", projectId)
        .eq("business_id", data.businessId);
      if (upd.error) throw new Error(upd.error.message);
      await db.from("universal_project_sessions").delete().eq("project_id", projectId).eq("business_id", data.businessId);
      await db.from("universal_project_days").delete().eq("project_id", projectId).eq("business_id", data.businessId);
    } else {
      const ins = await db
        .from("projects")
        .insert({
          business_id: data.businessId,
          name: projectName,
          customer_id: quote.customer_id,
          manager_staff_id: quote.assigned_staff_id,
          start_date: schedule.startDate,
          due_date: schedule.dueDate,
          budget: projectBudget,
          status: quote.status === "accepted" ? "active" : "planning",
          description: `Multi-day schedule synced from quotation ${quote.number}`,
          custom: projectCustom,
        })
        .select("id")
        .single();
      if (ins.error || !ins.data) throw new Error(ins.error?.message ?? "Couldn't create linked project.");
      projectId = String((ins.data as { id: string }).id);
    }

    const dayIdByNumber = new Map<number, string>();
    const dayEndDates: Record<string, string> = {};
    for (const d of schedule.days) {
      const dRes = await db
        .from("universal_project_days")
        .insert({
          business_id: data.businessId,
          project_id: projectId,
          day_number: d.day_number,
          day_date: d.day_date,
          label: d.label,
          location: d.location,
        })
        .select("id")
        .single();
      if (dRes.error || !dRes.data) throw new Error(dRes.error?.message ?? "Couldn't insert project day.");
      const insertedDayId = String((dRes.data as { id: string }).id);
      dayIdByNumber.set(d.day_number, insertedDayId);
      if (d.day_end_date) {
        dayEndDates[insertedDayId] = d.day_end_date;
      }
    }
    if (Object.keys(dayEndDates).length > 0) {
      await db
        .from("projects")
        .update({ custom: { ...projectCustom, day_end_dates: dayEndDates } })
        .eq("id", projectId)
        .eq("business_id", data.businessId);
    }

    let conflictsTotal = 0;
    for (const ses of schedule.sessions) {
      const dayId = dayIdByNumber.get(ses.day_number) ?? null;
      if (ses.day_date && ses.start_time && ses.end_time) {
        const cf = await (context.supabase as RpcCaller).rpc("check_session_conflicts", {
          _business_id: data.businessId,
          _day_date: ses.day_date,
          _start_time: ses.start_time,
          _end_time: ses.end_time,
          _staff: ses.assigned_staff,
          _resources: ses.assigned_resources,
          _exclude_session_id: null,
        });
        const cfArr = (cf.data as unknown[] | null) ?? [];
        conflictsTotal += cfArr.length;
      }
      const sRes = await db.from("universal_project_sessions").insert({
        business_id: data.businessId,
        project_id: projectId,
        day_id: dayId,
        session_number: ses.session_number,
        session_name: ses.session_name,
        session_type: ses.session_type,
        start_time: ses.start_time,
        end_time: ses.end_time,
        location: ses.location,
        budget: ses.budget,
        estimated_cost: ses.estimated_cost,
        categories: ses.categories,
        assigned_staff: ses.assigned_staff,
        assigned_resources: ses.assigned_resources,
        deliverables: ses.deliverables,
        custom_values: {
          category_teams: ses.category_teams,
          ...(ses.day_date ? { session_date: ses.day_date } : {}),
          ...(ses.line_items.length > 0 ? { line_items: ses.line_items } : {}),
        },
        status: "scheduled",
      });
      if (sRes.error) throw new Error(sRes.error.message);
    }

    const sanitizedPreview: MultiSessionQuoteItem[] = sanitizePublicQuoteItems(
      Array.isArray(quote.items) ? (quote.items as MultiSessionQuoteItem[]) : [],
    );
    return {
      projectId,
      dayCount: schedule.days.length,
      sessionCount: schedule.sessions.length,
      conflictsCount: conflictsTotal,
      scheduleItemsCount: sanitizedPreview.length,
    };
  });
