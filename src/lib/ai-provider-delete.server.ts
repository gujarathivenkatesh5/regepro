// Safely deletes an AI provider (and cleans dependent references so deletion works even before SQL 31 runs).
import type { UntypedDbClient } from "./untyped-db";

function checkErr(r: { error: { message: string } | null }) {
  if (r.error) throw new Error(r.error.message);
}

/**
 * Deletes an AI provider row cleanly after verifying scope ownership.
 * - Preserves historical request logs by nulling `provider_id`.
 * - Clears routing/access/test-run pointers referencing this provider.
 * - Removes staged batch import records/jobs and key/model rows bound to this provider.
 */
export async function deleteAiProviderSafely(
  db: UntypedDbClient,
  providerId: string,
  ownerBusinessId?: string,
): Promise<{ id: string; name: string; slug: string | null }> {
  let lookup = db
    .from("ai_providers")
    .select("id, name, slug, business_owned, business_id")
    .eq("id", providerId);
  if (ownerBusinessId) {
    lookup = lookup.eq("business_id", ownerBusinessId).eq("business_owned", true);
  }
  const existing = await lookup.maybeSingle();
  checkErr(existing);
  const row = existing.data as { id: string; name: string; slug: string | null } | null;
  if (!row) {
    throw new Error(ownerBusinessId ? "This gateway isn't available for your business." : "Provider not found.");
  }

  // Null out nullable pointers first so routes, settings, and historical logs remain valid.
  checkErr(await db.from("ai_feature_routes").update({ provider_id: null }).eq("provider_id", providerId));
  checkErr(await db.from("ai_feature_routes").update({ backup_provider_id: null }).eq("backup_provider_id", providerId));
  checkErr(await db.from("ai_model_test_runs").update({ provider_id: null }).eq("provider_id", providerId));
  checkErr(await db.from("ai_platform_settings").update({ fallback_provider_id: null }).eq("fallback_provider_id", providerId));
  checkErr(await db.from("ai_request_history").update({ provider_id: null }).eq("provider_id", providerId));
  checkErr(await db.from("ai_routes").update({ provider_id: null }).eq("provider_id", providerId));
  checkErr(await db.from("business_ai_access").update({ default_provider: null }).eq("default_provider", providerId));
  checkErr(await db.from("business_ai_access").update({ fallback_provider: null }).eq("fallback_provider", providerId));

  // Clear deleted provider references from business_ai_branch_settings JSON routes.
  const { readAllPages: loadPages } = await import("./complete-read");
  const branchRows = await loadPages<{ business_id: string; branch_id: string; routes: Record<string, Record<string, unknown> | undefined> }>((from, to) =>
    db
      .from<{ business_id: string; branch_id: string; routes: Record<string, Record<string, unknown> | undefined> }>("business_ai_branch_settings")
      .select("business_id, branch_id, routes")
      .order("business_id")
      .order("branch_id")
      .range(from, to),
  );
  for (const br of branchRows) {
    const routes = br.routes ?? {};
    let changed = false;
    const cleaned: Record<string, Record<string, unknown>> = {};
    for (const [feat, r] of Object.entries(routes)) {
      if (!r || typeof r !== "object") continue;
      const next = { ...r };
      if (next["provider_id"] === providerId) {
        next["provider_id"] = null;
        next["model"] = "";
        changed = true;
      }
      if (next["backup_provider_id"] === providerId) {
        next["backup_provider_id"] = null;
        next["backup_model"] = "";
        changed = true;
      }
      if (next["provider_id"] || next["backup_provider_id"] || (typeof next["key_group"] === "string" && next["key_group"])) {
        cleaned[feat] = next;
      } else {
        changed = true;
      }
    }
    if (changed) {
      checkErr(await db.from("business_ai_branch_settings").update({ routes: cleaned }).eq("business_id", br.business_id).eq("branch_id", br.branch_id));
    }
  }

  // Clear child import/test/key/model rows that have NOT NULL foreign keys to ai_providers.
  checkErr(await db.from("ai_key_batch_records").delete().eq("provider_id", providerId));
  checkErr(await db.from("ai_key_import_jobs").delete().eq("provider_id", providerId));

  const { chunkIds } = await import("./chunk");
  const { readAllPages } = await import("./complete-read");
  const keyRows = await readAllPages<{ id: string }>((from, to) =>
    db.from<{ id: string }>("ai_provider_keys").select("id").eq("provider_id", providerId).order("id").range(from, to),
  );
  const keyIds = keyRows.map((k) => k.id);
  for (const chunk of chunkIds(keyIds, 40)) {
    checkErr(await db.from("ai_model_key_tests").delete().in("key_id", chunk));
    checkErr(await db.from("ai_key_batch_records").update({ key_id: null }).in("key_id", chunk));
  }

  const modelRows = await readAllPages<{ id: string }>((from, to) =>
    db.from<{ id: string }>("ai_models").select("id").eq("provider_id", providerId).order("id").range(from, to),
  );
  const modelIds = modelRows.map((m) => m.id);
  for (const chunk of chunkIds(modelIds, 40)) {
    checkErr(await db.from("ai_model_key_tests").delete().in("model_id", chunk));
  }

  checkErr(await db.from("ai_models").delete().eq("provider_id", providerId));
  checkErr(await db.from("ai_provider_keys").delete().eq("provider_id", providerId));

  let del = db.from("ai_providers").delete().eq("id", providerId);
  if (ownerBusinessId) {
    del = del.eq("business_id", ownerBusinessId).eq("business_owned", true);
  }
  checkErr(await del);
  return { id: row.id, name: row.name, slug: row.slug ?? null };
}

/** Clears nullable/cascade references to one AI key before deleting the key row. */
export async function deleteAiKeySafely(
  db: UntypedDbClient,
  keyId: string,
  scope: { kind: "platform" } | { kind: "business"; businessId: string },
): Promise<void> {
  let checkKey = db.from("ai_provider_keys").select("id").eq("id", keyId).eq("scope", scope.kind);
  if (scope.kind === "business") checkKey = checkKey.eq("business_id", scope.businessId);
  const existing = await checkKey.maybeSingle();
  checkErr(existing);
  if (!existing.data) {
    throw new Error("API key not found.");
  }
  checkErr(await db.from("ai_key_batch_records").update({ key_id: null }).eq("key_id", keyId));
  checkErr(await db.from("ai_model_key_tests").delete().eq("key_id", keyId));
  let q = db.from("ai_provider_keys").delete().eq("id", keyId).eq("scope", scope.kind);
  if (scope.kind === "business") q = q.eq("business_id", scope.businessId);
  checkErr(await q);
}
