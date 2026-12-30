// Server functions for database-driven Industry Capability & Module Visibility configuration.
// Zero `any` types; strict server-side authorization.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { asUntypedDb } from "./untyped-db";
import {
  CAPABILITY_DEFS,
  FOOD_CAPABLE_TYPES,
  hasCapability,
  validateCapabilityActivation,
  type CapabilityKey,
} from "./industry-capabilities";

const bizId = z.string().min(1).max(40);
const capKeySchema = z.enum([
  "food_kot",
  "food_bot",
  "food_tables",
  "food_reservations",
  "food_recipes",
  "pos_billing",
  "photo_studio",
  "equipment_assets",
  "bookings",
  "projects",
  "inventory",
  "workforce_scheduling",
  "contracts_vault",
]);

async function requireBizManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
  ]);
  if (canBiz.data === true || isAdmin.data === true) return userId;
  throw new Error("You don't have permission to configure modules for this business.");
}

async function requireBizMemberOrManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  if (!userId) throw new Error("Sign in required.");
  const [canBiz, isAdmin, db] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    dbAdmin(),
  ]);
  if (canBiz.data === true || isAdmin.data === true) {
    return { userId, isManager: true };
  }
  const { data: staff } = await db
    .from<{ id: string }>("staff_members")
    .select("id")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .is("deleted_at", null)
    .is("archived_at", null)
    .limit(1);
  if ((staff?.length ?? 0) > 0) {
    return { userId, isManager: false };
  }
  throw new Error("You don't have access to this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export interface IndustryCapDefaultRow {
  business_type: string;
  capability_key: string;
  enabled_by_default: boolean;
  is_mandatory: boolean;
  allow_owner_toggle: boolean;
}

export interface BusinessCapRow {
  business_id: string;
  capability_key: string;
  enabled: boolean;
}

/** Server-side helper used by operational APIs to enforce capability gating strictly. */
export async function assertBusinessCapability(
  businessId: string,
  capability: CapabilityKey,
): Promise<void> {
  const db = await dbAdmin();
  const bizRes = await db
    .from<{ business_type: string | null }>("businesses")
    .select("business_type")
    .eq("id", businessId)
    .maybeSingle();
  const businessType = bizRes.data?.business_type ?? "";
  const [defRes, ovRes] = await Promise.all([
    db
      .from<IndustryCapDefaultRow>("industry_capability_defaults")
      .select("capability_key, enabled_by_default")
      .eq("business_type", businessType),
    db
      .from<BusinessCapRow>("business_capabilities")
      .select("capability_key, enabled")
      .eq("business_id", businessId),
  ]);
  const defaults: Record<string, boolean> = {};
  for (const d of defRes.data ?? []) defaults[d.capability_key] = Boolean(d.enabled_by_default);
  const overrides: Record<string, boolean> = {};
  for (const o of ovRes.data ?? []) overrides[o.capability_key] = Boolean(o.enabled);
  if (!hasCapability(businessType, capability, overrides, defaults)) {
    throw new Error(
      `Module disabled: "${capability}" is not enabled for this business industry (${businessType || "unknown"}).`,
    );
  }
}

export const getBusinessCapabilities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    const { isManager } = await requireBizMemberOrManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const bizRes = await db
      .from<{
        business_type: string | null;
        industry_category: string | null;
        operating_structures: string[] | null;
        tool_overrides: Record<string, unknown> | null;
      }>("businesses")
      .select("business_type, industry_category, operating_structures, tool_overrides")
      .eq("id", data.businessId)
      .maybeSingle();
    const businessType = bizRes.data?.business_type ?? "custom";
    const industryCategory = bizRes.data?.industry_category ?? null;
    const operatingStructures = Array.isArray(bizRes.data?.operating_structures)
      ? bizRes.data.operating_structures
      : [];
    const rawToolOverrides =
      bizRes.data?.tool_overrides &&
      typeof bizRes.data.tool_overrides === "object" &&
      !Array.isArray(bizRes.data.tool_overrides)
        ? (bizRes.data.tool_overrides as Record<string, unknown>)
        : {};
    const toolOverrides: Record<string, boolean> = Object.fromEntries(
      Object.entries(rawToolOverrides).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
      ),
    );
    const [defRes, ovRes] = await Promise.all([
      db
        .from<IndustryCapDefaultRow>("industry_capability_defaults")
        .select("*")
        .eq("business_type", businessType),
      db
        .from<BusinessCapRow>("business_capabilities")
        .select("capability_key, enabled")
        .eq("business_id", data.businessId),
    ]);
    const defaults: Record<string, boolean> = {};
    const allowToggleMap: Record<string, boolean> = {};
    const mandatoryMap: Record<string, boolean> = {};
    for (const d of defRes.data ?? []) {
      defaults[d.capability_key] = Boolean(d.enabled_by_default);
      allowToggleMap[d.capability_key] = Boolean(d.allow_owner_toggle);
      mandatoryMap[d.capability_key] = Boolean(d.is_mandatory);
    }
    const overrides: Record<string, boolean> = {};
    for (const o of ovRes.data ?? []) overrides[o.capability_key] = Boolean(o.enabled);

    const effective: Record<string, boolean> = {};
    const items = CAPABILITY_DEFS.map((def) => {
      const enabled = hasCapability(businessType, def.key, overrides, defaults);
      effective[def.key] = enabled;
      const foodLocked = Boolean(def.foodOnly && !FOOD_CAPABLE_TYPES.has(businessType));
      return {
        ...def,
        enabled,
        locked: foodLocked || Boolean(mandatoryMap[def.key]),
        foodLocked,
        isMandatory: Boolean(mandatoryMap[def.key]),
        allowOwnerToggle:
          isManager &&
          allowToggleMap[def.key] !== false &&
          !foodLocked &&
          !mandatoryMap[def.key],
      };
    });

    return {
      businessType,
      industryCategory,
      operatingStructures,
      toolOverrides,
      overrides,
      defaults,
      effective,
      items,
      canConfigure: isManager,
    };
  });

export const saveBusinessCapability = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, capabilityKey: capKeySchema, enabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBizManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const bizRes = await db
      .from<{ business_type: string | null }>("businesses")
      .select("business_type")
      .eq("id", data.businessId)
      .maybeSingle();
    const businessType = bizRes.data?.business_type ?? "";
    const def = CAPABILITY_DEFS.find((c) => c.key === data.capabilityKey);
    if (data.enabled && def?.foodOnly && !FOOD_CAPABLE_TYPES.has(businessType)) {
      throw new Error(
        `Cannot enable ${def.label} for a ${businessType.replace(/_/g, " ")} business. This capability is reserved for food & hospitality businesses.`,
      );
    }
    const [defRes, ovRes] = await Promise.all([
      db
        .from<IndustryCapDefaultRow>("industry_capability_defaults")
        .select("capability_key, enabled_by_default, is_mandatory, allow_owner_toggle")
        .eq("business_type", businessType),
      db
        .from<BusinessCapRow>("business_capabilities")
        .select("capability_key, enabled")
        .eq("business_id", data.businessId),
    ]);
    if (defRes.error) throw new Error(defRes.error.message);
    if (ovRes.error) throw new Error(ovRes.error.message);
    const targetDef = (defRes.data ?? []).find((d) => d.capability_key === data.capabilityKey);
    if (targetDef?.is_mandatory && !data.enabled) {
      throw new Error(`${def?.label ?? data.capabilityKey} is mandatory for this business type and cannot be turned off.`);
    }
    if (targetDef && targetDef.allow_owner_toggle === false) {
      throw new Error(`${def?.label ?? data.capabilityKey} is locked by platform policy and cannot be changed.`);
    }
    if (data.enabled) {
      const defaults: Record<string, boolean> = {};
      for (const d of defRes.data ?? []) defaults[d.capability_key] = Boolean(d.enabled_by_default);
      const overrides: Record<string, boolean> = {};
      for (const o of ovRes.data ?? []) overrides[o.capability_key] = Boolean(o.enabled);
      const currentMap: Record<string, boolean> = {};
      for (const c of CAPABILITY_DEFS) {
        currentMap[c.key] = hasCapability(businessType, c.key, overrides, defaults);
      }
      const check = validateCapabilityActivation(businessType, data.capabilityKey, currentMap);
      if (!check.ok) throw new Error(check.reason);
    }
    const { error } = await db.from("business_capabilities").upsert(
      {
        business_id: data.businessId,
        capability_key: data.capabilityKey,
        enabled: data.enabled,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,capability_key" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Master Admin Capability Defaults Matrix ----------
export const getAdminIndustryDefaults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true) throw new Error("Only Master Admin can manage industry capabilities.");
    const db = await dbAdmin();
    const { data: rows } = await db
      .from<IndustryCapDefaultRow>("industry_capability_defaults")
      .select("*")
      .order("business_type");
    return { rows: rows ?? [] };
  });

export const adminSaveIndustryDefault = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessType: z.string().min(2).max(60),
        capabilityKey: capKeySchema,
        enabledByDefault: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = (await context.supabase.auth.getUser()).data.user?.id ?? "";
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (isAdmin !== true) throw new Error("Only Master Admin can manage industry capabilities.");
    const db = await dbAdmin();
    const { error } = await db.from("industry_capability_defaults").upsert(
      {
        business_type: data.businessType,
        capability_key: data.capabilityKey,
        enabled_by_default: data.enabledByDefault,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_type,capability_key" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });
