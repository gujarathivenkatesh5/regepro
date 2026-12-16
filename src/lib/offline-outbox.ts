/**
 * On-device queue of actions waiting for the cloud (IndexedDB, browser only).
 * This is a per-device safety net, not a copy of the database: each action keeps
 * one idempotency key for its whole life, belongs to one user and one business,
 * and is removed only after the cloud confirms it.
 */
import type { SaveState } from "./cloud-health";

const DB_NAME = "rgp-outbox";
const STORE = "ops";
/** Never queue credentials: these keys are refused anywhere in a payload. */
const FORBIDDEN_KEY = /token|secret|password|authorization|api[_-]?key|credential/i;
export const OUTBOX_MAX_PER_SCOPE = 500;

export type OutboxOp = {
  id: string;
  scope: string;
  userId: string;
  businessId: string;
  kind: string;
  label: string;
  payload: Record<string, unknown>;
  state: Exclude<SaveState, "synced">;
  createdAt: number;
  attempts: number;
  lastError: string | null;
};

export type OutboxResult = "committed" | "rejected";
export type OutboxHandler = (op: OutboxOp) => Promise<OutboxResult>;

export function outboxScope(userId: string, businessId: string): string {
  return `${userId}:${businessId}`;
}

export function payloadIsSafe(value: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (Array.isArray(value)) return value.every((item) => payloadIsSafe(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).every(([key, item]) => !FORBIDDEN_KEY.test(key) && payloadIsSafe(item, depth + 1));
  }
  return true;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("outbox_unavailable")); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("scope", "scope", { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("outbox_unavailable"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? new Error("outbox_failed"));
      tx.onabort = () => reject(tx.error ?? new Error("outbox_failed"));
    });
  } finally {
    db.close();
  }
}

export async function listOutbox(scope: string): Promise<OutboxOp[]> {
  const rows = await run<OutboxOp[]>("readonly", (store) => store.index("scope").getAll(scope));
  return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export async function enqueueOutbox(input: { userId: string; businessId: string; kind: string; label: string; payload: Record<string, unknown>; id?: string }): Promise<OutboxOp> {
  if (!input.userId || !input.businessId) throw new Error("outbox_scope_required");
  if (!payloadIsSafe(input.payload)) throw new Error("outbox_payload_refused");
  const scope = outboxScope(input.userId, input.businessId);
  const existing = await listOutbox(scope);
  if (input.id) {
    const same = existing.find((op) => op.id === input.id);
    if (same) return same;
  }
  if (existing.length >= OUTBOX_MAX_PER_SCOPE) throw new Error("outbox_full");
  const op: OutboxOp = {
    id: input.id ?? crypto.randomUUID(),
    scope, userId: input.userId, businessId: input.businessId,
    kind: input.kind, label: input.label.slice(0, 200), payload: input.payload,
    state: "saved_locally", createdAt: Date.now(), attempts: 0, lastError: null,
  };
  await run("readwrite", (store) => store.add(op));
  return op;
}

async function put(op: OutboxOp): Promise<void> {
  await run("readwrite", (store) => store.put(op));
}

/** Removes one action; call only after the cloud confirmed it, or when the user discards a failed one. */
export async function removeOutbox(id: string): Promise<void> {
  await run("readwrite", (store) => store.delete(id));
}

const draining = new Set<string>();

/**
 * Sends waiting actions oldest first. A handler returns "committed" (removed),
 * "rejected" (kept as failed for the person to see), or throws when the cloud is
 * still unreachable, which stops the run and keeps everything that is left.
 * Failed actions are never retried automatically.
 */
export async function drainOutbox(scope: string, handlers: Record<string, OutboxHandler>): Promise<{ committed: number; rejected: number; remaining: number }> {
  if (draining.has(scope)) return { committed: 0, rejected: 0, remaining: (await listOutbox(scope)).length };
  draining.add(scope);
  let committed = 0;
  let rejected = 0;
  try {
    for (const op of await listOutbox(scope)) {
      if (op.state === "sync_failed") continue;
      const handler = handlers[op.kind];
      if (!handler) continue;
      await put({ ...op, state: "sync_pending", attempts: op.attempts + 1 });
      let result: OutboxResult;
      try {
        result = await handler(op);
      } catch (error) {
        const message = error instanceof Error ? error.message : "unreachable";
        await put({ ...op, state: "sync_pending", attempts: op.attempts + 1, lastError: message.slice(0, 200) });
        break;
      }
      if (result === "committed") { await removeOutbox(op.id); committed += 1; }
      else { await put({ ...op, state: "sync_failed", attempts: op.attempts + 1, lastError: "rejected" }); rejected += 1; }
    }
  } finally {
    draining.delete(scope);
  }
  return { committed, rejected, remaining: (await listOutbox(scope)).length };
}

/** Clears one person's queue on this device (used when they choose to discard it). */
export async function clearOutbox(scope: string): Promise<void> {
  for (const op of await listOutbox(scope)) await removeOutbox(op.id);
}
