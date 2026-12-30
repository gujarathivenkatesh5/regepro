// Server functions for the Universal Business Feature Customisation Engine.
// All writes verify tenant access via can_manage_business() before mutating data.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { asUntypedDb } from "@/lib/untyped-db";
import { buildProjectScheduleFromQuote, sanitizePublicQuoteItems, type MultiSessionQuoteItem } from "@/lib/multi-session-quote";
import {
  DEFAULT_WORKFLOW_STAGES,
  filterWidgetsForModels,
  slugStageKey,
} from "@/lib/customisation-engine-rules";

const bid = z.string().regex(BUSINESS_ID_RE);

type RpcCaller = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const MULTI_DAY_READ_PERMS = ["projects.view", "projects.manage", "shoots.manage", "bookings.view", "bookings.manage", "crm.view", "crm.manage"];
const MULTI_DAY_WRITE_PERMS = ["projects.manage", "shoots.manage", "bookings.manage", "crm.manage"];

async function assertManage(
  supabase: unknown,
  businessId: string,
  opts?: { write?: boolean; perms?: readonly string[] },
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
  status: string;
  start_date: string | null;
  due_date: string | null;
  budget: number;
};

export type ProjectDayRow = {
  id: string;
  project_id: string;
  day_number: number;
  day_date: string | null;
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
      const db = await assertManage(context.supabase, data.businessId);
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
    const db = await assertManage(context.supabase, data.businessId);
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
    const db = await assertManage(context.supabase, data.businessId);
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
    const db = await assertManage(context.supabase, data.businessId, { write: false, perms: MULTI_DAY_READ_PERMS });
    const { data: rows, error } = await db
      .from("projects")
      .select("id, name, status, start_date, due_date, budget")
      .eq("business_id", data.businessId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return ((rows ?? []) as ProjectSummaryRow[]).map((r) => ({
      ...r,
      budget: Number(r.budget ?? 0),
    }));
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
        description: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { data: row, error } = await db
      .from("projects")
      .insert({
        business_id: data.businessId,
        name: data.name,
        start_date: data.start_date || null,
        due_date: data.due_date || null,
        budget: data.budget,
        description: data.description,
        status: "planning",
      })
      .select("id")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Could not create project");
    return { id: String((row as { id: string }).id) };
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
      const db = await assertManage(context.supabase, data.businessId, { write: false, perms: MULTI_DAY_READ_PERMS });
      const [daysRes, sessRes] = await Promise.all([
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
      ]);
      if (daysRes.error) throw new Error(daysRes.error.message);
      if (sessRes.error) throw new Error(sessRes.error.message);
      return {
        days: (daysRes.data ?? []) as ProjectDayRow[],
        sessions: ((sessRes.data ?? []) as ProjectSessionRow[]).map((s) => ({
          ...s,
          budget: Number(s.budget ?? 0),
          estimated_cost: Number(s.estimated_cost ?? 0),
          actual_cost: Number(s.actual_cost ?? 0),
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
        label: z.string().trim().min(1).max(120),
        location: z.string().max(200).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db.from("universal_project_days").insert({
      business_id: data.businessId,
      project_id: data.projectId,
      day_number: data.day_number,
      day_date: data.day_date || null,
      label: data.label,
      location: data.location,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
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
        session_number: z.number().int().min(1).max(99).default(1),
        session_name: z.string().trim().min(1).max(160),
        session_type: z.string().max(80).default(""),
        start_time: z.string().nullable().default(null),
        end_time: z.string().nullable().default(null),
        location: z.string().max(200).default(""),
        budget: z.number().min(0).max(100_000_000).default(0),
        categories: z.array(z.string().max(80)).max(30).default([]),
        assigned_staff: z.array(z.string().max(80)).max(30).default([]),
        assigned_resources: z.array(z.string().max(80)).max(30).default([]),
        deliverables: z.array(z.string().max(120)).max(30).default([]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    let conflicts: {
      conflict_session_id: string;
      conflict_session_name: string;
      overlapping_staff: string[];
      overlapping_resources: string[];
    }[] = [];
    if (data.dayDate && data.start_time && data.end_time) {
      const cf = await (context.supabase as RpcCaller).rpc("check_session_conflicts", {
        _business_id: data.businessId,
        _day_date: data.dayDate,
        _start_time: data.start_time,
        _end_time: data.end_time,
        _staff: data.assigned_staff,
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
      categories: data.categories,
      assigned_staff: data.assigned_staff,
      assigned_resources: data.assigned_resources,
      deliverables: data.deliverables,
      status: "scheduled",
    });
    if (error) throw new Error(error.message);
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
    const db = await assertManage(context.supabase, data.businessId);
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
    const db = await assertManage(context.supabase, data.businessId, { write: false, perms: MULTI_DAY_READ_PERMS });
    const res = await db
      .from<{ id: string; full_name: string; display_name?: string | null }>("staff_members")
      .select("id, full_name, display_name")
      .eq("business_id", data.businessId)
      .eq("status", "active")
      .is("deleted_at", null)
      .is("archived_at", null)
      .order("full_name");
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? []).map((s) => ({
      id: s.id,
      full_name: (s.display_name ?? "").trim() || s.full_name,
    }));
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
        location: z.string().max(200).default(""),
        notes: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db
      .from("universal_project_days")
      .update({
        label: data.label,
        day_date: data.day_date || null,
        location: data.location,
        notes: data.notes,
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteProjectDay = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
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
        session_name: z.string().trim().min(1).max(160),
        session_type: z.string().max(80).default(""),
        start_time: z.string().nullable().default(null),
        end_time: z.string().nullable().default(null),
        location: z.string().max(200).default(""),
        budget: z.number().min(0).max(100_000_000).default(0),
        estimated_cost: z.number().min(0).max(100_000_000).default(0),
        categories: z.array(z.string().max(80)).max(30).default([]),
        assigned_staff: z.array(z.string().max(80)).max(30).default([]),
        assigned_resources: z.array(z.string().max(80)).max(30).default([]),
        deliverables: z.array(z.string().max(120)).max(30).default([]),
        notes: z.string().max(1000).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    let conflicts: {
      conflict_session_id: string;
      conflict_session_name: string;
      overlapping_staff: string[];
      overlapping_resources: string[];
    }[] = [];
    if (data.dayDate && data.start_time && data.end_time) {
      const cf = await (context.supabase as RpcCaller).rpc("check_session_conflicts", {
        _business_id: data.businessId,
        _day_date: data.dayDate,
        _start_time: data.start_time,
        _end_time: data.end_time,
        _staff: data.assigned_staff,
        _resources: data.assigned_resources,
        _exclude_session_id: data.id,
      });
      conflicts = (cf.data as typeof conflicts | null) ?? [];
    }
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
        categories: data.categories,
        assigned_staff: data.assigned_staff,
        assigned_resources: data.assigned_resources,
        deliverables: data.deliverables,
        notes: data.notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true, conflicts };
  });

export const deleteProjectSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertManage(context.supabase, data.businessId);
    const { error } = await db
      .from("universal_project_sessions")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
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
      dayIdByNumber.set(d.day_number, String((dRes.data as { id: string }).id));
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
