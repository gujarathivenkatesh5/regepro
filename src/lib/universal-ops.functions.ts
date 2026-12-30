// Server functions for ReviewGeniePro's Universal Business Operations Engine:
// Equipment & Assets, Kits (with strict overlap conflict prevention), Checkout/Return,
// Maintenance Logs, Documents & Contracts (with expiry tracking), and Shoot->Project linking.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { asUntypedDb } from "./untyped-db";
import { findAssetConflicts, findKitConflicts } from "./universal-ops-rules";

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

const UNIVERSAL_READ_PERMS = [
  "projects.view",
  "projects.manage",
  "shoots.manage",
  "service_jobs.manage",
  "inventory.view",
  "inventory.manage",
  "rooms.manage",
  "bookings.manage",
];
const UNIVERSAL_WRITE_PERMS = [
  "projects.manage",
  "shoots.manage",
  "service_jobs.manage",
  "inventory.manage",
  "rooms.manage",
  "bookings.manage",
];

async function requireBizManager(
  supabase: SupabaseClient<Database>,
  businessId: string,
  opts?: { write?: boolean },
) {
  const isWrite = opts?.write !== false;
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr) throw new Error(`Couldn't verify session: ${userErr.message}`);
  const userId = userData.user?.id ?? "";
  const [canBiz, isAdmin, hasPerm, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_any_business_permission", {
      _business_id: businessId,
      _permissions: isWrite ? UNIVERSAL_WRITE_PERMS : UNIVERSAL_READ_PERMS,
    }),
    isWrite
      ? supabase.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (canBiz.error) throw new Error(`Couldn't verify business access: ${canBiz.error.message}`);
  if (isAdmin.error) throw new Error(`Couldn't verify admin role: ${isAdmin.error.message}`);
  if (hasPerm.error) throw new Error(`Couldn't verify role permission: ${hasPerm.error.message}`);
  if (isWrite && viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (isWrite && viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (canBiz.data === true || isAdmin.data === true || hasPerm.data === true) return userId;
  throw new Error("You don't have permission to manage assets & resources for this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export interface BusinessAssetRow {
  id: string;
  business_id: string;
  asset_code: string;
  name: string;
  category: string;
  serial_number: string;
  brand: string;
  model: string;
  image_url: string;
  nfc_tag_id: string;
  storage_location: string;
  purchase_value: number;
  warranty_until: string | null;
  status: string;
  condition_note: string;
}

export interface AssetKitRow {
  id: string;
  business_id: string;
  name: string;
  description: string;
  active: boolean;
  assetIds: string[];
}

export interface AssetAllocationRow {
  id: string;
  business_id: string;
  asset_id: string;
  kit_id: string | null;
  project_id: string | null;
  shoot_id: string | null;
  staff_id: string | null;
  purpose: string;
  start_at: string;
  end_at: string;
  status: string;
  deposit_amount: number;
  late_fee: number;
  checkout_note: string;
  return_note: string;
}

export interface AssetMaintenanceRow {
  id: string;
  asset_id: string;
  log_kind: string;
  summary: string;
  cost: number;
  next_due_date: string | null;
  performed_by: string;
  created_at: string;
}

export interface BusinessDocumentRow {
  id: string;
  business_id: string;
  doc_kind: string;
  title: string;
  project_id: string | null;
  customer_id: string | null;
  media_asset_id: string | null;
  version: number;
  status: string;
  expires_on: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export const getUniversalWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId, { write: false });
    const db = await dbAdmin();
    const [
      assetsRes,
      kitsRes,
      kitItemsRes,
      allocRes,
      maintRes,
      docsRes,
      projRes,
      shootsRes,
      staffRes,
      custRes,
    ] = await Promise.all([
      db
        .from<BusinessAssetRow>("business_assets")
        .select("*")
        .eq("business_id", data.businessId)
        .order("name"),
      db
        .from<{
          id: string;
          business_id: string;
          name: string;
          description: string;
          active: boolean;
        }>("asset_kits")
        .select("*")
        .eq("business_id", data.businessId)
        .order("name"),
      db
        .from<{ kit_id: string; asset_id: string }>("asset_kit_items")
        .select("kit_id, asset_id")
        .eq("business_id", data.businessId),
      db
        .from<AssetAllocationRow>("asset_allocations")
        .select("*")
        .eq("business_id", data.businessId)
        .order("start_at", { ascending: false })
        .limit(150),
      db
        .from<AssetMaintenanceRow>("asset_maintenance_logs")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(80),
      db
        .from<BusinessDocumentRow>("business_documents")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(120),
      db
        .from<{ id: string; name: string; status: string }>("projects")
        .select("id, name, status")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from<{ id: string; title: string; project_id: string | null; status: string }>(
          "studio_shoots",
        )
        .select("id, title, project_id, status")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from<{ id: string; full_name: string }>("staff_members")
        .select("id, full_name")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("full_name"),
      db
        .from<{ id: string; name: string }>("customers")
        .select("id, name")
        .eq("business_id", data.businessId)
        .order("name")
        .limit(200),
    ]);

    const reads: [string, { error: { message: string } | null }][] = [
      ["assets", assetsRes],
      ["kits", kitsRes],
      ["kit items", kitItemsRes],
      ["allocations", allocRes],
      ["maintenance logs", maintRes],
      ["documents", docsRes],
      ["projects", projRes],
      ["shoots", shootsRes],
      ["staff", staffRes],
      ["customers", custRes],
    ];
    for (const [label, res] of reads) {
      if (res.error) throw new Error(`Couldn't load ${label}: ${res.error.message}`);
    }

    const itemsByKit = new Map<string, string[]>();
    for (const ki of kitItemsRes.data ?? []) {
      const list = itemsByKit.get(ki.kit_id) ?? [];
      list.push(ki.asset_id);
      itemsByKit.set(ki.kit_id, list);
    }

    const kits: AssetKitRow[] = (kitsRes.data ?? []).map((k) => ({
      ...k,
      active: k.active !== false,
      assetIds: itemsByKit.get(k.id) ?? [],
    }));

    return {
      assets: assetsRes.data ?? [],
      kits,
      allocations: allocRes.data ?? [],
      maintenanceLogs: maintRes.data ?? [],
      documents: docsRes.data ?? [],
      projects: projRes.data ?? [],
      shoots: shootsRes.data ?? [],
      staff: staffRes.data ?? [],
      customers: custRes.data ?? [],
    };
  });

const ASSET_STATUSES = [
  "available",
  "reserved",
  "allocated",
  "in_use",
  "returned",
  "under_maintenance",
  "damaged",
  "missing",
  "retired",
] as const;

function throwAssetWriteError(
  error: { code?: string; message?: string } | null | undefined,
  assetCode: string,
  fallback: string,
): never {
  if (error && (error.code === "23505" || /duplicate key|unique/i.test(error.message ?? ""))) {
    throw new Error(
      `Asset code "${assetCode.toUpperCase()}" is already in use for this business. Please choose another code.`,
    );
  }
  throw new Error(error?.message ?? fallback);
}

export const saveBusinessAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.nullable().default(null),
        assetCode: z.string().trim().min(1).max(40),
        name: z.string().trim().min(1).max(120),
        category: z.string().trim().max(60).default("general"),
        serialNumber: z.string().trim().max(80).default(""),
        brand: z.string().trim().max(60).default(""),
        model: z.string().trim().max(60).default(""),
        storageLocation: z.string().trim().max(100).default(""),
        purchaseValue: z.number().min(0).max(100_000_000).default(0),
        warrantyUntil: z.string().nullable().optional(),
        status: z.enum(ASSET_STATUSES).optional(),
        conditionNote: z.string().max(400).optional(),
        imageUrl: z.string().max(500).default(""),
        nfcTagId: z.string().max(64).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const warrantyVal =
      data.warrantyUntil !== undefined
        ? data.warrantyUntil && data.warrantyUntil.trim()
          ? data.warrantyUntil.trim()
          : null
        : undefined;

    if (data.id) {
      const updatePayload: Record<string, unknown> = {
        asset_code: data.assetCode.toUpperCase(),
        name: data.name,
        category: data.category,
        serial_number: data.serialNumber,
        brand: data.brand,
        model: data.model,
        storage_location: data.storageLocation,
        purchase_value: data.purchaseValue,
        image_url: data.imageUrl,
        nfc_tag_id: data.nfcTagId,
        updated_at: new Date().toISOString(),
      };
      if (data.status !== undefined) updatePayload["status"] = data.status;
      if (data.conditionNote !== undefined) updatePayload["condition_note"] = data.conditionNote;
      if (warrantyVal !== undefined) updatePayload["warranty_until"] = warrantyVal;

      const { data: row, error } = await db
        .from<BusinessAssetRow>("business_assets")
        .update(updatePayload)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .maybeSingle();
      if (error) throwAssetWriteError(error, data.assetCode, "Failed to update asset.");
      if (!row) throw new Error("Asset not found for this business.");
      return row;
    }

    const insertPayload: Record<string, unknown> = {
      business_id: data.businessId,
      asset_code: data.assetCode.toUpperCase(),
      name: data.name,
      category: data.category,
      serial_number: data.serialNumber,
      brand: data.brand,
      model: data.model,
      storage_location: data.storageLocation,
      purchase_value: data.purchaseValue,
      image_url: data.imageUrl,
      nfc_tag_id: data.nfcTagId,
      status: data.status ?? "available",
      condition_note: data.conditionNote ?? "",
      created_by: userId,
    };
    if (warrantyVal !== undefined) insertPayload["warranty_until"] = warrantyVal;

    const { data: row, error } = await db
      .from<BusinessAssetRow>("business_assets")
      .insert(insertPayload)
      .select("*")
      .single();
    if (error || !row) throwAssetWriteError(error, data.assetCode, "Failed to create asset.");
    return row;
  });

export const deleteBusinessAsset = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: activeAllocs, error: allocErr } = await db
      .from<{ id: string }>("asset_allocations")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("asset_id", data.id)
      .in("status", ["reserved", "checked_out"])
      .limit(1);
    if (allocErr) throw new Error(allocErr.message);
    if ((activeAllocs ?? []).length > 0) {
      throw new Error(
        "Cannot delete this asset while it has active reserved or checked-out allocations. Return or cancel them first.",
      );
    }
    const { data: deleted, error: delErr } = await db
      .from<{ id: string }>("business_assets")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (delErr) throw new Error(delErr.message);
    if (!deleted) throw new Error("Asset not found for this business.");
    return { ok: true };
  });

export const saveAssetKit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.nullable().default(null),
        name: z.string().trim().min(1).max(100),
        description: z.string().max(240).default(""),
        assetIds: z.array(uuid).min(1).max(30),
        active: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const uniqueAssetIds = [...new Set(data.assetIds)];
    const { data: foundAssets, error: assetErr } = await db
      .from<{ id: string }>("business_assets")
      .select("id")
      .eq("business_id", data.businessId)
      .in("id", uniqueAssetIds);
    if (assetErr) throw new Error(assetErr.message);
    if ((foundAssets ?? []).length !== uniqueAssetIds.length) {
      throw new Error("One or more selected assets do not belong to this business.");
    }

    if (data.id) {
      const kitPatch: Record<string, unknown> = {
        name: data.name,
        description: data.description,
      };
      if (data.active !== undefined) kitPatch["active"] = data.active;

      const { data: updatedKit, error: updErr } = await db
        .from<{ id: string }>("asset_kits")
        .update(kitPatch)
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("id")
        .maybeSingle();
      if (updErr) throw new Error(updErr.message);
      if (!updatedKit) throw new Error("Equipment kit not found for this business.");

      const { data: existingItems, error: readItemsErr } = await db
        .from<{ asset_id: string }>("asset_kit_items")
        .select("asset_id")
        .eq("kit_id", updatedKit.id)
        .eq("business_id", data.businessId);
      if (readItemsErr) throw new Error(readItemsErr.message);

      const existingIds = new Set((existingItems ?? []).map((i) => i.asset_id));
      const targetIds = new Set(uniqueAssetIds);
      const toAdd = uniqueAssetIds.filter((assetId) => !existingIds.has(assetId));
      const toRemove = [...existingIds].filter((assetId) => !targetIds.has(assetId));

      if (toAdd.length > 0) {
        const { error: addErr } = await db.from("asset_kit_items").insert(
          toAdd.map((assetId) => ({
            kit_id: updatedKit.id,
            asset_id: assetId,
            business_id: data.businessId,
          })),
        );
        if (addErr) throw new Error(addErr.message);
      }
      if (toRemove.length > 0) {
        const { error: remErr } = await db
          .from("asset_kit_items")
          .delete()
          .eq("kit_id", updatedKit.id)
          .eq("business_id", data.businessId)
          .in("asset_id", toRemove);
        if (remErr) throw new Error(remErr.message);
      }
      return { kitId: updatedKit.id };
    }

    const kitInsert: Record<string, unknown> = {
      business_id: data.businessId,
      name: data.name,
      description: data.description,
    };
    if (data.active !== undefined) kitInsert["active"] = data.active;

    const { data: kit, error } = await db
      .from<{ id: string }>("asset_kits")
      .insert(kitInsert)
      .select("id")
      .single();
    if (error || !kit) throw new Error(error?.message ?? "Failed to create equipment kit.");
    const { error: itemErr } = await db.from("asset_kit_items").insert(
      uniqueAssetIds.map((assetId) => ({
        kit_id: kit.id,
        asset_id: assetId,
        business_id: data.businessId,
      })),
    );
    if (itemErr) {
      await db.from("asset_kits").delete().eq("id", kit.id).eq("business_id", data.businessId);
      throw new Error(itemErr.message);
    }
    return { kitId: kit.id };
  });

export const deleteAssetKit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: kitRow, error: readErr } = await db
      .from<{ id: string }>("asset_kits")
      .select("id")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!kitRow) throw new Error("Equipment kit not found for this business.");

    const { error: unlinkErr } = await db
      .from("asset_allocations")
      .update({ kit_id: null })
      .eq("kit_id", kitRow.id)
      .eq("business_id", data.businessId);
    if (unlinkErr) throw new Error(unlinkErr.message);

    const { error: delErr } = await db
      .from("asset_kits")
      .delete()
      .eq("id", kitRow.id)
      .eq("business_id", data.businessId);
    if (delErr) throw new Error(delErr.message);
    return { ok: true };
  });

/** Reserves a single asset OR every component inside a kit with strict server-side overlap checks. */
export const allocateAssetOrKit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        assetId: uuid.nullable().default(null),
        kitId: uuid.nullable().default(null),
        projectId: uuid.nullable().default(null),
        shootId: uuid.nullable().default(null),
        staffId: uuid.nullable().default(null),
        purpose: z.string().trim().max(180).default(""),
        startAt: z.string().min(10),
        endAt: z.string().min(10),
        depositAmount: z.number().min(0).max(5_000_000).default(0),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    if (!data.assetId && !data.kitId) throw new Error("Select an asset or equipment kit.");
    if (new Date(data.endAt).getTime() <= new Date(data.startAt).getTime()) {
      throw new Error("Return time must be after start time.");
    }
    const db = await dbAdmin();
    const [projCheck, shootCheck, staffCheck] = await Promise.all([
      data.projectId
        ? db
            .from<{ id: string }>("projects")
            .select("id")
            .eq("id", data.projectId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: { id: "" }, error: null }),
      data.shootId
        ? db
            .from<{ id: string }>("studio_shoots")
            .select("id")
            .eq("id", data.shootId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: { id: "" }, error: null }),
      data.staffId
        ? db
            .from<{ id: string }>("staff_members")
            .select("id")
            .eq("id", data.staffId)
            .eq("business_id", data.businessId)
            .is("deleted_at", null)
            .is("archived_at", null)
            .maybeSingle()
        : Promise.resolve({ data: { id: "" }, error: null }),
    ]);
    if (projCheck.error) throw new Error(projCheck.error.message);
    if (!projCheck.data) throw new Error("Project not found in this business.");
    if (shootCheck.error) throw new Error(shootCheck.error.message);
    if (!shootCheck.data) throw new Error("Shoot not found in this business.");
    if (staffCheck.error) throw new Error(staffCheck.error.message);
    if (!staffCheck.data) throw new Error("Staff member not found in this business.");

    let targetAssetIds: string[] = [];
    if (data.kitId) {
      const items = await db
        .from<{ asset_id: string }>("asset_kit_items")
        .select("asset_id")
        .eq("kit_id", data.kitId)
        .eq("business_id", data.businessId);
      if (items.error) throw new Error(`Couldn't load equipment kit items: ${items.error.message}`);
      targetAssetIds = (items.data ?? []).map((i) => i.asset_id);
      if (targetAssetIds.length === 0) throw new Error("This equipment kit has no assets.");
    } else if (data.assetId) {
      targetAssetIds = [data.assetId];
    }

    const { data: targetAssets, error: targetErr } = await db
      .from<{ id: string; status: string }>("business_assets")
      .select("id, status")
      .eq("business_id", data.businessId)
      .in("id", targetAssetIds);
    if (targetErr) throw new Error(targetErr.message);
    if ((targetAssets ?? []).length !== new Set(targetAssetIds).size) {
      throw new Error("One or more selected assets do not belong to this business.");
    }

    const existingRes = await db
      .from<AssetAllocationRow>("asset_allocations")
      .select("id, asset_id, start_at, end_at, status")
      .eq("business_id", data.businessId)
      .in("status", ["reserved", "checked_out"]);
    if (existingRes.error) {
      throw new Error(`Couldn't check existing allocations for conflicts: ${existingRes.error.message}`);
    }

    const normalized = (existingRes.data ?? []).map((r) => ({
      id: r.id,
      assetId: r.asset_id,
      startAt: r.start_at,
      endAt: r.end_at,
      status: r.status,
    }));

    const window = { startAt: data.startAt, endAt: data.endAt };
    if (targetAssetIds.length > 1) {
      const kitCheck = findKitConflicts(targetAssetIds, window, normalized);
      if (!kitCheck.ok) {
        throw new Error(
          `Equipment kit conflict: ${kitCheck.conflictingAssetIds.length} asset(s) already booked during this time window.`,
        );
      }
    } else {
      const single = findAssetConflicts(targetAssetIds[0]!, window, normalized);
      if (single.length > 0) {
        throw new Error(
          "Conflict: this asset is already reserved or checked out during that time.",
        );
      }
    }

    const { error: insErr } = await db.from("asset_allocations").insert(
      targetAssetIds.map((assetId) => ({
        business_id: data.businessId,
        asset_id: assetId,
        kit_id: data.kitId,
        project_id: data.projectId,
        shoot_id: data.shootId,
        staff_id: data.staffId,
        purpose: data.purpose,
        start_at: data.startAt,
        end_at: data.endAt,
        deposit_amount: data.depositAmount,
        status: "reserved",
        created_by: userId,
      })),
    );
    if (insErr) throw new Error(insErr.message);

    // Only transition currently available assets to "reserved" if this allocation covers now.
    const nowMs = Date.now();
    const coversNow =
      new Date(data.startAt).getTime() <= nowMs && new Date(data.endAt).getTime() > nowMs;
    if (coversNow) {
      const reservableIds = (targetAssets ?? [])
        .filter((a) => a.status === "available")
        .map((a) => a.id);
      if (reservableIds.length > 0) {
        const { error: resErr } = await db
          .from("business_assets")
          .update({ status: "reserved", updated_at: new Date().toISOString() })
          .in("id", reservableIds)
          .eq("business_id", data.businessId)
          .eq("status", "available");
        if (resErr) throw new Error(resErr.message);
      }
    }
    return { ok: true, count: targetAssetIds.length };
  });

export const transitionAllocationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        allocationId: uuid,
        status: z.enum(["checked_out", "returned", "damaged", "cancelled"]),
        note: z.string().max(240).default(""),
        lateFee: z.number().min(0).max(500_000).default(0),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: alloc, error: allocReadErr } = await db
      .from<{ id: string; asset_id: string }>("asset_allocations")
      .select("id, asset_id")
      .eq("id", data.allocationId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (allocReadErr) throw new Error(allocReadErr.message);
    if (!alloc) throw new Error("Allocation not found.");

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { status: data.status, late_fee: data.lateFee };
    if (data.status === "checked_out") {
      patch["checked_out_at"] = nowIso;
      patch["checkout_note"] = data.note;
    } else if (data.status === "returned" || data.status === "damaged") {
      patch["returned_at"] = nowIso;
      patch["return_note"] = data.note;
    }
    const { error: allocErr } = await db
      .from("asset_allocations")
      .update(patch)
      .eq("id", alloc.id)
      .eq("business_id", data.businessId);
    if (allocErr) throw new Error(allocErr.message);

    const { data: assetRow, error: assetReadErr } = await db
      .from<{ status: string }>("business_assets")
      .select("status")
      .eq("id", alloc.asset_id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (assetReadErr) throw new Error(assetReadErr.message);

    let nextAssetStatus: string | null = null;
    if (data.status === "checked_out") {
      nextAssetStatus = assetRow?.status === "under_maintenance" ? "under_maintenance" : "in_use";
    } else if (data.status === "damaged") {
      nextAssetStatus = "damaged";
    } else if (assetRow?.status !== "under_maintenance") {
      const { data: remaining, error: remErr } = await db
        .from<{ status: string; start_at: string; end_at: string }>("asset_allocations")
        .select("status, start_at, end_at")
        .eq("business_id", data.businessId)
        .eq("asset_id", alloc.asset_id)
        .in("status", ["reserved", "checked_out"]);
      if (remErr) throw new Error(remErr.message);
      const nowMs = Date.now();
      const activeRows = remaining ?? [];
      if (activeRows.some((r) => r.status === "checked_out")) {
        nextAssetStatus = "in_use";
      } else if (
        activeRows.some(
          (r) =>
            r.status === "reserved" &&
            new Date(r.start_at).getTime() <= nowMs &&
            new Date(r.end_at).getTime() > nowMs,
        )
      ) {
        nextAssetStatus = "reserved";
      } else {
        nextAssetStatus = "available";
      }
    }

    const assetPatch: Record<string, unknown> = {
      condition_note: data.note,
      updated_at: nowIso,
    };
    if (nextAssetStatus !== null) assetPatch["status"] = nextAssetStatus;
    const { error: assetUpdErr } = await db
      .from("business_assets")
      .update(assetPatch)
      .eq("id", alloc.asset_id)
      .eq("business_id", data.businessId);
    if (assetUpdErr) throw new Error(assetUpdErr.message);
    return { ok: true };
  });

export const deleteAssetAllocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: alloc, error: readErr } = await db
      .from<{ id: string; asset_id: string; status: string }>("asset_allocations")
      .select("id, asset_id, status")
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!alloc) throw new Error("Allocation not found for this business.");
    if (alloc.status === "checked_out") {
      throw new Error(
        "Cannot delete a checked-out allocation. Return it or mark it as damaged first.",
      );
    }

    const { error: delErr } = await db
      .from("asset_allocations")
      .delete()
      .eq("id", alloc.id)
      .eq("business_id", data.businessId);
    if (delErr) throw new Error(delErr.message);

    const { data: assetRow, error: assetErr } = await db
      .from<{ status: string }>("business_assets")
      .select("status")
      .eq("id", alloc.asset_id)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (assetErr) throw new Error(assetErr.message);

    if (assetRow?.status === "reserved") {
      const { data: remaining, error: remErr } = await db
        .from<{ id: string }>("asset_allocations")
        .select("id")
        .eq("business_id", data.businessId)
        .eq("asset_id", alloc.asset_id)
        .in("status", ["reserved", "checked_out"])
        .limit(1);
      if (remErr) throw new Error(remErr.message);
      if ((remaining ?? []).length === 0) {
        const { error: updErr } = await db
          .from("business_assets")
          .update({ status: "available", updated_at: new Date().toISOString() })
          .eq("id", alloc.asset_id)
          .eq("business_id", data.businessId)
          .eq("status", "reserved");
        if (updErr) throw new Error(updErr.message);
      }
    }
    return { ok: true };
  });

export const logAssetMaintenance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        assetId: uuid,
        logKind: z.enum(["maintenance", "inspection", "damage", "calibration", "repair"]),
        summary: z.string().trim().min(1).max(240),
        cost: z.number().min(0).max(5_000_000).default(0),
        nextDueDate: z.string().nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: assetCheck, error: checkErr } = await db
      .from<{ id: string }>("business_assets")
      .select("id")
      .eq("id", data.assetId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (checkErr) throw new Error(checkErr.message);
    if (!assetCheck) throw new Error("Asset not found for this business.");
    const { error: logErr } = await db.from("asset_maintenance_logs").insert({
      business_id: data.businessId,
      asset_id: data.assetId,
      log_kind: data.logKind,
      summary: data.summary,
      cost: data.cost,
      next_due_date: data.nextDueDate,
    });
    if (logErr) throw new Error(logErr.message);
    if (data.logKind === "maintenance" || data.logKind === "repair") {
      const { error: assetUpdErr } = await db
        .from("business_assets")
        .update({ status: "under_maintenance", updated_at: new Date().toISOString() })
        .eq("id", data.assetId)
        .eq("business_id", data.businessId);
      if (assetUpdErr) throw new Error(assetUpdErr.message);
    }
    return { ok: true };
  });

export const deleteMaintenanceLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: deleted, error } = await db
      .from<{ id: string }>("asset_maintenance_logs")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deleted) throw new Error("Maintenance log entry not found for this business.");
    return { ok: true };
  });

export const linkShootToProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, shootId: uuid, projectId: uuid.nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [shootCheck, projCheck] = await Promise.all([
      db
        .from<{ id: string }>("studio_shoots")
        .select("id")
        .eq("id", data.shootId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      data.projectId
        ? db
            .from<{ id: string }>("projects")
            .select("id")
            .eq("id", data.projectId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: { id: "" }, error: null }),
    ]);
    if (shootCheck.error) throw new Error(shootCheck.error.message);
    if (!shootCheck.data) throw new Error("Shoot not found in this business.");
    if (projCheck.error) throw new Error(projCheck.error.message);
    if (!projCheck.data) throw new Error("Project not found in this business.");
    const { error } = await db
      .from("studio_shoots")
      .update({ project_id: data.projectId })
      .eq("id", data.shootId)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveBusinessDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid.nullable().default(null),
        docKind: z.enum([
          "contract",
          "agreement",
          "quotation",
          "work_order",
          "job_card",
          "call_sheet",
          "shot_list",
          "warranty",
          "certificate",
          "license",
          "service_report",
          "delivery_proof",
          "design_proof",
          "rental_agreement",
          "other",
        ]),
        title: z.string().trim().min(1).max(120),
        projectId: uuid.nullable().default(null),
        customerId: uuid.nullable().default(null),
        mediaAssetId: uuid.nullable().default(null),
        expiresOn: z.string().nullable().default(null),
        notes: z.string().max(400).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.customerId) {
      const { data: cRow, error: cErr } = await db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("id", data.customerId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (cErr) throw new Error(cErr.message);
      if (!cRow) throw new Error("Customer not found in this business.");
    }
    if (data.mediaAssetId) {
      const { data: mRow, error: mErr } = await db
        .from<{ id: string }>("vps_media_assets")
        .select("id")
        .eq("id", data.mediaAssetId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (mErr) throw new Error(mErr.message);
      if (!mRow) throw new Error("Media asset not found in this business.");
    }
    if (data.projectId) {
      const { data: pRow, error: pErr } = await db
        .from<{ id: string }>("projects")
        .select("id")
        .eq("id", data.projectId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (pErr) throw new Error(pErr.message);
      if (!pRow) throw new Error("Project not found in this business.");
    }
    const expiresVal = data.expiresOn && data.expiresOn.trim() ? data.expiresOn.trim() : null;

    if (data.id) {
      const { data: existing, error: readErr } = await db
        .from<{ id: string; version: number }>("business_documents")
        .select("id, version")
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!existing) throw new Error("Document not found for this business.");

      const { data: row, error } = await db
        .from<BusinessDocumentRow>("business_documents")
        .update({
          doc_kind: data.docKind,
          title: data.title,
          project_id: data.projectId,
          customer_id: data.customerId,
          media_asset_id: data.mediaAssetId,
          expires_on: expiresVal,
          notes: data.notes,
          version: (existing.version ?? 1) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id)
        .eq("business_id", data.businessId)
        .select("*")
        .single();
      if (error || !row) throw new Error(error?.message ?? "Failed to update document.");
      return row;
    }

    const { data: row, error } = await db
      .from<BusinessDocumentRow>("business_documents")
      .insert({
        business_id: data.businessId,
        doc_kind: data.docKind,
        title: data.title,
        project_id: data.projectId,
        customer_id: data.customerId,
        media_asset_id: data.mediaAssetId,
        expires_on: expiresVal,
        notes: data.notes,
        status: "draft",
        created_by: userId,
      })
      .select("*")
      .single();
    if (error || !row) throw new Error(error?.message ?? "Failed to save document.");
    return row;
  });

export const deleteBusinessDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { data: deleted, error } = await db
      .from<{ id: string }>("business_documents")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!deleted) throw new Error("Document not found for this business.");
    return { ok: true };
  });

export const updateDocumentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        status: z.enum(["draft", "sent", "approved", "signed", "expired", "archived"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const { error } = await db
      .from("business_documents")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
