import { z } from "zod";
import { AI_FEATURE_IDS, KEY_STRATEGIES } from "./ai-features";

export const branchRouteSchema = z.object({ provider_id: z.string().uuid().nullable(), model: z.string().max(160), backup_provider_id: z.string().uuid().nullable(), backup_model: z.string().max(160), key_group: z.string().max(80).default("") });
export const branchSettingsSchema = z.object({ key_strategy: z.enum(KEY_STRATEGIES).nullable(), routes: z.record(z.string(), branchRouteSchema).refine((routes) => Object.keys(routes).every((key) => AI_FEATURE_IDS.some((feature) => feature === key)), "Unknown AI feature") });
export type BranchSettings = z.infer<typeof branchSettingsSchema>;

/** Empty assignment means business-wide; a restricted key never runs without a matching branch. */
export function keyMatchesScope(key: { business_id: string | null; branch_ids?: string[]; key_group?: string }, businessId: string | null, branchId?: string | null, group = ""): boolean {
  if (key.business_id !== businessId) return false;
  if (group && key.key_group !== group) return false;
  return !key.branch_ids?.length || (!!branchId && key.branch_ids.includes(branchId));
}

export function resolveBranchStrategy(businessStrategy: string, override: BranchSettings | null): string { return override?.key_strategy ?? businessStrategy; }