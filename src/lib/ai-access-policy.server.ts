// Loads the admin's AI mode switches for an account (fails closed). Used by every AI path so there is one policy.
import { enabledModes, levelsForBusiness, type AccountLevel, type EnabledModes, type ModePolicyRow } from "./ai-access-modes";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;
export type ModePolicy = { levels: AccountLevel[]; enabled: EnabledModes; parentKinds: string[] };

export async function loadModePolicy(db: Db, businessId: string | null): Promise<ModePolicy> {
  const rowsRes = await db.from("ai_access_mode_policy").select("account_level, mode, enabled");
  if (rowsRes.error) throw new Error("AI access settings could not be loaded. Please try again later.");
  const rows = (rowsRes.data ?? []) as ModePolicyRow[];
  if (!businessId) return { levels: ["admin"], enabled: enabledModes(rows, ["admin"]), parentKinds: [] };
  const links = await db.from("business_group_members").select("group_id").eq("business_id", businessId).eq("status", "active");
  if (links.error) throw new Error("AI access settings could not be loaded. Please try again later.");
  const groupIds = ((links.data ?? []) as { group_id: string }[]).map((l) => l.group_id);
  let parentKinds: string[] = [];
  if (groupIds.length) {
    const groups = await db.from("business_groups").select("kind").in("id", groupIds).eq("status", "active").is("deleted_at", null);
    if (groups.error) throw new Error("AI access settings could not be loaded. Please try again later.");
    parentKinds = ((groups.data ?? []) as { kind: string }[]).map((g) => g.kind);
  }
  const levels = levelsForBusiness(parentKinds);
  return { levels, enabled: enabledModes(rows, levels), parentKinds };
}
