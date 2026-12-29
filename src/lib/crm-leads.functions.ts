// Server functions for CRM Lead lifecycle (soft delete, restore, permanent delete),
// DNC key persistence across delete/re-add, per-lead AI prefs/draft history/thumbs,
// saved mixes, custom actions, and hourly AI quota status.
// All writes verify JWT, tenant, View-As block, role permission, and branch scoping server-side.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { chunkIds } from "@/lib/chunk";
import { readAllPages } from "@/lib/complete-read";
import { asUntypedDb } from "@/lib/untyped-db";
import type { Database, Json, Tables } from "@/integrations/supabase/types";
import { countryLocale } from "@/lib/world-locale";
import {
  appendLeadDraftHistory,
  clearLeadDeletedCustom,
  computeLeadContentRevision,
  CRM_AI_HOURLY_LIMIT,
  isDeletedLead,
  markLeadDeletedCustom,
  markLeadDncCustom,
  MAX_CUSTOM_ACTION_INSTRUCTION_LEN,
  MAX_CUSTOM_ACTIONS,
  MAX_SAVED_MIXES,
  mergeLeadAiPrefs,
  normalizeDncMatchKeys,
  parseCustomActionsJson,
  parseSavedMixesJson,
  readLeadDeletedMeta,
  readLeadDncFlag,
  readLeadDraftHistory,
  sanitizeCustomActionInstruction,
  updateLeadDraftThumb,
  type CrmCustomAction,
  type CrmSavedMix,
  type LeadDraftEntry,
} from "./crm-lead-assistant";
import {
  mergeLeadEntityCustom,
  phoneKey,
  readLeadEntityInfo,
  stageLabel,
} from "./crm-rules";
import { CRM_TASKS } from "./crm-prompts";

const RECORD_TASK_IDS = CRM_TASKS.filter((t) => t.scope === "record").map((t) => t.id);
const VALID_RECORD_TASK_SET = new Set<string>(RECORD_TASK_IDS);

type AuthContext = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  userId?: string | undefined;
  claims?: Record<string, unknown> | undefined;
};

type CallerAccess = {
  userId: string;
  userEmail: string;
  isAdmin: boolean;
  isOwnerOrBizMgr: boolean;
  canManage: boolean;
  canViewAll: boolean;
  canOwn: boolean;
  isActiveStaff: boolean;
  isViewAs: boolean;
  staffId: string | null;
  branchId: string | null;
};

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function assertRpcOk(label: string, res: { error?: { message: string } | null }): void {
  if (res.error) throw new Error(`Couldn't verify CRM permissions (${label}): ${res.error.message}`);
}

async function resolveCallerAccess(ctx: AuthContext, businessId: string): Promise<CallerAccess> {
  const sb = ctx.supabase;
  const userId = ctx.userId ?? "";
  const rawEmail = ctx.claims?.["email"];
  const userEmail = typeof rawEmail === "string" ? rawEmail : "";
  if (!userId) throw new Error("Please sign in again.");

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const [masterRes, manageBizRes, crmManageRes, crmViewRes, crmOwnRes, viewAsRes, bizRes, staffRes] =
    await Promise.all([
      sb.rpc("has_role", { _user_id: userId, _role: "admin" }),
      sb.rpc("can_manage_business", { _business_id: businessId }),
      sb.rpc("has_business_permission", { _business_id: businessId, _permission: "crm.manage" }),
      sb.rpc("has_business_permission", { _business_id: businessId, _permission: "crm.view" }),
      sb.rpc("has_business_permission", { _business_id: businessId, _permission: "crm.own" }),
      sb.rpc("view_as_active_for", { _business_id: businessId }),
      supabaseAdmin
        .from("businesses")
        .select("id, account_status, deleted_at, archived_at")
        .eq("id", businessId)
        .maybeSingle(),
      asUntypedDb(supabaseAdmin)
        .from<{
          id: string;
          branch_id: string | null;
          business_roles?: { scope?: string | null; is_active?: boolean | null } | null;
        }>("staff_members")
        .select("id, branch_id, business_roles(scope, is_active)")
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
  assertRpcOk("has_role", masterRes);
  assertRpcOk("can_manage_business", manageBizRes);
  assertRpcOk("crm.manage", crmManageRes);
  assertRpcOk("crm.view", crmViewRes);
  assertRpcOk("crm.own", crmOwnRes);
  assertRpcOk("view_as_active_for", viewAsRes);
  if (bizRes.error) throw new Error(`Couldn't verify business status: ${bizRes.error.message}`);
  if (staffRes.error) throw new Error(`Couldn't verify staff branch assignment: ${staffRes.error.message}`);

  const isAdmin = masterRes.data === true;
  const biz = bizRes.data;
  if (!biz || biz.deleted_at) throw new Error("Business not found.");
  if (
    !isAdmin &&
    (biz.archived_at || biz.account_status === "suspended" || biz.account_status === "archived")
  ) {
    throw new Error("This business is currently suspended or archived.");
  }

  const isOwnerOrBizMgr = manageBizRes.data === true;
  const canManage = isAdmin || isOwnerOrBizMgr || crmManageRes.data === true;
  const canViewAll = canManage || crmViewRes.data === true;
  const canOwn = crmOwnRes.data === true;
  const isViewAs = viewAsRes.data === true;

  const staffRow = staffRes.data ?? null;
  const staffId = staffRow?.id ?? null;
  const isActiveStaff = Boolean(staffId);
  const branchId =
    !isAdmin && !isOwnerOrBizMgr && staffRow?.business_roles?.scope === "branch"
      ? (staffRow.branch_id ?? null)
      : null;

  return {
    userId,
    userEmail,
    isAdmin,
    isOwnerOrBizMgr,
    canManage,
    canViewAll,
    canOwn,
    isActiveStaff,
    isViewAs,
    staffId,
    branchId,
  };
}

function canManageLeadBranch(
  access: CallerAccess,
  leadBranchId: string | null | undefined,
): boolean {
  if (!access.canManage) return false;
  if (access.isAdmin || access.isOwnerOrBizMgr) return true;
  if (!access.branchId) return true;
  return leadBranchId === access.branchId;
}

function canAccessLeadRecord(
  access: CallerAccess,
  lead: { branch_id?: string | null; assigned_staff_id?: string | null },
): boolean {
  if (access.isAdmin || access.isOwnerOrBizMgr) return true;
  // Active staff explicitly assigned a lead/customer always have access even without crm.own or across branches.
  if (access.isActiveStaff && access.staffId && lead.assigned_staff_id === access.staffId) {
    return true;
  }
  if (access.branchId && lead.branch_id && lead.branch_id !== access.branchId) return false;
  if (access.canViewAll) return true;
  return false;
}

function canEditLeadRecord(
  access: CallerAccess,
  lead: { branch_id?: string | null; assigned_staff_id?: string | null },
): boolean {
  if (access.isAdmin || access.isOwnerOrBizMgr) return true;
  if (access.isActiveStaff && access.staffId && lead.assigned_staff_id === access.staffId) {
    return true;
  }
  if (access.canManage) {
    return !access.branchId || !lead.branch_id || lead.branch_id === access.branchId;
  }
  return false;
}

async function writeAudit(
  businessId: string,
  actorId: string,
  action: string,
  details: Record<string, unknown>,
): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    actor_id: actorId,
    business_id: businessId,
    action,
    details: details as NonNullable<Json>,
  });
  if (error) {
    throw new Error(`Couldn't write audit log (${action}): ${error.message}`);
  }
}

function extractAllContactPairs(
  phone: string | null | undefined,
  email: string | null | undefined,
  custom?: unknown,
): { phone?: string; email?: string }[] {
  const out: { phone?: string; email?: string }[] = [];
  if (phone || email) out.push({ ...(phone ? { phone } : {}), ...(email ? { email } : {}) });
  const obj =
    custom && typeof custom === "object" && !Array.isArray(custom)
      ? (custom as Record<string, unknown>)
      : null;
  const contacts = obj && Array.isArray(obj["contacts"]) ? obj["contacts"] : [];
  for (const item of contacts) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const val = typeof rec["value"] === "string" ? rec["value"].trim() : "";
    if (!val) continue;
    const ch = typeof rec["channel"] === "string" ? rec["channel"] : "phone";
    if (ch === "email") out.push({ email: val });
    else out.push({ phone: val });
  }
  return out;
}

async function hashDncKeysForContacts(
  businessId: string,
  contacts: readonly { phone?: string | null | undefined; email?: string | null | undefined }[],
): Promise<string[]> {
  const rawKeys = new Set<string>();
  for (const c of contacts) {
    for (const k of normalizeDncMatchKeys(c.phone, c.email)) rawKeys.add(k);
  }
  return Promise.all([...rawKeys].map((k) => sha256Hex(`${businessId}:${k}`)));
}

async function hashDncKeys(
  businessId: string,
  phone: string | null | undefined,
  email: string | null | undefined,
): Promise<string[]> {
  return hashDncKeysForContacts(businessId, [{ phone, email }]);
}

/** Records hashed phone/email DNC holds in `audit_logs` so deleting & re-adding a lead never clears DNC (C.8). */
async function recordDncHoldIfApplicable(opts: {
  businessId: string;
  actorId: string;
  lead: {
    id: string;
    phone?: string | null;
    email?: string | null;
    customer_id?: string | null;
    custom?: unknown;
  };
  linkedCustomerStatus?: string | null;
  reason?: string;
}): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const isDnc =
    readLeadDncFlag(opts.lead.custom).active ||
    opts.linkedCustomerStatus === "do_not_contact";
  if (!isDnc) return false;
  const hashes = await hashDncKeysForContacts(
    opts.businessId,
    extractAllContactPairs(opts.lead.phone, opts.lead.email, opts.lead.custom),
  );
  if (!hashes.length) return false;
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    actor_id: opts.actorId,
    business_id: opts.businessId,
    action: "crm.lead.dnc_hold",
    details: {
      lead_id: opts.lead.id,
      hashes,
      reason: (opts.reason ?? "Do Not Contact preserved across lead deletion").slice(0, 200),
    } as NonNullable<Json>,
  });
  if (error) {
    throw new Error(`Couldn't persist Do Not Contact hold before deletion: ${error.message}`);
  }
  return true;
}

/** Checks both historical `crm.lead.dnc_hold` hashes and live DNC customers/leads (primary + custom.contacts). */
export async function findDncMatchedHashes(
  businessId: string,
  contacts: readonly { phone?: string | null | undefined; email?: string | null | undefined }[],
): Promise<Set<string>> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const rawKeys = new Set<string>();
  for (const c of contacts) {
    for (const k of normalizeDncMatchKeys(c.phone, c.email)) rawKeys.add(k);
  }
  const matched = new Set<string>();
  if (!rawKeys.size) return matched;

  const [hashedEntries, auditRows, dncCustomers, liveDncLeads] = await Promise.all([
    Promise.all(
      [...rawKeys].map(async (k) => [k, await sha256Hex(`${businessId}:${k}`)] as const),
    ),
    readAllPages<{ details: Json }>((from, to) =>
      supabaseAdmin
        .from("audit_logs")
        .select("details")
        .eq("business_id", businessId)
        .eq("action", "crm.lead.dnc_hold")
        .order("id")
        .range(from, to),
    ),
    readAllPages<{ phone: string; email: string; status: string; custom: Json }>((from, to) =>
      supabaseAdmin
        .from("customers")
        .select("phone, email, status, custom")
        .eq("business_id", businessId)
        .order("id")
        .range(from, to),
    ).then((rows) => rows.filter((c) => c.status === "do_not_contact" || readLeadDncFlag(c.custom).active)),
    readAllPages<{ phone: string; email: string; custom: Json }>((from, to) =>
      supabaseAdmin
        .from("leads")
        .select("phone, email, custom")
        .eq("business_id", businessId)
        .order("id")
        .range(from, to),
    ).then((rows) => rows.filter((l) => !isDeletedLead(l) && readLeadDncFlag(l.custom).active)),
  ]);

  const rawToHash = new Map<string, string>(hashedEntries);
  const allHashes = new Set<string>(rawToHash.values());

  for (const row of auditRows) {
    const det = row.details && typeof row.details === "object" && !Array.isArray(row.details)
      ? (row.details as Record<string, unknown>)
      : {};
    const hashes = Array.isArray(det["hashes"]) ? det["hashes"] : [];
    for (const h of hashes) {
      if (typeof h === "string" && allHashes.has(h)) matched.add(h);
    }
  }
  const collectMatches = (
    rows: readonly { phone: string; email: string; custom: Json }[],
  ) => {
    for (const row of rows) {
      for (const pair of extractAllContactPairs(row.phone, row.email, row.custom)) {
        for (const k of normalizeDncMatchKeys(pair.phone, pair.email)) {
          const h = rawToHash.get(k);
          if (h) matched.add(h);
        }
      }
    }
  };
  collectMatches(dncCustomers);
  collectMatches(liveDncLeads);
  return matched;
}

export async function isContactBlockedByDncHistory(
  businessId: string,
  phone: string | null | undefined,
  email: string | null | undefined,
  custom?: unknown,
): Promise<boolean> {
  const matched = await findDncMatchedHashes(
    businessId,
    extractAllContactPairs(phone, email, custom),
  );
  return matched.size > 0;
}

// ---------- Soft Delete / Restore / Permanent Delete (C.1–C.9) ----------
type BulkLeadResult = {
  succeeded: number;
  failed: number;
  succeededIds: string[];
  errors: { id: string; reason: string }[];
};

export const softDeleteLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadIds: z.array(z.string().uuid()).min(1).max(200),
        reason: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BulkLeadResult> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before deleting leads.");
    if (!access.canManage) {
      throw new Error("Only the owner, admin, or staff with CRM Manage permission can delete leads.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uniqueIds = [...new Set(data.leadIds)];
    const rows: { id: string; name: string; status: string; phone: string; email: string; branch_id: string | null; customer_id: string | null; custom: Json }[] = [];
    for (const chunk of chunkIds(uniqueIds, 40)) {
      const { data: part, error } = await supabaseAdmin
        .from("leads")
        .select("id, name, status, phone, email, branch_id, customer_id, custom")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (error) throw new Error(`Couldn't load leads for deletion: ${error.message}`);
      rows.push(...(part ?? []));
    }

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const custIds = [...new Set(rows.map((r) => r.customer_id).filter((x): x is string => !!x))];
    const custStatusMap = new Map<string, string>();
    for (const chunk of chunkIds(custIds, 40)) {
      const { data: custRows, error: custErr } = await supabaseAdmin
        .from("customers")
        .select("id, status")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (custErr) throw new Error(`Couldn't verify linked customer statuses: ${custErr.message}`);
      for (const c of custRows ?? []) custStatusMap.set(c.id, c.status);
    }

    const succeededIds: string[] = [];
    const errors: { id: string; reason: string }[] = [];
    const nowIso = new Date().toISOString();

    for (const id of uniqueIds) {
      const lead = rowMap.get(id);
      if (!lead) {
        errors.push({ id, reason: "Lead not found in this business." });
        continue;
      }
      if (!canManageLeadBranch(access, lead.branch_id)) {
        errors.push({ id, reason: "You don't have delete permission for this lead's branch." });
        continue;
      }
      if (isDeletedLead(lead)) {
        errors.push({ id, reason: "Lead is already in Deleted leads." });
        continue;
      }
      try {
        const linkedStatus = lead.customer_id ? (custStatusMap.get(lead.customer_id) ?? null) : null;
        await recordDncHoldIfApplicable({
          businessId: data.businessId,
          actorId: access.userId,
          lead,
          linkedCustomerStatus: linkedStatus,
          reason: data.reason || "Soft-deleted while Do Not Contact was active",
        });
        const nextCustom = markLeadDeletedCustom(lead.custom, {
          at: nowIso,
          by: access.userId,
          byEmail: access.userEmail,
          reason: (data.reason ?? "").trim(),
          fromStatus: lead.status,
        });
        const { error: updErr } = await supabaseAdmin
          .from("leads")
          .update({ custom: nextCustom as NonNullable<Json> })
          .eq("id", lead.id)
          .eq("business_id", data.businessId);
        if (updErr) {
          errors.push({ id, reason: updErr.message });
          continue;
        }
        await writeAudit(data.businessId, access.userId, "crm.lead.soft_delete", {
          lead_id: lead.id,
          name: lead.name,
          stage: lead.status,
          branch_id: lead.branch_id,
          customer_id: lead.customer_id,
          reason: (data.reason ?? "").trim(),
          actor_email: access.userEmail,
        });
        succeededIds.push(id);
      } catch (e) {
        errors.push({ id, reason: e instanceof Error ? e.message : "Delete failed." });
      }
    }

    return {
      succeeded: succeededIds.length,
      failed: errors.length,
      succeededIds,
      errors,
    };
  });

export const restoreLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadIds: z.array(z.string().uuid()).min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BulkLeadResult> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before restoring leads.");
    if (!access.canManage) {
      throw new Error("Only the owner, admin, or staff with CRM Manage permission can restore leads.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uniqueIds = [...new Set(data.leadIds)];
    const rows: { id: string; name: string; status: string; phone: string; email: string; branch_id: string | null; custom: Json }[] = [];
    for (const chunk of chunkIds(uniqueIds, 40)) {
      const { data: part, error } = await supabaseAdmin
        .from("leads")
        .select("id, name, status, phone, email, branch_id, custom")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (error) throw new Error(`Couldn't load deleted leads: ${error.message}`);
      rows.push(...(part ?? []));
    }

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const succeededIds: string[] = [];
    const errors: { id: string; reason: string }[] = [];

    for (const id of uniqueIds) {
      const lead = rowMap.get(id);
      if (!lead) {
        errors.push({ id, reason: "Lead not found in this business." });
        continue;
      }
      if (!canManageLeadBranch(access, lead.branch_id)) {
        errors.push({ id, reason: "You don't have restore permission for this lead's branch." });
        continue;
      }
      if (!isDeletedLead(lead)) {
        errors.push({ id, reason: "Lead is not in Deleted leads." });
        continue;
      }
      try {
        let nextCustom = clearLeadDeletedCustom(lead.custom);
        // Never allow restore to clear a historical DNC hold (C.8).
        const blocked = await isContactBlockedByDncHistory(
          data.businessId,
          lead.phone,
          lead.email,
          lead.custom,
        );
        if (blocked && !readLeadDncFlag(nextCustom).active) {
          nextCustom = markLeadDncCustom(nextCustom, "Do Not Contact preserved on restore");
        }
        const { error: updErr } = await supabaseAdmin
          .from("leads")
          .update({ custom: nextCustom as NonNullable<Json> })
          .eq("id", lead.id)
          .eq("business_id", data.businessId);
        if (updErr) {
          errors.push({ id, reason: updErr.message });
          continue;
        }
        await writeAudit(data.businessId, access.userId, "crm.lead.restore", {
          lead_id: lead.id,
          name: lead.name,
          stage: lead.status,
          branch_id: lead.branch_id,
          actor_email: access.userEmail,
        });
        succeededIds.push(id);
      } catch (e) {
        errors.push({ id, reason: e instanceof Error ? e.message : "Restore failed." });
      }
    }

    return {
      succeeded: succeededIds.length,
      failed: errors.length,
      succeededIds,
      errors,
    };
  });

export const permanentDeleteLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadIds: z.array(z.string().uuid()).min(1).max(200),
        confirmText: z.string().trim(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BulkLeadResult> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before permanently deleting leads.");
    if (!access.canManage) {
      throw new Error("Only the owner, admin, or staff with CRM Manage permission can permanently delete leads.");
    }
    if (data.confirmText !== "DELETE") {
      throw new Error('Type "DELETE" to confirm permanent deletion.');
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const uniqueIds = [...new Set(data.leadIds)];
    const rows: { id: string; name: string; status: string; phone: string; email: string; branch_id: string | null; customer_id: string | null; custom: Json }[] = [];
    for (const chunk of chunkIds(uniqueIds, 40)) {
      const { data: part, error } = await supabaseAdmin
        .from("leads")
        .select("id, name, status, phone, email, branch_id, customer_id, custom")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (error) throw new Error(`Couldn't load deleted leads: ${error.message}`);
      rows.push(...(part ?? []));
    }

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const custIds = [...new Set(rows.map((r) => r.customer_id).filter((x): x is string => !!x))];
    const custStatusMap = new Map<string, string>();
    for (const chunk of chunkIds(custIds, 40)) {
      const { data: custRows, error: custErr } = await supabaseAdmin
        .from("customers")
        .select("id, status")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (custErr) throw new Error(`Couldn't verify linked customer statuses: ${custErr.message}`);
      for (const c of custRows ?? []) custStatusMap.set(c.id, c.status);
    }

    const succeededIds: string[] = [];
    const errors: { id: string; reason: string }[] = [];

    for (const id of uniqueIds) {
      const lead = rowMap.get(id);
      if (!lead) {
        errors.push({ id, reason: "Lead not found in this business." });
        continue;
      }
      if (!canManageLeadBranch(access, lead.branch_id)) {
        errors.push({ id, reason: "You don't have delete permission for this lead's branch." });
        continue;
      }
      if (!isDeletedLead(lead)) {
        errors.push({ id, reason: "Move this lead to Deleted leads before permanent deletion." });
        continue;
      }
      try {
        const linkedStatus = lead.customer_id ? (custStatusMap.get(lead.customer_id) ?? null) : null;
        await recordDncHoldIfApplicable({
          businessId: data.businessId,
          actorId: access.userId,
          lead,
          linkedCustomerStatus: linkedStatus,
          reason: "Permanently deleted while Do Not Contact was active",
        });

        // C.5: Never erase a linked customer's activities or quotations — detach lead_id FIRST!
        const detachActsRes = await supabaseAdmin
          .from("crm_activities")
          .update({ lead_id: null })
          .eq("business_id", data.businessId)
          .eq("lead_id", lead.id)
          .not("customer_id", "is", null);
        if (detachActsRes.error) {
          errors.push({ id, reason: `Couldn't detach linked customer activities: ${detachActsRes.error.message}` });
          continue;
        }

        const detachQuotesRes = await supabaseAdmin
          .from("quotations")
          .update({ lead_id: null })
          .eq("business_id", data.businessId)
          .eq("lead_id", lead.id);
        if (detachQuotesRes.error) {
          errors.push({ id, reason: `Couldn't detach quotations: ${detachQuotesRes.error.message}` });
          continue;
        }

        const { error: delErr } = await supabaseAdmin
          .from("leads")
          .delete()
          .eq("id", lead.id)
          .eq("business_id", data.businessId);
        if (delErr) {
          errors.push({ id, reason: delErr.message });
          continue;
        }
        // Write audit record only after delete actually succeeds.
        await writeAudit(data.businessId, access.userId, "crm.lead.permanent_delete", {
          lead_id: lead.id,
          name: lead.name,
          stage: lead.status,
          branch_id: lead.branch_id,
          customer_id: lead.customer_id,
          actor_email: access.userEmail,
        });
        succeededIds.push(id);
      } catch (e) {
        errors.push({ id, reason: e instanceof Error ? e.message : "Permanent delete failed." });
      }
    }

    return {
      succeeded: succeededIds.length,
      failed: errors.length,
      succeededIds,
      errors,
    };
  });

export const listDeletedLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canManage) {
      throw new Error("Only the owner, admin, or staff with CRM Manage permission can view Deleted leads.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rows = await readAllPages<{
      id: string;
      name: string;
      phone: string;
      email: string;
      status: string;
      value: number;
      source: string;
      branch_id: string | null;
      customer_id: string | null;
      interest: string;
      created_at: string;
      custom: Json;
    }>((from, to) =>
      supabaseAdmin
        .from("leads")
        .select("id, name, phone, email, status, value, source, branch_id, customer_id, interest, created_at, custom")
        .eq("business_id", data.businessId)
        .order("updated_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    return rows
      .filter((r) => isDeletedLead(r) && canManageLeadBranch(access, r.branch_id))
      .map((r) => {
        const meta = readLeadDeletedMeta(r.custom);
        return {
          id: r.id,
          name: r.name,
          phone: r.phone,
          email: r.email,
          status: r.status,
          stageLabel: stageLabel(r.status),
          value: Number(r.value),
          source: r.source,
          interest: r.interest,
          customerId: r.customer_id,
          branchId: r.branch_id,
          deletedAt: meta?.at ?? "",
          deletedByEmail: meta?.byEmail ?? "",
          reason: meta?.reason ?? "",
          isDnc: readLeadDncFlag(r.custom).active,
        };
      });
  });

export const checkDncMatches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        contacts: z
          .array(
            z.object({
              phone: z.string().max(40).optional(),
              email: z.string().max(260).optional(),
              extraContacts: z
                .array(
                  z.object({
                    phone: z.string().max(40).optional(),
                    email: z.string().max(260).optional(),
                  }),
                )
                .max(50)
                .optional(),
            }),
          )
          .max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    const expanded: { phone?: string; email?: string }[] = [];
    const perRowPairs: { phone?: string; email?: string }[][] = data.contacts.map((c) => {
      const pairs: { phone?: string; email?: string }[] = [
        ...(c.phone || c.email ? [{ ...(c.phone ? { phone: c.phone } : {}), ...(c.email ? { email: c.email } : {}) }] : []),
        ...(c.extraContacts ?? []).map((ec) => ({
          ...(ec.phone ? { phone: ec.phone } : {}),
          ...(ec.email ? { email: ec.email } : {}),
        })),
      ];
      expanded.push(...pairs);
      return pairs;
    });
    const matched = await findDncMatchedHashes(data.businessId, expanded);
    const blockedIndices: number[] = [];
    if (matched.size > 0) {
      const rowFlags = await Promise.all(
        perRowPairs.map(async (pairs) => {
          if (!pairs.length) return false;
          const hashes = await hashDncKeysForContacts(data.businessId, pairs);
          return hashes.some((h) => matched.has(h));
        }),
      );
      rowFlags.forEach((blocked, idx) => {
        if (blocked) blockedIndices.push(idx);
      });
    }
    return { blockedIndices };
  });

const entityTypeZod = z.enum([
  "individual",
  "business",
  "b2b2c",
  "d2c",
  "b2g",
  "b2e",
  "b2b2b",
]);
const leadTypeChoiceZod = z.enum([
  "auto",
  "individual",
  "business",
  "b2b2c",
  "d2c",
  "b2g",
  "b2e",
  "b2b2b",
]);
const entityTypeOptionalEmptyZod = z.enum([
  "",
  "individual",
  "business",
  "b2b2c",
  "d2c",
  "b2g",
  "b2e",
  "b2b2b",
]);

// ---------- Per-lead / per-customer AI prefs, confirmed CRM field save, draft history & thumbs ----------
export const saveLeadAiPrefs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        leadTypeOverride: leadTypeChoiceZod.optional(),
        customerLanguage: z.string().max(80).optional(),
        strategyLanguage: z.string().max(80).optional(),
        selectedPhone: z.string().max(40).optional(),
        excludedCustomKeys: z.array(z.string().max(80)).max(100).optional(),
        resolvedAmbiguousFields: z.array(z.string().max(60)).max(50).optional(),
      })
      .refine((v) => Boolean(v.leadId) !== Boolean(v.customerId), {
        message: "Provide either leadId or customerId.",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before updating record preferences.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have edit permission for this record.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isLead = Boolean(data.leadId);
    const table = isLead ? "leads" : "customers";
    const id = (data.leadId ?? data.customerId)!;
    const { data: rec, error } = await asUntypedDb(supabaseAdmin)
      .from<{ id: string; branch_id: string | null; assigned_staff_id: string | null; custom: Json }>(table)
      .select("id, branch_id, assigned_staff_id, custom")
      .eq("id", id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!rec || (isLead && isDeletedLead(rec))) throw new Error(isLead ? "Lead not found." : "Customer not found.");
    if (!canEditLeadRecord(access, rec)) throw new Error("You don't have access to this record.");

    const nextCustom = mergeLeadAiPrefs(rec.custom, {
      ...(data.leadTypeOverride !== undefined ? { leadTypeOverride: data.leadTypeOverride } : {}),
      ...(data.customerLanguage !== undefined ? { customerLanguage: data.customerLanguage } : {}),
      ...(data.strategyLanguage !== undefined ? { strategyLanguage: data.strategyLanguage } : {}),
      ...(data.selectedPhone !== undefined ? { selectedPhone: data.selectedPhone } : {}),
      ...(data.excludedCustomKeys !== undefined ? { excludedCustomKeys: data.excludedCustomKeys } : {}),
      ...(data.resolvedAmbiguousFields !== undefined
        ? { resolvedAmbiguousFields: data.resolvedAmbiguousFields }
        : {}),
    });
    const { data: saved, error: updErr } = await asUntypedDb(supabaseAdmin)
      .from<{ updated_at: string }>(table)
      .update({ custom: nextCustom as NonNullable<Json> })
      .eq("id", rec.id)
      .eq("business_id", data.businessId)
      .select("updated_at")
      .single();
    if (updErr) throw new Error(updErr.message);
    return { ok: true, updatedAt: saved?.updated_at ?? new Date().toISOString() };
  });

export const saveLeadEntityConfirm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        entityType: entityTypeOptionalEmptyZod.optional(),
        businessName: z.string().max(120).optional(),
        businessCategory: z.string().max(60).optional(),
        contactPerson: z.string().max(120).optional(),
        interest: z.string().max(200).optional(),
        notes: z.string().max(2000).optional(),
        preferredTime: z.string().max(80).optional(),
        b2cExtras: z
          .object({
            need: z.string().max(200).optional(),
            preferredTime: z.string().max(120).optional(),
            budget: z.string().max(120).optional(),
            pastPurchases: z.string().max(300).optional(),
            visits: z.string().max(160).optional(),
            loyalty: z.string().max(160).optional(),
          })
          .optional(),
        b2bExtras: z
          .object({
            businessName: z.string().max(120).optional(),
            category: z.string().max(120).optional(),
            subcategory: z.string().max(120).optional(),
            products: z.string().max(400).optional(),
            services: z.string().max(400).optional(),
            contactPerson: z.string().max(120).optional(),
            role: z.string().max(120).optional(),
            decisionMaker: z.string().max(120).optional(),
            website: z.string().max(300).optional(),
            yearEstablished: z.string().max(40).optional(),
            openingHours: z.string().max(400).optional(),
            ratingsByPlatform: z.string().max(400).optional(),
            companySize: z.string().max(120).optional(),
            budget: z.string().max(120).optional(),
            buyingTimeline: z.string().max(120).optional(),
            currentSolution: z.string().max(200).optional(),
          })
          .optional(),
      })
      .refine((v) => Boolean(v.leadId) !== Boolean(v.customerId), {
        message: "Provide either leadId or customerId.",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before saving changes to a record.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have edit permission for this record.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isLead = Boolean(data.leadId);
    const table = isLead ? "leads" : "customers";
    const id = (data.leadId ?? data.customerId)!;
    const { data: rec, error } = await asUntypedDb(supabaseAdmin)
      .from<{ id: string; branch_id: string | null; assigned_staff_id: string | null; custom: Json }>(table)
      .select("id, branch_id, assigned_staff_id, custom")
      .eq("id", id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!rec || (isLead && isDeletedLead(rec))) throw new Error(isLead ? "Lead not found." : "Customer not found.");
    if (!canEditLeadRecord(access, rec)) throw new Error("You don't have access to this record.");

    const existingEnt = readLeadEntityInfo(rec.custom);
    const b2b = data.b2bExtras;
    const b2c = data.b2cExtras;
    const resolvedBizName =
      data.businessName !== undefined
        ? data.businessName
        : b2b?.businessName !== undefined
          ? b2b.businessName
          : existingEnt.businessName;
    const resolvedCat =
      data.businessCategory !== undefined
        ? data.businessCategory
        : b2b?.category !== undefined
          ? b2b.category
          : existingEnt.businessCategory;
    const resolvedContact =
      data.contactPerson !== undefined
        ? data.contactPerson
        : b2b?.contactPerson !== undefined
          ? b2b.contactPerson
          : existingEnt.contactPerson;
    const mergedCustom: Record<string, unknown> = mergeLeadEntityCustom(rec.custom, {
      entityType: data.entityType !== undefined ? data.entityType : existingEnt.entityType,
      businessName: resolvedBizName,
      businessCategory: resolvedCat,
      contactPerson: resolvedContact,
    });
    const setExtra = (key: string, val: string | undefined) => {
      if (val === undefined) return;
      const trimmed = val.trim();
      if (trimmed) mergedCustom[key] = trimmed;
      else delete mergedCustom[key];
    };
    if (b2c) {
      setExtra("budget", b2c.budget);
      setExtra("past_purchases", b2c.pastPurchases);
      setExtra("visits", b2c.visits);
      setExtra("loyalty", b2c.loyalty);
    }
    const setListExtra = (key: string, val: string | undefined) => {
      if (val === undefined) return;
      const items = val
        .split(/[,;|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length) mergedCustom[key] = [...new Set(items)];
      else delete mergedCustom[key];
    };
    if (b2b) {
      setExtra("subcategory", b2b.subcategory);
      setListExtra("products", b2b.products);
      setListExtra("services", b2b.services);
      setExtra("role", b2b.role);
      setExtra("decision_maker", b2b.decisionMaker);
      setExtra("website", b2b.website);
      setExtra("year_established", b2b.yearEstablished);
      setExtra("opening_hours_note", b2b.openingHours);
      setExtra("ratings_note", b2b.ratingsByPlatform);
      setExtra("company_size", b2b.companySize);
      setExtra("budget", b2b.budget);
      setExtra("buying_timeline", b2b.buyingTimeline);
      setExtra("current_solution", b2b.currentSolution);
    }
    const patch: Record<string, unknown> = { custom: mergedCustom };
    const resolvedInterest = data.interest !== undefined ? data.interest : b2c?.need;
    const resolvedPreferredTime =
      data.preferredTime !== undefined ? data.preferredTime : b2c?.preferredTime;
    if (isLead) {
      if (resolvedInterest !== undefined) patch["interest"] = resolvedInterest.trim();
      if (data.notes !== undefined) patch["notes"] = data.notes.trim();
      if (resolvedPreferredTime !== undefined) patch["preferred_time"] = resolvedPreferredTime.trim();
    } else {
      if (resolvedBizName !== undefined && (data.businessName !== undefined || b2b?.businessName !== undefined)) {
        patch["company"] = resolvedBizName.trim();
      }
      if (resolvedCat !== undefined && (data.businessCategory !== undefined || b2b?.category !== undefined)) {
        patch["category"] = resolvedCat.trim();
      }
      if (data.notes !== undefined) patch["notes"] = data.notes.trim();
    }

    const { data: saved, error: updErr } = await asUntypedDb(supabaseAdmin)
      .from<{ updated_at: string }>(table)
      .update(patch)
      .eq("id", rec.id)
      .eq("business_id", data.businessId)
      .select("updated_at")
      .single();
    if (updErr) throw new Error(updErr.message);
    return { ok: true, updatedAt: saved?.updated_at ?? new Date().toISOString() };
  });

export const listLeadDrafts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
      })
      .refine((v) => Boolean(v.leadId) !== Boolean(v.customerId), {
        message: "Provide either leadId or customerId.",
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ drafts: LeadDraftEntry[]; updatedAt: string }> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isLead = Boolean(data.leadId);
    const table = isLead ? "leads" : "customers";
    const id = (data.leadId ?? data.customerId)!;
    const { data: rec, error } = await asUntypedDb(supabaseAdmin)
      .from<Record<string, unknown>>(table)
      .select("*")
      .eq("id", id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!rec || (isLead && isDeletedLead(rec as { custom?: unknown }))) {
      throw new Error(isLead ? "Lead not found." : "Customer not found.");
    }
    if (
      !canAccessLeadRecord(access, {
        branch_id: (rec["branch_id"] as string | null | undefined) ?? null,
        assigned_staff_id: (rec["assigned_staff_id"] as string | null | undefined) ?? null,
      })
    ) {
      throw new Error("You don't have access to this record.");
    }
    return {
      drafts: readLeadDraftHistory(rec["custom"]),
      updatedAt: computeLeadContentRevision(rec as Parameters<typeof computeLeadContentRevision>[0]),
    };
  });

export const rateLeadDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid().optional(),
        customerId: z.string().uuid().optional(),
        draftId: z.string().min(1).max(80),
        thumb: z.enum(["up", "down"]).nullable(),
      })
      .refine((v) => Boolean(v.leadId) !== Boolean(v.customerId), {
        message: "Provide either leadId or customerId.",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before rating drafts.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have edit permission to rate drafts in this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isLead = Boolean(data.leadId);
    const table = isLead ? "leads" : "customers";
    const id = (data.leadId ?? data.customerId)!;
    const { data: rec, error } = await asUntypedDb(supabaseAdmin)
      .from<{ id: string; branch_id: string | null; assigned_staff_id: string | null; custom: Json }>(table)
      .select("id, branch_id, assigned_staff_id, custom")
      .eq("id", id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!rec || (isLead && isDeletedLead(rec))) throw new Error(isLead ? "Lead not found." : "Customer not found.");
    if (!canEditLeadRecord(access, rec)) throw new Error("You don't have access to this record.");

    const nextCustom = updateLeadDraftThumb(rec.custom, data.draftId, data.thumb);
    const { error: updErr } = await asUntypedDb(supabaseAdmin)
      .from(table)
      .update({ custom: nextCustom as NonNullable<Json> })
      .eq("id", rec.id)
      .eq("business_id", data.businessId);
    if (updErr) throw new Error(updErr.message);
    return { ok: true };
  });

/** Server-internal helper called after generating a draft on a lead OR customer — never writes `crm_activities` (F.5). */
export async function appendDraftToRecordServer(opts: {
  businessId: string;
  table: "leads" | "customers";
  recordId: string;
  entry: LeadDraftEntry;
}): Promise<{ saved: boolean; error?: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rec, error } = await asUntypedDb(supabaseAdmin)
    .from<Record<string, unknown>>(opts.table)
    .select("*")
    .eq("id", opts.recordId)
    .eq("business_id", opts.businessId)
    .maybeSingle();
  if (error) return { saved: false, error: error.message };
  if (!rec || (opts.table === "leads" && isDeletedLead(rec as { custom?: unknown }))) {
    return { saved: false, error: "Record was not found or was deleted." };
  }
  const entry = {
    ...opts.entry,
    recordUpdatedAt:
      opts.entry.recordUpdatedAt ||
      computeLeadContentRevision(rec as Parameters<typeof computeLeadContentRevision>[0]),
  };
  const nextCustom = appendLeadDraftHistory(rec["custom"], entry);
  const { error: updErr } = await asUntypedDb(supabaseAdmin)
    .from(opts.table)
    .update({ custom: nextCustom as NonNullable<Json> })
    .eq("id", opts.recordId)
    .eq("business_id", opts.businessId);
  if (updErr) return { saved: false, error: updErr.message };
  return { saved: true };
}

export async function appendDraftToLeadServer(opts: {
  businessId: string;
  leadId: string;
  entry: LeadDraftEntry;
}): Promise<{ saved: boolean; error?: string }> {
  return appendDraftToRecordServer({
    businessId: opts.businessId,
    table: "leads",
    recordId: opts.leadId,
    entry: opts.entry,
  });
}

export { entityTypeZod };

// ---------- Saved Mixes & Custom Actions (F.2–F.3) ----------
const SAVED_MIXES_FEATURE = "crm_saved_mixes";
const CUSTOM_ACTIONS_FEATURE = "crm_custom_actions";

async function readFeatureJsonRow(businessId: string, feature: string): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("business_ai_task_settings")
    .select("instructions")
    .eq("business_id", businessId)
    .eq("feature", feature)
    .maybeSingle();
  if (error) throw new Error(`Couldn't load ${feature}: ${error.message}`);
  return data?.instructions ?? "";
}

async function writeFeatureJsonRow(
  businessId: string,
  feature: string,
  payloadJson: string,
): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("business_ai_task_settings").upsert(
    {
      business_id: businessId,
      feature,
      enabled: false,
      instructions: payloadJson,
      business_context: "",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id,feature" },
  );
  if (error) {
    if (error.code === "23514" || /check constraint/i.test(error.message)) {
      throw new Error(
        `This database rejects storing "${feature}" in business_ai_task_settings yet. Apply the optional CRM SQL migration to enable server-saved mixes/custom actions.`,
      );
    }
    throw new Error(`Couldn't save ${feature}: ${error.message}`);
  }
}

export const listCrmSavedMixes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }): Promise<CrmSavedMix[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) return [];
    const raw = await readFeatureJsonRow(data.businessId, SAVED_MIXES_FEATURE);
    return parseSavedMixesJson(raw);
  });

export const saveCrmSavedMix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        id: z.string().max(80).optional(),
        name: z.string().trim().min(1).max(60),
        tasks: z.array(z.string()).min(1).max(10),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CrmSavedMix[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before saving mixes.");
    if (!access.canManage && !access.canOwn) {
      throw new Error("You don't have edit permission to save mixes in this business.");
    }
    const cleanTasks = [...new Set(data.tasks.filter((t) => VALID_RECORD_TASK_SET.has(t)))].slice(0, 10);
    if (!cleanTasks.length) throw new Error("Select at least one valid action.");
    const existing = parseSavedMixesJson(await readFeatureJsonRow(data.businessId, SAVED_MIXES_FEATURE));
    const nowIso = new Date().toISOString();
    const id = data.id?.trim() || `mix_${crypto.randomUUID().slice(0, 12)}`;
    const nextItem: CrmSavedMix = { id, name: data.name, tasks: cleanTasks, updatedAt: nowIso };
    const idx = existing.findIndex((m) => m.id === id);
    const next = idx >= 0
      ? existing.map((m, i) => (i === idx ? nextItem : m))
      : [nextItem, ...existing].slice(0, MAX_SAVED_MIXES);
    await writeFeatureJsonRow(data.businessId, SAVED_MIXES_FEATURE, JSON.stringify(next));
    return next;
  });

export const deleteCrmSavedMix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        id: z.string().min(1).max(80),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CrmSavedMix[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before deleting mixes.");
    if (!access.canManage && !access.canOwn) {
      throw new Error("You don't have edit permission to delete mixes in this business.");
    }
    const existing = parseSavedMixesJson(await readFeatureJsonRow(data.businessId, SAVED_MIXES_FEATURE));
    const next = existing.filter((m) => m.id !== data.id);
    await writeFeatureJsonRow(data.businessId, SAVED_MIXES_FEATURE, JSON.stringify(next));
    return next;
  });

export const listCrmCustomActions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }): Promise<CrmCustomAction[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) return [];
    const raw = await readFeatureJsonRow(data.businessId, CUSTOM_ACTIONS_FEATURE);
    return parseCustomActionsJson(raw);
  });

export const saveCrmCustomAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        id: z.string().max(80).optional(),
        name: z.string().trim().min(1).max(60),
        instruction: z.string().trim().min(5).max(MAX_CUSTOM_ACTION_INSTRUCTION_LEN),
        kind: z.enum(["message", "call", "plan", "analyse"]).default("message"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CrmCustomAction[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before saving custom actions.");
    if (!access.isAdmin && !access.isOwnerOrBizMgr && !(access.canManage && !access.branchId)) {
      throw new Error("Only the owner, admin, or business-wide CRM manager can manage custom actions.");
    }
    const instruction = sanitizeCustomActionInstruction(data.instruction);
    if (instruction.length < 5) throw new Error("Enter a short instruction (at least 5 characters).");
    const existing = parseCustomActionsJson(await readFeatureJsonRow(data.businessId, CUSTOM_ACTIONS_FEATURE));
    const nowIso = new Date().toISOString();
    const id = data.id?.trim() || `act_${crypto.randomUUID().slice(0, 12)}`;
    const nextItem: CrmCustomAction = {
      id,
      name: data.name,
      instruction,
      kind: data.kind,
      updatedAt: nowIso,
      createdBy: access.userId,
    };
    const idx = existing.findIndex((a) => a.id === id);
    const next = idx >= 0
      ? existing.map((a, i) => (i === idx ? nextItem : a))
      : [nextItem, ...existing].slice(0, MAX_CUSTOM_ACTIONS);
    await writeFeatureJsonRow(data.businessId, CUSTOM_ACTIONS_FEATURE, JSON.stringify(next));
    await writeAudit(data.businessId, access.userId, "crm.ai.custom_action_saved", {
      action_id: id,
      name: data.name,
      kind: data.kind,
      actor_email: access.userEmail,
    });
    return next;
  });

export const deleteCrmCustomAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        id: z.string().min(1).max(80),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CrmCustomAction[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before deleting custom actions.");
    if (!access.isAdmin && !access.isOwnerOrBizMgr && !(access.canManage && !access.branchId)) {
      throw new Error("Only the owner, admin, or business-wide CRM manager can delete custom actions.");
    }
    const existing = parseCustomActionsJson(await readFeatureJsonRow(data.businessId, CUSTOM_ACTIONS_FEATURE));
    const next = existing.filter((a) => a.id !== data.id);
    await writeFeatureJsonRow(data.businessId, CUSTOM_ACTIONS_FEATURE, JSON.stringify(next));
    await writeAudit(data.businessId, access.userId, "crm.ai.custom_action_deleted", {
      action_id: data.id,
      actor_email: access.userEmail,
    });
    return next;
  });

// ---------- Hourly CRM AI quota status (F.6) ----------
export async function recordCrmAiRequestAudit(
  businessId: string,
  userId: string,
  taskLabel: string,
): Promise<{ ok: boolean; error?: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("audit_logs").insert({
    actor_id: userId,
    business_id: businessId,
    action: "crm.ai.request",
    details: { task: taskLabel.slice(0, 80) } as NonNullable<Json>,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function readCrmAiQuotaCount(userId: string): Promise<{
  limit: number;
  used: number;
  remaining: number;
  windowMinutes: number;
}> {
  if (!userId) {
    return { limit: CRM_AI_HOURLY_LIMIT, used: 0, remaining: CRM_AI_HOURLY_LIMIT, windowMinutes: 60 };
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await supabaseAdmin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("actor_id", userId)
    .eq("action", "crm.ai.request")
    .gte("created_at", since);
  if (error) throw new Error(`Couldn't verify CRM AI quota usage: ${error.message}`);
  const used = Math.min(CRM_AI_HOURLY_LIMIT, count ?? 0);
  return {
    limit: CRM_AI_HOURLY_LIMIT,
    used,
    remaining: Math.max(0, CRM_AI_HOURLY_LIMIT - used),
    windowMinutes: 60,
  };
}

export const getCrmAiQuotaStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    return readCrmAiQuotaCount(access.userId);
  });

// ---------- Staff Assigned Leads Visibility & Cross-Branch Board Sync ----------
const LEAD_STAGE_ZOD = z.enum([
  "new",
  "contacted",
  "qualified",
  "follow_up",
  "proposal",
  "negotiation",
  "won",
  "lost",
]);

export type CrmBoardResult = {
  leads: Tables<"leads">[];
  pages: { id: string; title: string }[];
  myStaffId: string | null;
  isManager: boolean;
  seeAll: boolean;
  hasOwnPerm: boolean;
};

export const hasStaffAssignedLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }): Promise<{ assignedCount: number; staffId: string | null }> => {
    const ctx = context as AuthContext;
    const userId = ctx.userId ?? "";
    if (!userId) throw new Error("Please sign in again.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [bizRes, staffRes] = await Promise.all([
      supabaseAdmin
        .from("businesses")
        .select("id, account_status, deleted_at, archived_at")
        .eq("id", data.businessId)
        .maybeSingle(),
      supabaseAdmin
        .from("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
    ]);
    if (bizRes.error) throw new Error(`Couldn't verify business status: ${bizRes.error.message}`);
    if (staffRes.error) throw new Error(`Couldn't verify staff assignment: ${staffRes.error.message}`);

    const biz = bizRes.data;
    if (
      !biz ||
      biz.deleted_at ||
      biz.archived_at ||
      biz.account_status === "suspended" ||
      biz.account_status === "archived"
    ) {
      return { assignedCount: 0, staffId: null };
    }

    const staffId = staffRes.data?.id ?? null;
    if (!staffId) return { assignedCount: 0, staffId: null };

    const assignedRows = await readAllPages<{ id: string; custom: Json }>((from, to) =>
      supabaseAdmin
        .from("leads")
        .select("id, custom")
        .eq("business_id", data.businessId)
        .eq("assigned_staff_id", staffId)
        .order("id")
        .range(from, to),
    );
    const assignedCount = assignedRows.filter((l) => !isDeletedLead(l)).length;
    return { assignedCount, staffId };
  });

export const listCrmLeadsBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }): Promise<CrmBoardResult> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [rawLeads, pageRows] = await Promise.all([
      access.canViewAll
        ? readAllPages<Tables<"leads">>((from, to) =>
            supabaseAdmin
              .from("leads")
              .select("*")
              .eq("business_id", data.businessId)
              .order("created_at", { ascending: false })
              .order("id", { ascending: false })
              .range(from, to),
          )
        : access.staffId
          ? readAllPages<Tables<"leads">>((from, to) =>
              supabaseAdmin
                .from("leads")
                .select("*")
                .eq("business_id", data.businessId)
                .eq("assigned_staff_id", access.staffId!)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(from, to),
            )
          : Promise.resolve([] as Tables<"leads">[]),
      readAllPages<{ id: string; title: string }>((from, to) =>
        supabaseAdmin
          .from("landing_pages")
          .select("id, title")
          .eq("business_id", data.businessId)
          .is("deleted_at", null)
          .order("id")
          .range(from, to),
      ),
    ]);

    const leads = rawLeads
      .filter((l) => {
        if (isDeletedLead(l)) {
          return access.canManage && canManageLeadBranch(access, l.branch_id);
        }
        return canAccessLeadRecord(access, l);
      })
      .map((l) => ({ ...l, value: Number(l.value) }));

    return {
      leads,
      pages: pageRows,
      myStaffId: access.staffId,
      isManager: access.canManage,
      seeAll: access.canViewAll,
      hasOwnPerm: access.canOwn,
    };
  });

export const getCrmRefsServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    type StaffRefRow = {
      id: string;
      full_name: string;
      display_name: string;
      branch_id: string | null;
      business_roles?: { permissions?: string[] | null } | null;
    };
    const [staffRows, branchRows, settingsRes, bizRes] = await Promise.all([
      readAllPages<StaffRefRow>((from, to) =>
        asUntypedDb(supabaseAdmin)
          .from<StaffRefRow>("staff_members")
          .select("id, full_name, display_name, branch_id, business_roles(permissions)")
          .eq("business_id", data.businessId)
          .eq("status", "active")
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("full_name")
          .order("id")
          .range(from, to),
      ),
      readAllPages<{ id: string; name: string }>((from, to) =>
        supabaseAdmin
          .from("branches")
          .select("id, name")
          .eq("business_id", data.businessId)
          .eq("is_active", true)
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("position")
          .order("id")
          .range(from, to),
      ),
      supabaseAdmin
        .from("crm_settings")
        .select("currency, auto_assign")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      supabaseAdmin
        .from("businesses")
        .select("country, timezone")
        .eq("id", data.businessId)
        .maybeSingle(),
    ]);
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (bizRes.error) throw new Error(bizRes.error.message);

    const team = staffRows.map((s) => {
      const perms = s.business_roles?.permissions ?? [];
      return {
        id: s.id,
        full_name: s.display_name?.trim() || s.full_name,
        branch_id: s.branch_id ?? "",
        can_own: perms.includes("crm.own") || perms.includes("crm.manage"),
      };
    });
    const loc = countryLocale(bizRes.data?.country);
    return {
      team,
      branches: branchRows,
      currency: settingsRes.data?.currency?.trim() || loc.currency,
      autoAssign: settingsRes.data?.auto_assign ?? false,
      country: bizRes.data?.country ?? "",
      timezone: bizRes.data?.timezone?.trim() || loc.timezone,
    };
  });

export const updateAssignedLeadStatusOrNotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid(),
        status: LEAD_STAGE_ZOD.optional(),
        lost_reason: z.string().max(200).optional(),
        name: z.string().trim().min(1).max(120).optional(),
        phone: z.string().max(30).optional(),
        email: z.string().max(255).optional(),
        interest: z.string().max(200).optional(),
        notes: z.string().max(2000).optional(),
        next_step: z.string().max(500).optional(),
        value: z.number().min(0).max(999_999_999_999).optional(),
        expected_close: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        source: z.string().max(60).optional(),
        consent: z.boolean().optional(),
        entityType: entityTypeOptionalEmptyZod.optional(),
        businessName: z.string().max(120).optional(),
        businessCategory: z.string().max(60).optional(),
        contactPerson: z.string().max(120).optional(),
        assigned_staff_id: z.string().uuid().nullable().optional(),
        branch_id: z.string().uuid().nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ lead: Tables<"leads"> }> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before updating leads.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have permission to update leads in this business.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: loadErr } = await supabaseAdmin
      .from("leads")
      .select("*")
      .eq("id", data.leadId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (loadErr) throw new Error(`Couldn't load lead: ${loadErr.message}`);
    if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");

    const isManager =
      access.isAdmin ||
      access.isOwnerOrBizMgr ||
      (access.canManage && (!access.branchId || !lead.branch_id || lead.branch_id === access.branchId));
    const isAssignedStaff = Boolean(
      access.isActiveStaff && access.staffId && lead.assigned_staff_id === access.staffId,
    );
    if (!isManager && !isAssignedStaff) {
      throw new Error("You can only update leads assigned to you.");
    }
    const reassigning =
      data.assigned_staff_id !== undefined && data.assigned_staff_id !== lead.assigned_staff_id;
    const changingBranch =
      data.branch_id !== undefined && data.branch_id !== lead.branch_id;
    if (!isManager && (reassigning || changingBranch)) {
      throw new Error("Only managers can reassign leads or change branch.");
    }
    if (isManager && reassigning && data.assigned_staff_id) {
      const { data: targetStaff, error: staffErr } = await supabaseAdmin
        .from("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("id", data.assigned_staff_id)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (staffErr) throw new Error(`Couldn't verify selected team member: ${staffErr.message}`);
      if (!targetStaff) {
        throw new Error("Selected team member is not active in this business.");
      }
    }
    if (isManager && changingBranch) {
      if (access.branchId && data.branch_id !== access.branchId) {
        throw new Error("You can only assign leads to your branch.");
      }
      if (data.branch_id) {
        const { data: targetBranch, error: branchErr } = await supabaseAdmin
          .from("branches")
          .select("id")
          .eq("business_id", data.businessId)
          .eq("id", data.branch_id)
          .eq("is_active", true)
          .is("deleted_at", null)
          .is("archived_at", null)
          .maybeSingle();
        if (branchErr) throw new Error(`Couldn't verify branch: ${branchErr.message}`);
        if (!targetBranch) {
          throw new Error("Selected branch is not active in this business.");
        }
      }
    }

    const nextPhone = data.phone !== undefined ? data.phone.trim() : lead.phone;
    const nextEmail = data.email !== undefined ? data.email.trim().toLowerCase() : lead.email;
    if ((data.phone !== undefined || data.email !== undefined) && !nextPhone && !nextEmail) {
      throw new Error("Enter a phone number or email.");
    }
    if (data.email !== undefined && nextEmail && !/^\S+@\S+\.\S+$/.test(nextEmail)) {
      throw new Error("Enter a valid email or leave it empty.");
    }

    const patch: Database["public"]["Tables"]["leads"]["Update"] = {};
    const nowIso = new Date().toISOString();

    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.phone !== undefined) patch.phone = nextPhone;
    if (data.email !== undefined) patch.email = nextEmail;
    if (data.interest !== undefined) patch.interest = data.interest.trim();
    if (data.notes !== undefined) patch.notes = data.notes.trim();
    if (data.value !== undefined) patch.value = data.value;
    if (data.expected_close !== undefined) patch.expected_close = data.expected_close;
    if (data.source !== undefined) patch.source = data.source.trim() || lead.source;
    if (data.consent !== undefined) patch.consent = data.consent;

    if (data.status !== undefined) {
      if (data.status === "lost" && data.lost_reason !== undefined && !data.lost_reason.trim()) {
        throw new Error("Enter a lost reason.");
      }
      patch.status = data.status;
      if (data.status !== lead.status) {
        patch.stage_changed_at = nowIso;
        patch.won_at = data.status === "won" ? (lead.won_at ?? nowIso) : null;
      }
      if (data.status === "lost" && data.lost_reason !== undefined) {
        patch.lost_reason = data.lost_reason.trim().slice(0, 200);
      } else if (data.status !== "lost" && lead.status === "lost") {
        patch.lost_reason = "";
      }
    } else if (data.lost_reason !== undefined && lead.status === "lost") {
      patch.lost_reason = data.lost_reason.trim().slice(0, 200);
    }

    if (isManager) {
      if (data.assigned_staff_id !== undefined) patch.assigned_staff_id = data.assigned_staff_id;
      if (data.branch_id !== undefined) patch.branch_id = data.branch_id;
    }

    const touchCustom =
      data.entityType !== undefined ||
      data.businessName !== undefined ||
      data.businessCategory !== undefined ||
      data.contactPerson !== undefined ||
      data.next_step !== undefined;
    if (touchCustom) {
      const existingEnt = readLeadEntityInfo(lead.custom);
      const nextEntityType =
        data.entityType !== undefined ? data.entityType : existingEnt.entityType;
      let mergedCustom: Record<string, unknown> = mergeLeadEntityCustom(lead.custom, {
        entityType: nextEntityType,
        businessName: data.businessName !== undefined ? data.businessName : existingEnt.businessName,
        businessCategory:
          data.businessCategory !== undefined ? data.businessCategory : existingEnt.businessCategory,
        contactPerson:
          data.contactPerson !== undefined ? data.contactPerson : existingEnt.contactPerson,
      });
      if (data.entityType !== undefined && nextEntityType !== existingEnt.entityType) {
        mergedCustom = mergeLeadAiPrefs(mergedCustom, { leadTypeOverride: "auto" });
      }
      if (data.next_step !== undefined) {
        const trimmedStep = data.next_step.trim();
        if (trimmedStep) mergedCustom["next_step"] = trimmedStep;
        else delete mergedCustom["next_step"];
      }
      patch.custom = mergedCustom as NonNullable<Json>;
    }

    if (Object.keys(patch).length === 0) {
      return { lead: { ...lead, value: Number(lead.value) } };
    }
    patch.updated_at = nowIso;

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("leads")
      .update(patch)
      .eq("id", lead.id)
      .eq("business_id", data.businessId)
      .select("*")
      .single();
    if (updErr) throw new Error(updErr.message);

    return { lead: { ...updated, value: Number(updated.value) } };
  });

export const assignLeadsToStaffServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadIds: z.array(z.string().uuid()).min(1).max(200),
        staffId: z.string().uuid().nullable(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BulkLeadResult> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before assigning leads.");
    if (!access.canManage) {
      throw new Error("Only the owner, admin, or staff with CRM Manage permission can assign leads.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.staffId !== null) {
      const { data: targetStaff, error: staffErr } = await supabaseAdmin
        .from("staff_members")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("id", data.staffId)
        .eq("status", "active")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (staffErr) throw new Error(`Couldn't verify selected team member: ${staffErr.message}`);
      if (!targetStaff) {
        throw new Error("Selected team member is not active in this business.");
      }
    }

    if (data.branchId !== undefined && data.branchId !== null) {
      if (access.branchId && data.branchId !== access.branchId) {
        throw new Error("You can only assign leads to your branch.");
      }
      const { data: targetBranch, error: branchErr } = await supabaseAdmin
        .from("branches")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("id", data.branchId)
        .eq("is_active", true)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (branchErr) throw new Error(`Couldn't verify branch: ${branchErr.message}`);
      if (!targetBranch) {
        throw new Error("Selected branch is not active in this business.");
      }
    }

    const uniqueIds = [...new Set(data.leadIds)];
    const rows: {
      id: string;
      branch_id: string | null;
      assigned_staff_id: string | null;
      custom: Json;
    }[] = [];
    for (const chunk of chunkIds(uniqueIds, 40)) {
      const { data: part, error } = await supabaseAdmin
        .from("leads")
        .select("id, branch_id, assigned_staff_id, custom")
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (error) throw new Error(`Couldn't load leads for assignment: ${error.message}`);
      rows.push(...(part ?? []));
    }

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const eligibleIds: string[] = [];
    const errors: { id: string; reason: string }[] = [];

    for (const id of uniqueIds) {
      const lead = rowMap.get(id);
      if (!lead) {
        errors.push({ id, reason: "Lead not found in this business." });
        continue;
      }
      if (isDeletedLead(lead)) {
        errors.push({ id, reason: "Restore deleted leads before assigning them." });
        continue;
      }
      if (!canManageLeadBranch(access, lead.branch_id)) {
        errors.push({ id, reason: "You don't have permission to assign leads in this branch." });
        continue;
      }
      eligibleIds.push(id);
    }

    const succeededIds: string[] = [];
    const nowIso = new Date().toISOString();
    const patch: Database["public"]["Tables"]["leads"]["Update"] = {
      assigned_staff_id: data.staffId,
      updated_at: nowIso,
      ...(data.branchId !== undefined ? { branch_id: data.branchId } : {}),
    };

    for (const chunk of chunkIds(eligibleIds, 40)) {
      const { data: updated, error: updErr } = await supabaseAdmin
        .from("leads")
        .update(patch)
        .eq("business_id", data.businessId)
        .in("id", chunk)
        .select("id");
      if (updErr) {
        for (const id of chunk) errors.push({ id, reason: updErr.message });
        continue;
      }
      const updatedSet = new Set((updated ?? []).map((r) => r.id));
      for (const id of chunk) {
        if (updatedSet.has(id)) succeededIds.push(id);
        else errors.push({ id, reason: "Lead could not be updated." });
      }
    }

    if (succeededIds.length > 0) {
      await writeAudit(data.businessId, access.userId, "crm.lead.assign", {
        staff_id: data.staffId,
        branch_id: data.branchId ?? null,
        lead_ids: succeededIds,
        count: succeededIds.length,
        actor_email: access.userEmail,
      });
    }

    return {
      succeeded: succeededIds.length,
      failed: errors.length,
      succeededIds,
      errors,
    };
  });

export const listCrmDashboardFollowups = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      acts: Tables<"crm_activities">[];
      customerNames: { id: string; name: string }[];
    }> => {
      const access = await resolveCallerAccess(context as AuthContext, data.businessId);
      if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
        throw new Error("You don't have CRM access in this business.");
      }
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const acts = await readAllPages<Tables<"crm_activities">>((from, to) =>
        supabaseAdmin
          .from("crm_activities")
          .select("*")
          .eq("business_id", data.businessId)
          .is("done_at", null)
          .not("due_at", "is", null)
          .order("due_at")
          .order("id")
          .range(from, to),
      );

      const leadIds = [...new Set(acts.map((a) => a.lead_id).filter((x): x is string => Boolean(x)))];
      const custIds = [
        ...new Set(acts.map((a) => a.customer_id).filter((x): x is string => Boolean(x))),
      ];

      const leadMap = new Map<
        string,
        { id: string; branch_id: string | null; assigned_staff_id: string | null; custom: Json }
      >();
      for (const chunk of chunkIds(leadIds, 40)) {
        const { data: rows, error } = await supabaseAdmin
          .from("leads")
          .select("id, branch_id, assigned_staff_id, custom")
          .eq("business_id", data.businessId)
          .in("id", chunk);
        if (error) throw new Error(`Couldn't load follow-up leads: ${error.message}`);
        for (const r of rows ?? []) leadMap.set(r.id, r);
      }

      const custMap = new Map<
        string,
        { id: string; name: string; branch_id: string | null; assigned_staff_id: string | null }
      >();
      for (const chunk of chunkIds(custIds, 40)) {
        const { data: rows, error } = await supabaseAdmin
          .from("customers")
          .select("id, name, branch_id, assigned_staff_id")
          .eq("business_id", data.businessId)
          .in("id", chunk);
        if (error) throw new Error(`Couldn't load follow-up customers: ${error.message}`);
        for (const r of rows ?? []) custMap.set(r.id, r);
      }

      const visibleActs = acts.filter((a) => {
        const assignedToCaller = Boolean(
          access.isActiveStaff && access.staffId && a.assigned_staff_id === access.staffId,
        );
        if (a.lead_id) {
          const lead = leadMap.get(a.lead_id);
          if (!lead || isDeletedLead(lead)) return false;
          if (access.isAdmin || access.isOwnerOrBizMgr) return true;
          return assignedToCaller || canAccessLeadRecord(access, lead);
        }
        if (a.customer_id) {
          const cust = custMap.get(a.customer_id);
          if (!cust) return false;
          if (access.isAdmin || access.isOwnerOrBizMgr) return true;
          if (assignedToCaller) return true;
          if (access.isActiveStaff && access.staffId && cust.assigned_staff_id === access.staffId) {
            return true;
          }
          if (!access.canViewAll) return false;
          return !access.branchId || !cust.branch_id || cust.branch_id === access.branchId;
        }
        if (access.isAdmin || access.isOwnerOrBizMgr) return true;
        if (assignedToCaller) return true;
        return access.canViewAll && !access.branchId;
      });

      const visibleCustIds = new Set(
        visibleActs.map((a) => a.customer_id).filter((x): x is string => Boolean(x)),
      );
      const customerNames = [...custMap.values()]
        .filter((c) => visibleCustIds.has(c.id))
        .map((c) => ({ id: c.id, name: c.name }));

      return { acts: visibleActs, customerNames };
    },
  );

export const completeCrmFollowupServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        activityId: z.string().uuid(),
        outcome: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before updating follow-ups.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have permission to complete follow-ups.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing, error: actErr } = await supabaseAdmin
      .from("crm_activities")
      .select("id, lead_id, customer_id, assigned_staff_id")
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (actErr) throw new Error(`Couldn't load follow-up: ${actErr.message}`);
    if (!existing) {
      throw new Error("This follow-up was already removed or you no longer have access.");
    }

    let allowed = access.isAdmin || access.isOwnerOrBizMgr;
    if (!allowed && access.isActiveStaff && access.staffId && existing.assigned_staff_id === access.staffId) {
      allowed = true;
    }
    if (!allowed && existing.lead_id) {
      const { data: lead, error: leadErr } = await supabaseAdmin
        .from("leads")
        .select("id, branch_id, assigned_staff_id, custom")
        .eq("id", existing.lead_id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (leadErr) throw new Error(`Couldn't verify lead access: ${leadErr.message}`);
      if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");
      allowed = canEditLeadRecord(access, lead);
    } else if (!allowed && existing.customer_id && access.canManage) {
      const { data: cust, error: custErr } = await supabaseAdmin
        .from("customers")
        .select("id, branch_id, assigned_staff_id")
        .eq("id", existing.customer_id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (custErr) throw new Error(`Couldn't verify customer access: ${custErr.message}`);
      if (!cust) throw new Error("Customer not found.");
      allowed =
        (Boolean(access.isActiveStaff && access.staffId && cust.assigned_staff_id === access.staffId)) ||
        !access.branchId ||
        !cust.branch_id ||
        cust.branch_id === access.branchId;
    } else if (!allowed && access.canManage) {
      allowed = !access.branchId;
    }

    if (!allowed) {
      throw new Error("You don't have permission to complete this follow-up.");
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("crm_activities")
      .update({
        done_at: new Date().toISOString(),
        outcome: (data.outcome ?? "").trim().slice(0, 300),
      })
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(updErr.message);
    if (!updated) throw new Error("This follow-up was already removed or you no longer have access.");
    return { id: updated.id };
  });

export async function isActiveStaffAssignedToLead(
  ctx: AuthContext,
  businessId: string,
  leadId: string,
): Promise<boolean> {
  const access = await resolveCallerAccess(ctx, businessId);
  if (!access.isActiveStaff || !access.staffId) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: lead, error } = await supabaseAdmin
    .from("leads")
    .select("id, business_id, assigned_staff_id, custom")
    .eq("id", leadId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (error || !lead || isDeletedLead(lead)) return false;
  return lead.business_id === businessId && lead.assigned_staff_id === access.staffId;
}

const ACTIVITY_KIND_ZOD = z.enum([
  "call",
  "whatsapp",
  "email",
  "sms",
  "meeting",
  "site_visit",
  "callback",
  "note",
]);

export const listLeadActivitiesForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Tables<"crm_activities">[]> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (!access.canViewAll && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have CRM access in this business.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from("leads")
      .select("id, business_id, branch_id, assigned_staff_id, custom")
      .eq("id", data.leadId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (leadErr) throw new Error(`Couldn't load lead: ${leadErr.message}`);
    if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");
    if (!canAccessLeadRecord(access, lead)) {
      throw new Error("You don't have access to this lead's history.");
    }
    return readAllPages<Tables<"crm_activities">>((from, to) =>
      supabaseAdmin
        .from("crm_activities")
        .select("*")
        .eq("business_id", data.businessId)
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    );
  });

export const createLeadActivityForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid(),
        kind: ACTIVITY_KIND_ZOD,
        summary: z.string().max(2000).default(""),
        outcome: z.string().max(300).optional(),
        due_at: z.string().max(64).nullable().optional(),
        assigned_staff_id: z.string().uuid().nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Tables<"crm_activities">> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before adding activities.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have permission to add activities for this lead.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from("leads")
      .select("id, business_id, branch_id, assigned_staff_id, custom")
      .eq("id", data.leadId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (leadErr) throw new Error(`Couldn't load lead: ${leadErr.message}`);
    if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");
    if (!canEditLeadRecord(access, lead)) {
      throw new Error("You can only add activities to leads assigned to you.");
    }

    const summary = data.summary.trim();
    const rawDue = data.due_at?.trim() || "";
    if (!summary && !rawDue) {
      throw new Error("Write what happened or pick a follow-up time.");
    }
    let dueIso: string | null = null;
    if (rawDue) {
      const parsed = Date.parse(rawDue);
      if (Number.isNaN(parsed)) throw new Error("Enter a valid follow-up date and time.");
      dueIso = new Date(parsed).toISOString();
    }

    const isManager =
      access.isAdmin ||
      access.isOwnerOrBizMgr ||
      (access.canManage && (!access.branchId || !lead.branch_id || lead.branch_id === access.branchId));

    let assigneeId: string | null = null;
    if (data.assigned_staff_id !== undefined && data.assigned_staff_id !== null) {
      if (!isManager && data.assigned_staff_id !== access.staffId) {
        throw new Error("You can only assign follow-ups to yourself.");
      }
      assigneeId = data.assigned_staff_id;
    } else if (!isManager && access.staffId) {
      assigneeId = access.staffId;
    }

    const nowIso = new Date().toISOString();
    const insertRow: Database["public"]["Tables"]["crm_activities"]["Insert"] = {
      business_id: data.businessId,
      lead_id: data.leadId,
      kind: data.kind,
      summary,
      outcome: dueIso ? "" : (data.outcome ?? "").trim().slice(0, 300),
      due_at: dueIso,
      done_at: dueIso ? null : nowIso,
      assigned_staff_id: assigneeId,
      created_by: access.userId,
    };
    const { data: created, error } = await supabaseAdmin
      .from("crm_activities")
      .insert(insertRow)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return created;
  });

export const completeLeadActivityForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid(),
        activityId: z.string().uuid(),
        outcome: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<Tables<"crm_activities">> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before updating activities.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have permission to complete activities for this lead.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from("leads")
      .select("id, business_id, branch_id, assigned_staff_id, custom")
      .eq("id", data.leadId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (leadErr) throw new Error(`Couldn't load lead: ${leadErr.message}`);
    if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");
    if (!canEditLeadRecord(access, lead)) {
      throw new Error("You can only complete activities on leads assigned to you.");
    }

    const { data: existing, error: actErr } = await supabaseAdmin
      .from("crm_activities")
      .select("id")
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .eq("lead_id", data.leadId)
      .maybeSingle();
    if (actErr) throw new Error(`Couldn't load activity: ${actErr.message}`);
    if (!existing) throw new Error("Activity not found for this lead.");

    const trimmedOutcome = data.outcome?.trim().slice(0, 300);
    const patch: Database["public"]["Tables"]["crm_activities"]["Update"] = {
      done_at: new Date().toISOString(),
      ...(trimmedOutcome ? { outcome: trimmedOutcome } : {}),
    };
    const { data: updated, error } = await supabaseAdmin
      .from("crm_activities")
      .update(patch)
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .eq("lead_id", data.leadId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return updated;
  });

export const deleteLeadActivityForStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        leadId: z.string().uuid(),
        activityId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const access = await resolveCallerAccess(context as AuthContext, data.businessId);
    if (access.isViewAs) throw new Error("Exit View-As before deleting activities.");
    if (!access.canManage && !access.canOwn && !access.isActiveStaff) {
      throw new Error("You don't have permission to delete activities for this lead.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from("leads")
      .select("id, business_id, branch_id, assigned_staff_id, custom")
      .eq("id", data.leadId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (leadErr) throw new Error(`Couldn't load lead: ${leadErr.message}`);
    if (!lead || isDeletedLead(lead)) throw new Error("Lead not found.");
    if (!canEditLeadRecord(access, lead)) {
      throw new Error("You can only delete activities on leads assigned to you.");
    }

    const { data: existing, error: actErr } = await supabaseAdmin
      .from("crm_activities")
      .select("id, kind, created_by, assigned_staff_id")
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .eq("lead_id", data.leadId)
      .maybeSingle();
    if (actErr) throw new Error(`Couldn't load activity: ${actErr.message}`);
    if (!existing) throw new Error("Activity not found for this lead.");
    if (existing.kind === "system") {
      throw new Error("System history entries cannot be deleted.");
    }

    const isManager =
      access.isAdmin ||
      access.isOwnerOrBizMgr ||
      (access.canManage && (!access.branchId || !lead.branch_id || lead.branch_id === access.branchId));
    const isCreator = Boolean(existing.created_by && existing.created_by === access.userId);
    const isAssignee = Boolean(access.staffId && existing.assigned_staff_id === access.staffId);
    if (!isManager && !isCreator && !isAssignee) {
      throw new Error("You can only delete activities you created or are assigned to.");
    }

    const { error } = await supabaseAdmin
      .from("crm_activities")
      .delete()
      .eq("id", data.activityId)
      .eq("business_id", data.businessId)
      .eq("lead_id", data.leadId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export { readFeatureJsonRow };
