// Shared storage cleanup helpers for permanent business deletion (force delete & recovery purge).
// Recursively lists and removes all objects under `<businessId>/` for a bucket so nested folders
// and >1,000-file businesses are handled completely without leaving orphaned files behind.
import { BUSINESS_ID_RE } from "./business-id";
import { storageRemovalCounts } from "./deletion-rules";

export type CleanupStorageBucket = {
  remove: (paths: string[]) => PromiseLike<{ error: { message: string } | null }>;
  list: (
    path?: string,
    options?: { limit?: number; offset?: number },
  ) => PromiseLike<{
    data: Array<{ name: string; id?: string | null }> | null;
    error: { message: string } | null;
  }>;
};

export type CleanupStorageDb = {
  storage: { from: (bucket: string) => CleanupStorageBucket };
};

export type BucketCleanupResult = {
  removed: number;
  left: number;
  listError: boolean;
  incomplete: boolean;
  verified: boolean;
};

const LIST_PAGE_SIZE = 1000;
const MAX_LIST_PAGES = 20;
const MAX_FOLDERS = 500;
const REMOVE_BATCH_SIZE = 100;

/**
 * Recursively lists and removes every object stored under `<businessId>/` in the given bucket.
 * Never touches `official/` or any other business's prefix.
 */
export async function removeBusinessBucketFiles(
  db: CleanupStorageDb,
  bucket: string,
  businessId: string,
): Promise<BucketCleanupResult> {
  if (!BUSINESS_ID_RE.test(businessId)) {
    throw new Error("Invalid business ID for storage cleanup.");
  }
  const storage = db.storage.from(bucket);
  const paths: string[] = [];
  const queue: string[] = [businessId];
  const visited = new Set<string>();
  let listError = false;
  let incomplete = false;

  while (queue.length > 0) {
    const prefix = queue.shift()!;
    if (visited.has(prefix)) continue;
    if (visited.size >= MAX_FOLDERS) {
      incomplete = true;
      break;
    }
    visited.add(prefix);

    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const offset = page * LIST_PAGE_SIZE;
      let res: { data: Array<{ name: string; id?: string | null }> | null; error: { message: string } | null };
      try {
        res = await storage.list(prefix, { limit: LIST_PAGE_SIZE, offset });
      } catch (err) {
        console.error(`[storage-cleanup] list failed for ${bucket}/${prefix}:`, err instanceof Error ? err.message : err);
        listError = true;
        break;
      }
      const { data, error } = res;
      if (error || data == null) {
        listError = true;
        break;
      }
      for (const entry of data) {
        if (!entry?.name) continue;
        const fullPath = `${prefix}/${entry.name}`;
        // Subfolder entries returned by storage.list() have id === null.
        if (entry.id === null) {
          queue.push(fullPath);
        } else {
          paths.push(fullPath);
        }
      }
      if (data.length < LIST_PAGE_SIZE) break;
      if (page === MAX_LIST_PAGES - 1) incomplete = true;
    }
    if (listError) break;
  }

  let removed = 0;
  let left = 0;
  for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
    const chunk = paths.slice(i, i + REMOVE_BATCH_SIZE);
    let error: { message: string } | null = null;
    try {
      const res = await storage.remove(chunk);
      error = res.error;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[storage-cleanup] remove failed for ${bucket}:`, message);
      error = { message };
    }
    const outcome = storageRemovalCounts(chunk.length, error);
    removed += outcome.removed;
    left += outcome.left;
  }

  return {
    removed,
    left,
    listError,
    incomplete,
    verified: !listError && !incomplete && left === 0,
  };
}
