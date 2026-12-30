// Server-side atomic order de-duplication, idempotency replay, KOT guard, and interval-gap enforcement.
// Protects QR/table orders (customer_orders), POS orders (createPosOrder), and Digital Shop orders (shop_orders).
import { asUntypedDb } from "./untyped-db";
import { cacheGet, cacheSet, getRedis, redisConfigured } from "./redis.server";
import {
  evaluateOrderIntervalGap,
  extractItemsSignatureFromOrderRow,
  normalizeOrderItemsSignature,
  normalizeOrderPhone,
  type RawOrderItemLike,
  type RecentOrderCandidate,
} from "./order-dedup";

const PREFIX = (process.env["REDIS_KEY_PREFIX"] ?? "rgp:").trim();
const MAX_MEM_ENTRIES = 2000;

const inFlightIdemPromises = new Map<string, Promise<unknown>>();
const inFlightPayloadLocks = new Set<string>();
const memIdemCache = new Map<string, { expiresAt: number; value: unknown }>();
const memActorRecent = new Map<string, { expiresAt: number; candidate: RecentOrderCandidate }>();

function pruneMap<V extends { expiresAt: number }>(map: Map<string, V>) {
  const now = Date.now();
  for (const [k, v] of map) {
    if (v.expiresAt <= now) map.delete(k);
  }
  while (map.size > MAX_MEM_ENTRIES) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

export async function getCachedIdempotentOrder<T>(
  scope: "qr" | "shop" | "pos",
  businessId: string,
  idempotencyKey: string | null | undefined,
): Promise<T | null> {
  const cleanKey = (idempotencyKey ?? "").trim();
  if (!cleanKey) return null;
  const fullKey = `ord:idem:${scope}:${businessId}:${cleanKey}`;
  const mem = memIdemCache.get(fullKey);
  if (mem) {
    if (mem.expiresAt > Date.now()) return mem.value as T;
    memIdemCache.delete(fullKey);
  }
  const fromRedis = await cacheGet<T>(fullKey);
  if (fromRedis != null) {
    memIdemCache.set(fullKey, { expiresAt: Date.now() + 600_000, value: fromRedis });
    pruneMap(memIdemCache);
    return fromRedis;
  }
  return null;
}

export async function setCachedIdempotentOrder<T>(
  scope: "qr" | "shop" | "pos",
  businessId: string,
  idempotencyKey: string | null | undefined,
  value: T,
  ttlSeconds = 600,
): Promise<void> {
  const cleanKey = (idempotencyKey ?? "").trim();
  if (!cleanKey) return;
  const fullKey = `ord:idem:${scope}:${businessId}:${cleanKey}`;
  memIdemCache.set(fullKey, { expiresAt: Date.now() + ttlSeconds * 1000, value });
  pruneMap(memIdemCache);
  await cacheSet(fullKey, value, ttlSeconds);
}

async function tryAcquireDistributedLock(lockKey: string, ttlSeconds: number): Promise<boolean> {
  if (!redisConfigured()) return true;
  const r = getRedis();
  if (!r) return true;
  try {
    if (r.status === "wait") await r.connect();
    const res = await r.set(`${PREFIX}ord:lock:${lockKey}`, "1", "EX", Math.max(2, ttlSeconds), "NX");
    return res === "OK";
  } catch {
    // Fail open to memory lock + DB check if Redis transiently blips
    return true;
  }
}

async function releaseDistributedLock(lockKey: string): Promise<void> {
  if (!redisConfigured()) return;
  const r = getRedis();
  if (!r) return;
  try {
    if (r.status === "wait") await r.connect();
    await r.del(`${PREFIX}ord:lock:${lockKey}`);
  } catch {
    // Ignore non-fatal lock cleanup failure
  }
}

/**
 * Serializes concurrent clicks carrying the same `idempotencyKey` onto one execution,
 * and rejects simultaneous duplicate-payload races without an idempotency hit.
 */
export async function withOrderSubmissionLock<T>(
  opts: {
    scope: "qr" | "shop" | "pos";
    businessId: string;
    idempotencyKey?: string | null | undefined;
    payloadLockKey: string;
  },
  work: () => Promise<T>,
  onConcurrentReplay?: (firstResult: T) => T,
): Promise<T> {
  const cleanIdem = (opts.idempotencyKey ?? "").trim();
  const idemFullKey = cleanIdem ? `${opts.scope}:${opts.businessId}:${cleanIdem}` : "";
  if (idemFullKey) {
    const existingPromise = inFlightIdemPromises.get(idemFullKey);
    if (existingPromise) {
      const firstResult = (await existingPromise) as T;
      return onConcurrentReplay ? onConcurrentReplay(firstResult) : firstResult;
    }
  }

  const pKey = `${opts.scope}:${opts.businessId}:${opts.payloadLockKey}`;
  if (inFlightPayloadLocks.has(pKey)) {
    throw new Error("An identical order is already being processed. Please wait a moment.");
  }

  const distributedAcquired = await tryAcquireDistributedLock(pKey, 6);
  if (!distributedAcquired) {
    throw new Error("An identical order is already being processed. Please wait a moment.");
  }

  inFlightPayloadLocks.add(pKey);
  const runPromise = (async () => {
    try {
      return await work();
    } finally {
      inFlightPayloadLocks.delete(pKey);
      if (idemFullKey) inFlightIdemPromises.delete(idemFullKey);
      await releaseDistributedLock(pKey);
    }
  })();

  if (idemFullKey) {
    inFlightIdemPromises.set(idemFullKey, runPromise);
  }
  return runPromise;
}

export async function recordRecentActorOrder(
  scope: "qr" | "shop" | "pos",
  businessId: string,
  actorKeys: readonly (string | null | undefined)[],
  candidate: RecentOrderCandidate,
  ttlSeconds = 120,
): Promise<void> {
  const cleanKeys = [...new Set(actorKeys.map((k) => (k ?? "").trim()).filter(Boolean))];
  if (cleanKeys.length === 0) return;
  const expiresAt = Date.now() + ttlSeconds * 1000;
  await Promise.all(
    cleanKeys.map(async (ak) => {
      const key = `ord:actor:${scope}:${businessId}:${ak}`;
      memActorRecent.set(key, { expiresAt, candidate });
      await cacheSet(key, candidate, ttlSeconds);
    }),
  );
  pruneMap(memActorRecent);
}

async function readRecentActorOrders(
  scope: "qr" | "shop" | "pos",
  businessId: string,
  actorKeys: readonly (string | null | undefined)[],
): Promise<RecentOrderCandidate[]> {
  const cleanKeys = [...new Set(actorKeys.map((k) => (k ?? "").trim()).filter(Boolean))];
  if (cleanKeys.length === 0) return [];
  const results: RecentOrderCandidate[] = [];
  const seenIds = new Set<string>();
  const now = Date.now();
  await Promise.all(
    cleanKeys.map(async (ak) => {
      const key = `ord:actor:${scope}:${businessId}:${ak}`;
      const mem = memActorRecent.get(key);
      let cand: RecentOrderCandidate | null = null;
      if (mem && mem.expiresAt > now) {
        cand = mem.candidate;
      } else {
        if (mem) memActorRecent.delete(key);
        cand = await cacheGet<RecentOrderCandidate>(key);
        if (cand) memActorRecent.set(key, { expiresAt: now + 90_000, candidate: cand });
      }
      if (cand && !seenIds.has(cand.id)) {
        seenIds.add(cand.id);
        results.push(cand);
      }
    }),
  );
  return results;
}

export async function resolvePublicCustomerOrderByIdem(
  businessId: string,
  idempotencyKey: string | null | undefined,
): Promise<{
  id: string;
  order_no: number;
  subtotal: number;
  tax_total: number;
  service_charge: number;
  grand_total: number;
  payment_status: string;
  table_label: string;
  created_at: string;
} | null> {
  const cleanKey = (idempotencyKey ?? "").trim();
  if (!cleanKey) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  const res = await db
    .from<{
      id: string;
      order_no: number;
      subtotal?: number | null;
      tax_total?: number | null;
      service_charge?: number | null;
      grand_total?: number | null;
      payment_status?: string | null;
      table_label?: string | null;
      created_at?: string | null;
    }>("customer_orders")
    .select("id, order_no, subtotal, tax_total, service_charge, grand_total, payment_status, table_label, created_at")
    .eq("business_id", businessId)
    .eq("idempotency_key", cleanKey)
    .maybeSingle();
  if (res.error || !res.data) return null;
  return {
    id: res.data.id,
    order_no: res.data.order_no,
    subtotal: Number(res.data.subtotal ?? 0),
    tax_total: Number(res.data.tax_total ?? 0),
    service_charge: Number(res.data.service_charge ?? 0),
    grand_total: Number(res.data.grand_total ?? res.data.subtotal ?? 0),
    payment_status: res.data.payment_status ?? "unpaid",
    table_label: res.data.table_label ?? "",
    created_at: res.data.created_at ?? new Date().toISOString(),
  };
}

/**
 * Checks recent rows in `customer_orders` (plus in-memory/Redis visitor records) and throws
 * a human-readable interval cooldown or duplicate-order error if within gap limits.
 */
export async function assertCustomerOrderIntervalGap(input: {
  scope: "qr" | "pos";
  businessId: string;
  items: readonly RawOrderItemLike[];
  mode: string;
  note?: string | null | undefined;
  tableId?: string | null | undefined;
  tableTokenOrLabel?: string | null | undefined;
  phone?: string | null | undefined;
  actorKeys?: readonly (string | null | undefined)[] | undefined;
  minActorIntervalSec: number;
  sameOrderIntervalSec: number;
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  const lookbackSec = Math.max(input.minActorIntervalSec, input.sameOrderIntervalSec) + 5;
  const sinceIso = new Date(Date.now() - lookbackSec * 1000).toISOString();

  const [dbRes, actorCands] = await Promise.all([
    db
      .from<{
        id: string;
        order_no: number;
        created_at: string;
        status: string;
        mode?: string | null;
        order_type?: string | null;
        table_id?: string | null;
        table_label?: string | null;
        customer_id?: string | null;
        customer_phone?: string | null;
        note?: string | null;
        items?: unknown;
      }>("customer_orders")
      .select("id, order_no, created_at, status, mode, order_type, table_id, table_label, customer_id, customer_phone, note, items")
      .eq("business_id", input.businessId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(25),
    readRecentActorOrders(input.scope, input.businessId, input.actorKeys ?? []),
  ]);

  const byId = new Map<string, RecentOrderCandidate>();
  for (const cand of actorCands) {
    byId.set(cand.id, cand);
  }
  if (!dbRes.error && dbRes.data) {
    for (const row of dbRes.data) {
      const existing = byId.get(row.id);
      const tableKey = (row.table_id || row.table_label || existing?.tableKey || "").trim();
      byId.set(row.id, {
        id: row.id,
        orderNo: row.order_no,
        createdAt: row.created_at,
        status: row.status,
        mode: row.order_type || row.mode || "dine_in",
        tableKey,
        phone: row.customer_phone ?? existing?.phone ?? "",
        actorKey: row.customer_id ? `cust:${row.customer_id}` : existing?.actorKey ?? "",
        ...(existing?.actorKeys ? { actorKeys: existing.actorKeys } : {}),
        itemsSignature: extractItemsSignatureFromOrderRow(row.items) || existing?.itemsSignature || "",
        note: row.note ?? existing?.note ?? "",
      });
    }
  }

  const incomingItemsSignature = normalizeOrderItemsSignature(input.items);
  const decision = evaluateOrderIntervalGap({
    recentOrders: [...byId.values()],
    incomingItemsSignature,
    incomingMode: input.mode,
    incomingNote: input.note,
    incomingTableKey: input.tableId || input.tableTokenOrLabel || "",
    incomingPhone: input.phone,
    incomingActorKeys: input.actorKeys,
    minActorIntervalSec: input.minActorIntervalSec,
    sameOrderIntervalSec: input.sameOrderIntervalSec,
  });
  if (!decision.ok) {
    throw new Error(decision.message);
  }
}

/**
 * Checks recent rows in `shop_orders` (plus in-memory/Redis visitor records) and throws
 * a human-readable interval cooldown or duplicate-order error if within gap limits.
 */
export async function assertShopOrderIntervalGap(input: {
  businessId: string;
  items: readonly RawOrderItemLike[];
  fulfilment: string;
  notes?: string | null | undefined;
  phone?: string | null | undefined;
  email?: string | null | undefined;
  actorKeys?: readonly (string | null | undefined)[] | undefined;
  minActorIntervalSec: number;
  sameOrderIntervalSec: number;
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const lookbackSec = Math.max(input.minActorIntervalSec, input.sameOrderIntervalSec) + 5;
  const sinceIso = new Date(Date.now() - lookbackSec * 1000).toISOString();

  const [dbRes, actorCands] = await Promise.all([
    supabaseAdmin
      .from("shop_orders")
      .select("id, number, created_at, status, fulfilment, phone, email, notes, items")
      .eq("business_id", input.businessId)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(25),
    readRecentActorOrders("shop", input.businessId, input.actorKeys ?? []),
  ]);

  const byId = new Map<string, RecentOrderCandidate>();
  for (const cand of actorCands) {
    byId.set(cand.id, cand);
  }
  if (!dbRes.error && dbRes.data) {
    for (const row of dbRes.data) {
      const existing = byId.get(row.id);
      const emailKey = (row.email ?? "").trim().toLowerCase();
      byId.set(row.id, {
        id: row.id,
        orderNo: row.number,
        createdAt: row.created_at,
        status: row.status,
        mode: row.fulfilment,
        phone: row.phone,
        actorKey: existing?.actorKey || (emailKey ? `email:${emailKey}` : ""),
        ...(existing?.actorKeys ? { actorKeys: existing.actorKeys } : {}),
        itemsSignature: extractItemsSignatureFromOrderRow(row.items) || existing?.itemsSignature || "",
        note: row.notes,
      });
    }
  }

  const incomingItemsSignature = normalizeOrderItemsSignature(input.items);
  const cleanEmail = (input.email ?? "").trim().toLowerCase();
  const incomingActorKeys = [
    ...(input.actorKeys ?? []),
    ...(cleanEmail ? [`email:${cleanEmail}`] : []),
  ];
  const decision = evaluateOrderIntervalGap({
    recentOrders: [...byId.values()],
    incomingItemsSignature,
    incomingMode: input.fulfilment,
    incomingNote: input.notes,
    incomingPhone: normalizeOrderPhone(input.phone),
    incomingActorKeys,
    minActorIntervalSec: input.minActorIntervalSec,
    sameOrderIntervalSec: input.sameOrderIntervalSec,
  });
  if (!decision.ok) {
    throw new Error(decision.message);
  }
}

/** Prevents duplicate KOT/BOT creation if an order retry or replay reaches ticket routing. */
export async function orderAlreadyHasKotTickets(
  businessId: string,
  orderId: string,
): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  const { data, error } = await db
    .from<{ id: string }>("kot_tickets")
    .select("id")
    .eq("business_id", businessId)
    .eq("order_id", orderId)
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}
