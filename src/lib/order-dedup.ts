// Pure order de-duplication, payload fingerprinting, and interval-gap cooldown rules.
// Safe for both browser UI components and server functions (zero Node/DOM-only requirements).
// Covered by src/test/order-dedup.test.ts.

export const ORDER_PUBLIC_MIN_INTERVAL_SEC = 15;
export const ORDER_SAME_PAYLOAD_INTERVAL_SEC = 60;
export const ORDER_POS_WALKIN_INTERVAL_SEC = 4;
export const ORDER_POS_TABLE_INTERVAL_SEC = 12;
export const ORDER_POS_IDENTICAL_INTERVAL_SEC = 35;

export interface RawOrderItemLike {
  id?: string | null | undefined;
  product_id?: string | null | undefined;
  item_id?: string | null | undefined;
  qty?: number | string | null | undefined;
  quantity?: number | string | null | undefined;
  customizations?: string | null | undefined;
  specialNote?: string | null | undefined;
  special_note?: string | null | undefined;
}

export interface RecentOrderCandidate {
  id: string;
  orderNo?: string | number | null | undefined;
  createdAt: string | number;
  status?: string | null | undefined;
  mode?: string | null | undefined;
  tableKey?: string | null | undefined;
  phone?: string | null | undefined;
  actorKey?: string | null | undefined;
  actorKeys?: readonly string[] | undefined;
  itemsSignature: string;
  note?: string | null | undefined;
}

export type OrderIntervalDecision =
  | { ok: true }
  | {
      ok: false;
      reason: "duplicate_same_order" | "interval_cooldown";
      retryAfterSec: number;
      elapsedSec: number;
      matchedOrderNo?: string | number | undefined;
      message: string;
    };

/** Creates a safe opaque idempotency token for order submissions. */
export function makeOrderRequestId(prefix = "ord"): string {
  const cleanPrefix = prefix.replace(/[^a-z0-9_-]/gi, "").slice(0, 12) || "ord";
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${Date.now().toString(36)}_${rand}`;
}

export function normalizeOrderPhone(phone: string | null | undefined): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizeOrderText(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Produces a deterministic sorted signature for an order's line items regardless of input order,
 * merging duplicate lines with identical item id + customizations + special note.
 */
export function normalizeOrderItemsSignature(items: readonly RawOrderItemLike[]): string {
  const merged = new Map<string, number>();
  for (const raw of items) {
    const itemId = String(raw.id ?? raw.product_id ?? raw.item_id ?? "")
      .trim()
      .toLowerCase();
    if (!itemId) continue;
    const qtyNum = Number(raw.qty ?? raw.quantity ?? 0);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) continue;
    const qty = Math.round(qtyNum * 100) / 100;
    const custom = normalizeOrderText(raw.customizations);
    const note = normalizeOrderText(raw.specialNote ?? raw.special_note);
    const bucketKey = `${itemId}::${custom}::${note}`;
    merged.set(bucketKey, Math.round(((merged.get(bucketKey) ?? 0) + qty) * 100) / 100);
  }
  return [...merged.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, qty]) => `${key}=${qty}`)
    .join("|");
}

/** Safely parses JSONB order.items arrays stored in customer_orders or shop_orders. */
export function extractItemsSignatureFromOrderRow(itemsJson: unknown): string {
  if (!Array.isArray(itemsJson)) return "";
  const list: RawOrderItemLike[] = [];
  for (const entry of itemsJson) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    list.push({
      id: typeof rec["id"] === "string" ? rec["id"] : undefined,
      product_id: typeof rec["product_id"] === "string" ? rec["product_id"] : undefined,
      item_id: typeof rec["item_id"] === "string" ? rec["item_id"] : undefined,
      qty:
        typeof rec["qty"] === "number" || typeof rec["qty"] === "string"
          ? rec["qty"]
          : typeof rec["quantity"] === "number" || typeof rec["quantity"] === "string"
            ? rec["quantity"]
            : 0,
      customizations: typeof rec["customizations"] === "string" ? rec["customizations"] : undefined,
      specialNote: typeof rec["specialNote"] === "string" ? rec["specialNote"] : undefined,
      special_note: typeof rec["special_note"] === "string" ? rec["special_note"] : undefined,
    });
  }
  return normalizeOrderItemsSignature(list);
}

/** Builds a canonical fingerprint comparing an incoming order's items, mode/fulfilment and note. */
export function buildOrderContentKey(input: {
  mode?: string | null | undefined;
  itemsSignature: string;
  note?: string | null | undefined;
}): string {
  const mode = normalizeOrderText(input.mode || "dine_in");
  const note = normalizeOrderText(input.note);
  return `${mode}##${input.itemsSignature}##${note}`;
}

function toEpochMs(v: string | number): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Enforces both:
 * 1) Extended gap (`sameOrderIntervalSec`) before allowing an identical repeated order
 *    for the same table, customer phone, or device/actor; and
 * 2) Minimum cooldown interval gap (`minActorIntervalSec`) between consecutive orders
 *    from the same actor/phone/table so rapid taps, refreshes, or network retries never spam duplicate orders.
 */
export function evaluateOrderIntervalGap(input: {
  recentOrders: readonly RecentOrderCandidate[];
  incomingItemsSignature: string;
  incomingMode?: string | null | undefined;
  incomingNote?: string | null | undefined;
  incomingTableKey?: string | null | undefined;
  incomingPhone?: string | null | undefined;
  incomingActorKey?: string | null | undefined;
  incomingActorKeys?: readonly (string | null | undefined)[] | undefined;
  minActorIntervalSec: number;
  sameOrderIntervalSec: number;
  nowMs?: number;
}): OrderIntervalDecision {
  const nowMs = input.nowMs ?? Date.now();
  const inContent = buildOrderContentKey({
    mode: input.incomingMode,
    itemsSignature: input.incomingItemsSignature,
    note: input.incomingNote,
  });
  const inTable = normalizeOrderText(input.incomingTableKey);
  const inPhone = normalizeOrderPhone(input.incomingPhone);
  const inActorSet = new Set(
    [input.incomingActorKey, ...(input.incomingActorKeys ?? [])]
      .map((x) => normalizeOrderText(x))
      .filter(Boolean),
  );

  let latestCooldownBlock: OrderIntervalDecision | null = null;

  for (const row of input.recentOrders) {
    const status = normalizeOrderText(row.status);
    if (status === "cancelled" || status === "voided") continue;

    const createdMs = toEpochMs(row.createdAt);
    if (!createdMs || createdMs > nowMs + 5_000) continue;
    const elapsedMs = Math.max(0, nowMs - createdMs);
    const elapsedSec = Math.floor(elapsedMs / 1000);

    const rowTable = normalizeOrderText(row.tableKey);
    const rowPhone = normalizeOrderPhone(row.phone);
    const rowActorTokens = [row.actorKey, ...(row.actorKeys ?? [])]
      .map((x) => normalizeOrderText(x))
      .filter(Boolean);

    const tableMatched = Boolean(inTable && rowTable && inTable === rowTable);
    const phoneMatched = Boolean(inPhone && rowPhone && inPhone === rowPhone);
    const actorMatched = rowActorTokens.some((tok) => inActorSet.has(tok));
    const hasIncomingActorOrPhone = Boolean(inPhone || inActorSet.size > 0);
    const sameParty = tableMatched || phoneMatched || actorMatched;

    const rowContent = buildOrderContentKey({
      mode: row.mode,
      itemsSignature: row.itemsSignature,
      note: row.note,
    });
    const samePayload = Boolean(input.incomingItemsSignature) && rowContent === inContent;

    // For anonymous walk-in orders (no table/phone/actor set on either), treat same business counter
    // identical items as potential double-tap if recent within sameOrderIntervalSec
    const anonymousCounterBoth =
      !inTable &&
      !rowTable &&
      !inPhone &&
      !rowPhone &&
      inActorSet.size === 0 &&
      rowActorTokens.length === 0;

    if (samePayload && (sameParty || anonymousCounterBoth) && elapsedSec < input.sameOrderIntervalSec) {
      const retryAfterSec = Math.max(1, input.sameOrderIntervalSec - elapsedSec);
      const orderRef = row.orderNo != null && String(row.orderNo).trim() ? `Order #${row.orderNo}` : "An identical order";
      return {
        ok: false,
        reason: "duplicate_same_order",
        retryAfterSec,
        elapsedSec,
        ...(row.orderNo != null ? { matchedOrderNo: row.orderNo } : {}),
        message: `${orderRef} with the exact same items was placed ${elapsedSec === 0 ? "just now" : `${elapsedSec}s ago`}. Please wait ${retryAfterSec}s before placing the exact same order again.`,
      };
    }

    const strictActorCooldown = phoneMatched || actorMatched || (tableMatched && !hasIncomingActorOrPhone);
    if (strictActorCooldown && elapsedSec < input.minActorIntervalSec) {
      const retryAfterSec = Math.max(1, input.minActorIntervalSec - elapsedSec);
      if (!latestCooldownBlock) {
        latestCooldownBlock = {
          ok: false,
          reason: "interval_cooldown",
          retryAfterSec,
          elapsedSec,
          ...(row.orderNo != null ? { matchedOrderNo: row.orderNo } : {}),
          message: `Please wait ${retryAfterSec}s before placing another order.`,
        };
      }
    }
  }

  return latestCooldownBlock ?? { ok: true };
}

/** Client-side cooldown persistence (sessionStorage) across Back / menu re-navigation. */
const COOLDOWN_PREFIX = "rgp_order_cd_v1:";

export function saveClientOrderCooldown(
  scopeKey: string,
  seconds = ORDER_PUBLIC_MIN_INTERVAL_SEC,
  nowMs = Date.now(),
): number {
  const untilMs = nowMs + Math.max(1, seconds) * 1000;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(`${COOLDOWN_PREFIX}${scopeKey}`, String(untilMs));
    } catch {
      /* ignore private mode / storage failures */
    }
  }
  return untilMs;
}

export function readClientOrderCooldownUntil(scopeKey: string, nowMs = Date.now()): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.sessionStorage.getItem(`${COOLDOWN_PREFIX}${scopeKey}`);
    const parsed = raw ? Number(raw) : 0;
    if (Number.isFinite(parsed) && parsed > nowMs) return parsed;
    if (raw) window.sessionStorage.removeItem(`${COOLDOWN_PREFIX}${scopeKey}`);
  } catch {
    /* ignore */
  }
  return 0;
}
