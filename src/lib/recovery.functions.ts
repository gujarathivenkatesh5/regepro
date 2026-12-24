import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { RETENTION_DAYS } from "@/lib/deletion-rules";
import { checkParentBeforeRestore, DEFAULT_RETENTION_POLICIES, type RetentionPolicyRow } from "@/lib/commercial-rules";

/** Supabase returns write failures as values; turn them into thrown errors so the UI never shows a fake success. */
function must<T extends { error: { message: string } | null }>(res: T): T {
  if (res.error) throw new Error(res.error.message);
  return res;
}

export type RecoveryEntityType =
  | "business"
  | "agency"
  | "enterprise"
  | "branch"
  | "employee"
  | "landing_page"
  | "review_qr"
  | "smart_code"
  | "feedback";
export type RecoveryItem = {
  id: string;
  publicId: string;
  name: string;
  entityType: RecoveryEntityType;
  state: "archived" | "soft_deleted";
  deletedAt: string;
  recoveryUntil: string | null;
  reason: string;
  previousStatus: string | null;
  referenceId: string | null;
  parentLabel?: string;
};
export type DeletionAuditRow = {
  id: string;
  reference_id: string;
  entity_type: string;
  entity_id: string;
  entity_public_id: string | null;
  entity_name: string;
  action: string;
  reason: string;
  previous_status: string | null;
  actor_email: string | null;
  created_at: string;
};

async function assertAdmin(supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null; error: { message: string } | null }> }, userId: string) {
  const { data: isAdmin, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error || !isAdmin) throw new Error("Only the main administrator can use the Archive & Recycle Center.");
}

function makeRef() {
  return `DEL-${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
}

export const listRecoveryCenter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [bizRes, orgRes, branchRes, staffRes, lpRes, qrRes, scRes, fbRes, auditRes] = await Promise.all([
      supabaseAdmin
        .from("businesses")
        .select("id, bid, name, account_status, archived_at, deleted_at, delete_reason, status_before_delete, recovery_until, deletion_reference_id")
        .or("deleted_at.not.is.null,account_status.eq.archived")
        .order("deleted_at", { ascending: false, nullsFirst: false }),
      supabaseAdmin
        .from("business_groups")
        .select("id, public_id, name, kind, status, archived_at, deleted_at, deletion_reason, status_before_delete, recovery_until, deletion_reference_id")
        .or("deleted_at.not.is.null,status.eq.archived")
        .order("deleted_at", { ascending: false, nullsFirst: false }),
      supabaseAdmin
        .from("branches")
        .select("id, business_id, name, archived_at, deleted_at, deletion_reason, recovery_until, deletion_reference_id")
        .or("deleted_at.not.is.null,archived_at.not.is.null")
        .order("deleted_at", { ascending: false, nullsFirst: false }),
      supabaseAdmin
        .from("staff_members")
        .select("id, business_id, full_name, status, archived_at, deleted_at, deletion_reason, recovery_until, deletion_reference_id")
        .or("deleted_at.not.is.null,archived_at.not.is.null")
        .order("deleted_at", { ascending: false, nullsFirst: false }),
      supabaseAdmin
        .from("landing_pages")
        .select("id, business_id, title, slug, status, archived_at, deleted_at, deletion_reason, recovery_until, updated_at")
        .or("deleted_at.not.is.null,archived_at.not.is.null,status.eq.archived")
        .order("updated_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("review_qr_codes")
        .select("id, business_id, label, code, kind, archived_at, deleted_at, deletion_reason, recovery_until, created_at")
        .or("deleted_at.not.is.null,archived_at.not.is.null")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("smart_codes")
        .select("id, business_id, code, label, kind, removed_mode, removed_at, retired_at, remove_reason, status_before_remove")
        .or("removed_at.not.is.null,retired_at.not.is.null")
        .order("updated_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("feedback")
        .select("id, business_id, kind, rating, comments, archived_at, deleted_at, deletion_reason, recovery_until, created_at")
        .or("deleted_at.not.is.null,archived_at.not.is.null")
        .order("created_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("deletion_audit_logs")
        .select("id, reference_id, entity_type, entity_id, entity_public_id, entity_name, action, reason, previous_status, actor_email, created_at")
        .order("created_at", { ascending: false })
        .limit(150),
    ]);

    const items: RecoveryItem[] = [];

    for (const b of bizRes.data ?? []) {
      const isDeleted = !!b.deleted_at;
      items.push({
        id: b.id,
        publicId: b.bid || b.id,
        name: b.name,
        entityType: "business",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: b.deleted_at ?? b.archived_at ?? new Date().toISOString(),
        recoveryUntil: b.recovery_until ?? null,
        reason: b.delete_reason ?? "",
        previousStatus: b.status_before_delete ?? b.account_status,
        referenceId: b.deletion_reference_id ?? null,
      });
    }

    for (const o of orgRes.data ?? []) {
      const isDeleted = !!o.deleted_at;
      items.push({
        id: o.id,
        publicId: o.public_id,
        name: o.name,
        entityType: o.kind === "enterprise" ? "enterprise" : "agency",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: o.deleted_at ?? o.archived_at ?? new Date().toISOString(),
        recoveryUntil: o.recovery_until ?? null,
        reason: o.deletion_reason ?? "",
        previousStatus: o.status_before_delete ?? o.status,
        referenceId: o.deletion_reference_id ?? null,
      });
    }

    for (const br of branchRes.data ?? []) {
      const isDeleted = !!br.deleted_at;
      items.push({
        id: br.id,
        publicId: br.id.slice(0, 8),
        name: br.name,
        entityType: "branch",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: br.deleted_at ?? br.archived_at ?? new Date().toISOString(),
        recoveryUntil: br.recovery_until ?? null,
        reason: br.deletion_reason ?? "",
        previousStatus: "active",
        referenceId: br.deletion_reference_id ?? null,
        parentLabel: `Business #${br.business_id}`,
      });
    }

    for (const st of staffRes.data ?? []) {
      const isDeleted = !!st.deleted_at;
      items.push({
        id: st.id,
        publicId: st.id.slice(0, 8),
        name: st.full_name,
        entityType: "employee",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: st.deleted_at ?? st.archived_at ?? new Date().toISOString(),
        recoveryUntil: st.recovery_until ?? null,
        reason: st.deletion_reason ?? "",
        previousStatus: st.status ?? "active",
        referenceId: st.deletion_reference_id ?? null,
        parentLabel: `Business #${st.business_id}`,
      });
    }

    for (const lp of lpRes.data ?? []) {
      const isDeleted = !!lp.deleted_at;
      items.push({
        id: lp.id,
        publicId: lp.slug,
        name: lp.title,
        entityType: "landing_page",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: lp.deleted_at ?? lp.archived_at ?? lp.updated_at,
        recoveryUntil: lp.recovery_until ?? null,
        reason: lp.deletion_reason ?? "",
        previousStatus: lp.status,
        referenceId: null,
        parentLabel: `Business #${lp.business_id}`,
      });
    }

    for (const qr of qrRes.data ?? []) {
      const isDeleted = !!qr.deleted_at;
      items.push({
        id: qr.id,
        publicId: qr.code,
        name: qr.label,
        entityType: "review_qr",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: qr.deleted_at ?? qr.archived_at ?? qr.created_at,
        recoveryUntil: qr.recovery_until ?? null,
        reason: qr.deletion_reason ?? "",
        previousStatus: qr.kind,
        referenceId: null,
        parentLabel: `Business #${qr.business_id}`,
      });
    }

    for (const sc of scRes.data ?? []) {
      const isDeleted = sc.removed_mode === "deleted" || !!sc.retired_at;
      items.push({
        id: sc.id,
        publicId: sc.code,
        name: sc.label || `${sc.kind.toUpperCase()} ${sc.code}`,
        entityType: "smart_code",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: sc.removed_at ?? sc.retired_at ?? new Date().toISOString(),
        recoveryUntil: null,
        reason: sc.remove_reason ?? "",
        previousStatus: sc.status_before_remove ?? sc.kind,
        referenceId: null,
        parentLabel: sc.business_id ? `Business #${sc.business_id}` : "Unassigned",
      });
    }

    for (const fb of fbRes.data ?? []) {
      const isDeleted = !!fb.deleted_at;
      items.push({
        id: fb.id,
        publicId: fb.id.slice(0, 8),
        name: `${fb.rating ? `${fb.rating}★ ` : ""}${fb.comments?.slice(0, 60) || fb.kind}`,
        entityType: "feedback",
        state: isDeleted ? "soft_deleted" : "archived",
        deletedAt: fb.deleted_at ?? fb.archived_at ?? fb.created_at,
        recoveryUntil: fb.recovery_until ?? null,
        reason: fb.deletion_reason ?? "",
        previousStatus: fb.kind,
        referenceId: null,
        parentLabel: `Business #${fb.business_id}`,
      });
    }

    const auditLogs = (auditRes.data ?? []) as DeletionAuditRow[];
    return { items, auditLogs };
  });

export const getOrganizationImpact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { orgId: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [clients, members, depts] = await Promise.all([
      supabaseAdmin.from("business_group_members").select("business_id, status", { count: "exact" }).eq("group_id", data.orgId),
      supabaseAdmin.from("organization_members").select("id", { count: "exact" }).eq("group_id", data.orgId),
      supabaseAdmin.from("organization_departments").select("id", { count: "exact" }).eq("group_id", data.orgId).is("deleted_at", null),
    ]);
    if (clients.error) throw new Error(clients.error.message);
    if (members.error) throw new Error(members.error.message);
    if (depts.error) throw new Error(depts.error.message);
    return {
      linkedBusinesses: clients.count ?? 0,
      members: members.count ?? 0,
      departments: depts.count ?? 0,
    };
  });

export const archiveOrDeleteEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    entityType: RecoveryEntityType;
    entityId: string;
    action: "archive" | "soft_delete";
    reason: string;
    childAction?: "unlink" | "archive_children";
  }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const reason = data.reason.trim();
    if (!reason) throw new Error("A reason is required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const recoveryUntil = new Date(Date.now() + RETENTION_DAYS * 86_400_000).toISOString();
    const refId = makeRef();
    const actorEmail = (context.claims as { email?: string } | null)?.email ?? null;

    if (data.entityType === "business") {
      const { data: biz } = await supabaseAdmin.from("businesses").select("id, bid, name, account_status").eq("id", data.entityId).maybeSingle();
      if (!biz) throw new Error("Business not found.");
      if (data.action === "soft_delete") {
        const { error } = await context.supabase.rpc("soft_delete_business", { _business_id: data.entityId, _reason: reason });
        if (error) throw new Error(error.message);
        must(await supabaseAdmin.from("businesses").update({ deleted_by: context.userId, deletion_type: "soft_delete", recovery_until: recoveryUntil, deletion_reference_id: refId }).eq("id", data.entityId));
      } else {
        must(await supabaseAdmin.from("businesses").update({ account_status: "archived", archived_at: now, deleted_by: context.userId, delete_reason: reason, deletion_type: "archive", deletion_reference_id: refId }).eq("id", data.entityId));
      }
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "business", entity_id: biz.id, entity_public_id: biz.bid, entity_name: biz.name,
        action: data.action, reason, previous_status: biz.account_status, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "agency" || data.entityType === "enterprise") {
      const { data: org } = await supabaseAdmin.from("business_groups").select("id, public_id, name, kind, status").eq("id", data.entityId).maybeSingle();
      if (!org) throw new Error("Organization not found.");
      if (data.action === "soft_delete") {
        if (data.childAction === "archive_children") {
          const { data: links } = await supabaseAdmin.from("business_group_members").select("business_id").eq("group_id", org.id);
          const bizIds = (links ?? []).map((l) => l.business_id);
          if (bizIds.length) {
            must(await supabaseAdmin.from("businesses").update({ account_status: "archived", archived_at: now, delete_reason: `Parent organization deleted: ${reason}` }).in("id", bizIds));
          }
        }
        must(await supabaseAdmin.from("business_groups").update({
          status: "archived", deleted_at: now, deleted_by: context.userId, deletion_reason: reason,
          deletion_type: "soft_delete", recovery_until: recoveryUntil, status_before_delete: org.status, deletion_reference_id: refId,
        }).eq("id", org.id));
      } else {
        must(await supabaseAdmin.from("business_groups").update({
          status: "archived", archived_at: now, deleted_by: context.userId, deletion_reason: reason,
          deletion_type: "archive", status_before_delete: org.status, deletion_reference_id: refId,
        }).eq("id", org.id));
      }
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: org.kind === "enterprise" ? "enterprise" : "agency", entity_id: org.id, entity_public_id: org.public_id, entity_name: org.name,
        action: data.action, reason, previous_status: org.status, actor_id: context.userId, actor_email: actorEmail,
        impact_summary: { childAction: data.childAction ?? "unlink" },
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "branch") {
      const { data: br } = await supabaseAdmin.from("branches").select("id, name, is_active").eq("id", data.entityId).maybeSingle();
      if (!br) throw new Error("Branch not found.");
      must(await supabaseAdmin.from("branches").update({
        is_active: false,
        ...(data.action === "soft_delete" ? { deleted_at: now, recovery_until: recoveryUntil } : { archived_at: now }),
        deleted_by: context.userId, deletion_reason: reason, deletion_reference_id: refId,
      }).eq("id", br.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "branch", entity_id: br.id, entity_name: br.name,
        action: data.action, reason, previous_status: br.is_active ? "active" : "inactive", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    const { data: st } = await supabaseAdmin.from("staff_members").select("id, full_name, status").eq("id", data.entityId).maybeSingle();
    if (!st) throw new Error("Employee not found.");
    must(await supabaseAdmin.from("staff_members").update({
      status: "inactive",
      ...(data.action === "soft_delete" ? { deleted_at: now, recovery_until: recoveryUntil } : { archived_at: now }),
      deleted_by: context.userId, deletion_reason: reason, deletion_reference_id: refId,
    }).eq("id", st.id));
    must(await supabaseAdmin.from("deletion_audit_logs").insert({
      reference_id: refId, entity_type: "employee", entity_id: st.id, entity_name: st.full_name,
      action: data.action, reason, previous_status: st.status, actor_id: context.userId, actor_email: actorEmail,
    }));
    return { ok: true, referenceId: refId };
  });

export const restoreRecoveryEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { entityType: RecoveryEntityType; entityId: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const actorEmail = (context.claims as { email?: string } | null)?.email ?? null;
    const refId = makeRef();

    if (data.entityType === "business") {
      const { data: biz } = await supabaseAdmin.from("businesses").select("id, bid, name, deleted_at, account_status").eq("id", data.entityId).maybeSingle();
      if (!biz) throw new Error("Business not found.");
      if (biz.deleted_at) {
        const { error } = await context.supabase.rpc("restore_business", { _business_id: biz.id });
        if (error) throw new Error(error.message);
      }
      // restore_business already put back the status from before deletion (e.g. suspended); only archived-only rows go back to active.
      must(await supabaseAdmin.from("businesses").update({ ...(biz.deleted_at ? {} : { account_status: "active" }), archived_at: null, deleted_by: null, deletion_type: null, recovery_until: null, deletion_reference_id: null }).eq("id", biz.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "business", entity_id: biz.id, entity_public_id: biz.bid, entity_name: biz.name,
        action: "restore", reason: "Restored from Recovery Center", previous_status: biz.account_status, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "agency" || data.entityType === "enterprise") {
      const { data: org } = await supabaseAdmin.from("business_groups").select("id, public_id, name, kind, status_before_delete").eq("id", data.entityId).maybeSingle();
      if (!org) throw new Error("Organization not found.");
      must(await supabaseAdmin.from("business_groups").update({
        status: org.status_before_delete === "suspended" ? "suspended" : "active",
        archived_at: null, deleted_at: null, deleted_by: null, deletion_reason: null, deletion_type: null, recovery_until: null, deletion_reference_id: null,
      }).eq("id", org.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: org.kind === "enterprise" ? "enterprise" : "agency", entity_id: org.id, entity_public_id: org.public_id, entity_name: org.name,
        action: "restore", reason: "Restored from Recovery Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "branch") {
      const { data: br } = await supabaseAdmin.from("branches").select("id, name, business_id").eq("id", data.entityId).maybeSingle();
      if (!br) throw new Error("Branch not found.");
      const { data: parent } = await supabaseAdmin.from("businesses").select("deleted_at, account_status").eq("id", br.business_id).maybeSingle();
      const guard = checkParentBeforeRestore("branch", parent);
      if (!guard.allowed) throw new Error(guard.reason ?? "Parent business must be restored first.");
      must(await supabaseAdmin.from("branches").update({ is_active: true, archived_at: null, deleted_at: null, deleted_by: null, deletion_reason: null, recovery_until: null, deletion_reference_id: null }).eq("id", br.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "branch", entity_id: br.id, entity_name: br.name,
        action: "restore", reason: "Restored from Recovery Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "landing_page") {
      const { data: lp } = await supabaseAdmin.from("landing_pages").select("id, title, slug, business_id").eq("id", data.entityId).maybeSingle();
      if (!lp) throw new Error("Landing page not found.");
      const { data: parent } = await supabaseAdmin.from("businesses").select("deleted_at, account_status").eq("id", lp.business_id).maybeSingle();
      const guard = checkParentBeforeRestore("landing_page", parent);
      if (!guard.allowed) throw new Error(guard.reason ?? "Parent business must be restored first.");
      must(await supabaseAdmin.from("landing_pages").update({ status: "draft", archived_at: null, deleted_at: null, deleted_by: null, deletion_reason: null, recovery_until: null }).eq("id", lp.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "landing_page", entity_id: lp.id, entity_public_id: lp.slug, entity_name: lp.title,
        action: "restore", reason: "Restored from Archive & Recycle Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "review_qr") {
      const { data: qr } = await supabaseAdmin.from("review_qr_codes").select("id, label, code, business_id").eq("id", data.entityId).maybeSingle();
      if (!qr) throw new Error("QR code not found.");
      const { data: parent } = await supabaseAdmin.from("businesses").select("deleted_at, account_status").eq("id", qr.business_id).maybeSingle();
      const guard = checkParentBeforeRestore("review_qr", parent);
      if (!guard.allowed) throw new Error(guard.reason ?? "Parent business must be restored first.");
      must(await context.supabase.rpc("review_qr_lifecycle", { _ids: [qr.id], _action: "restore", _reason: "Restored from Recovery Center" }));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "review_qr", entity_id: qr.id, entity_public_id: qr.code, entity_name: qr.label,
        action: "restore", reason: "Restored from Archive & Recycle Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "smart_code") {
      const { data: sc } = await supabaseAdmin.from("smart_codes").select("id, code, label, status_before_remove").eq("id", data.entityId).maybeSingle();
      if (!sc) throw new Error("Smart code not found.");
      const restored = await context.supabase.rpc("smart_codes_bulk", { _ids: [sc.id], _action: "restore", _reason: "Restored from Recovery Center" });
      must(restored);
      if ((restored.data as { done?: number } | null)?.done !== 1) throw new Error("This code could not be restored. Check its current assignment and status.");
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "smart_code", entity_id: sc.id, entity_public_id: sc.code, entity_name: sc.label || sc.code,
        action: "restore", reason: "Restored from Archive & Recycle Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    if (data.entityType === "feedback") {
      const { data: fb } = await supabaseAdmin.from("feedback").select("id, kind, business_id").eq("id", data.entityId).maybeSingle();
      if (!fb) throw new Error("Feedback record not found.");
      const { data: parent } = await supabaseAdmin.from("businesses").select("deleted_at, account_status").eq("id", fb.business_id).maybeSingle();
      const guard = checkParentBeforeRestore("feedback", parent);
      if (!guard.allowed) throw new Error(guard.reason ?? "Parent business must be restored first.");
      must(await supabaseAdmin.from("feedback").update({ archived_at: null, deleted_at: null, deleted_by: null, deletion_reason: null, recovery_until: null }).eq("id", fb.id));
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "feedback", entity_id: fb.id, entity_name: fb.kind,
        action: "restore", reason: "Restored from Archive & Recycle Center", actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true };
    }

    const { data: st } = await supabaseAdmin.from("staff_members").select("id, full_name, business_id").eq("id", data.entityId).maybeSingle();
    if (!st) throw new Error("Employee not found.");
    const { data: parent } = await supabaseAdmin.from("businesses").select("deleted_at, account_status").eq("id", st.business_id).maybeSingle();
    const guard = checkParentBeforeRestore("employee", parent);
    if (!guard.allowed) throw new Error(guard.reason ?? "Parent business must be restored first.");
    must(await supabaseAdmin.from("staff_members").update({ status: "active", archived_at: null, deleted_at: null, deleted_by: null, deletion_reason: null, recovery_until: null, deletion_reference_id: null }).eq("id", st.id));
    must(await supabaseAdmin.from("deletion_audit_logs").insert({
      reference_id: refId, entity_type: "employee", entity_id: st.id, entity_name: st.full_name,
      action: "restore", reason: "Restored from Recovery Center", actor_id: context.userId, actor_email: actorEmail,
    }));
    return { ok: true };
  });

export const forceDeleteEntity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { entityType: RecoveryEntityType; entityId: string; confirmText: string; reason: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const reason = data.reason.trim();
    if (!reason) throw new Error("A reason is required for permanent deletion.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const actorEmail = (context.claims as { email?: string } | null)?.email ?? null;
    const refId = makeRef();

    if (data.entityType === "agency" || data.entityType === "enterprise") {
      const { data: res, error } = await context.supabase.rpc("force_purge_organization", {
        _group_id: data.entityId,
        _typed_confirm: data.confirmText.trim(),
        _reason: reason,
      });
      if (error) throw new Error(error.message);
      const referenceId = (res as { reference?: string } | null)?.reference ?? refId;
      return { ok: true, referenceId };
    }

    if (data.entityType === "branch") {
      const { data: br } = await supabaseAdmin.from("branches").select("id, name").eq("id", data.entityId).maybeSingle();
      if (!br) throw new Error("Branch not found.");
      if (data.confirmText.trim() !== br.name) throw new Error(`Type ${br.name} to confirm.`);
      const { error } = await supabaseAdmin.from("branches").delete().eq("id", br.id);
      if (error) throw new Error(error.message);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "branch", entity_id: br.id, entity_name: br.name,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "employee") {
      const { data: st } = await supabaseAdmin.from("staff_members").select("id, full_name").eq("id", data.entityId).maybeSingle();
      if (!st) throw new Error("Employee not found.");
      if (data.confirmText.trim() !== st.full_name) throw new Error(`Type ${st.full_name} to confirm.`);
      const { error } = await supabaseAdmin.from("staff_members").delete().eq("id", st.id);
      if (error) throw new Error(error.message);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "employee", entity_id: st.id, entity_name: st.full_name,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "landing_page") {
      const { data: lp } = await supabaseAdmin.from("landing_pages").select("id, title, slug").eq("id", data.entityId).maybeSingle();
      if (!lp) throw new Error("Landing page not found.");
      if (data.confirmText.trim() !== lp.title && data.confirmText.trim() !== lp.slug) throw new Error(`Type ${lp.title} to confirm.`);
      const { error } = await supabaseAdmin.from("landing_pages").delete().eq("id", lp.id);
      if (error) throw new Error(error.message);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "landing_page", entity_id: lp.id, entity_public_id: lp.slug, entity_name: lp.title,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "review_qr") {
      const { data: qr } = await supabaseAdmin.from("review_qr_codes").select("id, label, code").eq("id", data.entityId).maybeSingle();
      if (!qr) throw new Error("QR code not found.");
      if (data.confirmText.trim() !== qr.label && data.confirmText.trim() !== qr.code) throw new Error(`Type ${qr.label} to confirm.`);
      await masterDeleteQr(context.supabase as never, "review", qr.id, reason);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "review_qr", entity_id: qr.id, entity_public_id: qr.code, entity_name: qr.label,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "feedback") {
      const { data: fb } = await supabaseAdmin.from("feedback").select("id, kind").eq("id", data.entityId).maybeSingle();
      if (!fb) throw new Error("Feedback not found.");
      if (data.confirmText.trim() !== fb.id.slice(0, 8)) throw new Error(`Type ${fb.id.slice(0, 8)} to confirm.`);
      const { error } = await supabaseAdmin.from("feedback").delete().eq("id", fb.id);
      if (error) throw new Error(error.message);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "feedback", entity_id: fb.id, entity_name: fb.kind,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    if (data.entityType === "smart_code") {
      const { data: sc } = await supabaseAdmin.from("smart_codes").select("id, code, label").eq("id", data.entityId).maybeSingle();
      if (!sc) throw new Error("QR code not found.");
      if (data.confirmText.trim() !== sc.code && data.confirmText.trim() !== (sc.label ?? "")) throw new Error(`Type ${sc.code} to confirm.`);
      await masterDeleteQr(context.supabase as never, "smart", sc.id, reason);
      must(await supabaseAdmin.from("deletion_audit_logs").insert({
        reference_id: refId, entity_type: "smart_code", entity_id: sc.id, entity_public_id: sc.code, entity_name: sc.label || sc.code,
        action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
      }));
      return { ok: true, referenceId: refId };
    }

    throw new Error("Use the business purge flow for permanent business deletion.");
  });

/** Permanent QR delete through the Master Admin database action (keeps history, reserves the ID). Throws on a failed record. */
async function masterDeleteQr(db: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }, source: "review" | "smart", id: string, reason: string) {
  const { data, error } = await db.rpc("master_qr_action", { _source: source, _ids: [id], _action: "delete", _reason: reason });
  if (error) throw new Error(error.message);
  const first = ((data as { results?: { outcome?: string; reason?: string }[] } | null)?.results ?? [])[0];
  if (!first || first.outcome !== "processed") throw new Error(first?.reason || "The QR code could not be deleted.");
}

/** Bulk permanent delete for selected Recovery Center items. Main admin only; requires typing DELETE and a reason. */
export const bulkForceDeleteEntities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { items: { entityType: RecoveryEntityType; entityId: string; name: string; publicId: string }[]; confirmText: string; reason: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.confirmText.trim().toUpperCase() !== "DELETE") throw new Error("Type DELETE to confirm bulk permanent deletion.");
    const reason = data.reason.trim();
    if (reason.length < 3) throw new Error("Give a reason (at least 3 characters) for permanent deletion.");
    if (!data.items.length) throw new Error("Select at least one record.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const actorEmail = (context.claims as { email?: string } | null)?.email ?? null;
    let succeeded = 0;
    const failed: { id: string; name: string; error: string }[] = [];

    for (const item of data.items) {
      const refId = makeRef();
      try {
        if (item.entityType === "business") {
          const { error } = await context.supabase.rpc("force_purge_business", {
            _business_id: item.entityId,
            _typed_id: item.entityId,
            _reason: reason,
          });
          if (error) throw new Error(error.message.replace(/^loyalty_protected: /, ""));
        } else if (item.entityType === "agency" || item.entityType === "enterprise") {
          const { error } = await context.supabase.rpc("force_purge_organization", {
            _group_id: item.entityId,
            _typed_confirm: item.publicId,
            _reason: reason,
          });
          if (error) throw new Error(error.message);
        } else if (item.entityType === "branch") {
          const { error } = await supabaseAdmin.from("branches").delete().eq("id", item.entityId);
          if (error) throw new Error(error.message);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "branch", entity_id: item.entityId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else if (item.entityType === "employee") {
          const { error } = await supabaseAdmin.from("staff_members").delete().eq("id", item.entityId);
          if (error) throw new Error(error.message);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "employee", entity_id: item.entityId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else if (item.entityType === "landing_page") {
          const { error } = await supabaseAdmin.from("landing_pages").delete().eq("id", item.entityId);
          if (error) throw new Error(error.message);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "landing_page", entity_id: item.entityId, entity_public_id: item.publicId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else if (item.entityType === "review_qr") {
          await masterDeleteQr(context.supabase as never, "review", item.entityId, reason);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "review_qr", entity_id: item.entityId, entity_public_id: item.publicId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else if (item.entityType === "feedback") {
          const { error } = await supabaseAdmin.from("feedback").delete().eq("id", item.entityId);
          if (error) throw new Error(error.message);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "feedback", entity_id: item.entityId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else if (item.entityType === "smart_code") {
          await masterDeleteQr(context.supabase as never, "smart", item.entityId, reason);
          must(await supabaseAdmin.from("deletion_audit_logs").insert({
            reference_id: refId, entity_type: "smart_code", entity_id: item.entityId, entity_public_id: item.publicId, entity_name: item.name,
            action: "force_delete", reason, actor_id: context.userId, actor_email: actorEmail,
          }));
        } else {
          throw new Error("This record type can't be permanently deleted here.");
        }
        succeeded++;
      } catch (e) {
        failed.push({ id: item.entityId, name: item.name, error: e instanceof Error ? e.message : "Failed" });
      }
    }
    return { succeeded, failed };
  });