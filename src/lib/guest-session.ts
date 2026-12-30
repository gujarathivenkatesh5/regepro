// Temporary, login-free Customer Account stored strictly per business in
// browser cache (window.localStorage) + HTTP cookie (document.cookie).
// Zero authentication, zero passwords, safe SSR guards, and pure bill calculation helpers.

export const GUEST_CACHE_PREFIX = "rgp_guest_v1:";
export const GUEST_COOKIE_PREFIX = "rgp_guest_";
export const GUEST_COOKIE_MAX_AGE_SECONDS = 604_800; // 7 days
export const MAX_GUEST_ORDERS = 15;
export const MAX_COOKIE_VALUE_BYTES = 3000;

export interface GuestTrackedOrderRef {
  orderId: string;
  orderToken: string;
  placedAt: string;
  tableLabel?: string;
}

export interface GuestVisitSession {
  guestId: string;
  businessId: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  tableToken: string | null;
  orders: GuestTrackedOrderRef[];
  updatedAt: string;
}

export interface GuestProfilePatch {
  customerName?: string | undefined;
  customerPhone?: string | undefined;
  customerAddress?: string | undefined;
  tableToken?: string | null | undefined;
}

export interface GuestOrderItem {
  id?: string | undefined;
  name: string;
  qty: number;
  price: number;
  diet?: string | undefined;
  customizations?: string | undefined;
  specialNote?: string | undefined;
}

export interface GuestKitchenStage {
  ticket_no: string;
  station_name: string;
  ticket_kind: "kot" | "bot";
  status: string;
}

export interface GuestBillOrderRow {
  id: string;
  order_no: number;
  status: string;
  payment_status: string;
  subtotal: number;
  discount?: number | undefined;
  service_charge?: number | undefined;
  tax_total: number;
  grand_total: number;
  paid_amount?: number | undefined;
  balance_due?: number | undefined;
  items: GuestOrderItem[];
  created_at: string;
  mode: string;
  table_label: string;
  notes?: string | undefined;
  token: string;
  table_status?: string | null | undefined;
  kitchen_stages?: GuestKitchenStage[] | undefined;
}

export interface GuestApplicableBillSummary {
  applicableOrders: GuestBillOrderRow[];
  settledOrders: GuestBillOrderRow[];
  cancelledOrders: GuestBillOrderRow[];
  activeInProgressCount: number;
  completedUnpaidCount: number;
  applicableSubtotal: number;
  applicableDiscount: number;
  applicableServiceCharge: number;
  applicableTax: number;
  applicableTotal: number;
  paidTotal: number;
}

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function safeBusinessCookieSuffix(businessId: string): string {
  return businessId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
}

export function guestCacheKey(businessId: string): string {
  return `${GUEST_CACHE_PREFIX}${businessId.trim()}`;
}

export function guestCookieName(businessId: string): string {
  return `${GUEST_COOKIE_PREFIX}${safeBusinessCookieSuffix(businessId)}`;
}

export function generateGuestId(): string {
  const len = 6;
  const bytes = new Uint8Array(len);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = "";
  for (let i = 0; i < len; i++) {
    suffix += GUEST_ID_CHARS[(bytes[i] ?? 0) % GUEST_ID_CHARS.length];
  }
  return `GST-${suffix}`;
}

function cleanOrderRef(raw: unknown): GuestTrackedOrderRef | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const orderId = typeof obj["orderId"] === "string" ? obj["orderId"].trim() : "";
  const orderToken = typeof obj["orderToken"] === "string" ? obj["orderToken"].trim() : "";
  const placedAt = typeof obj["placedAt"] === "string" ? obj["placedAt"].trim() : "";
  const tableLabel = typeof obj["tableLabel"] === "string" ? obj["tableLabel"].trim().slice(0, 40) : "";
  if (!UUID_LIKE_RE.test(orderId) || orderToken.length < 10 || orderToken.length > 200) {
    return null;
  }
  const ref: GuestTrackedOrderRef = {
    orderId,
    orderToken,
    placedAt: placedAt || new Date().toISOString(),
  };
  if (tableLabel) ref.tableLabel = tableLabel;
  return ref;
}

function cleanCompactOrderRef(raw: unknown): GuestTrackedOrderRef | null {
  if (!Array.isArray(raw)) return cleanOrderRef(raw);
  const orderId = typeof raw[0] === "string" ? raw[0].trim() : "";
  const orderToken = typeof raw[1] === "string" ? raw[1].trim() : "";
  const placedAt = typeof raw[2] === "string" ? raw[2].trim() : "";
  const tableLabel = typeof raw[3] === "string" ? raw[3].trim().slice(0, 40) : "";
  if (!UUID_LIKE_RE.test(orderId) || orderToken.length < 10 || orderToken.length > 200) {
    return null;
  }
  const ref: GuestTrackedOrderRef = {
    orderId,
    orderToken,
    placedAt: placedAt || new Date().toISOString(),
  };
  if (tableLabel) ref.tableLabel = tableLabel;
  return ref;
}

function dedupeAndCapOrders(orders: GuestTrackedOrderRef[]): GuestTrackedOrderRef[] {
  const seen = new Set<string>();
  const out: GuestTrackedOrderRef[] = [];
  for (const ref of orders) {
    if (seen.has(ref.orderId)) continue;
    seen.add(ref.orderId);
    out.push(ref);
    if (out.length >= MAX_GUEST_ORDERS) break;
  }
  return out;
}

export function parseGuestSession(
  raw: string | null | undefined,
  expectedBusinessId?: string,
): GuestVisitSession | null {
  if (!raw || typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  // Support both readable localStorage format and compact cookie format.
  const isCompact = obj["v"] === 1 && typeof obj["g"] === "string";
  const guestId = isCompact
    ? String(obj["g"] ?? "").trim()
    : typeof obj["guestId"] === "string"
      ? obj["guestId"].trim()
      : "";
  const businessId = isCompact
    ? String(obj["b"] ?? "").trim()
    : typeof obj["businessId"] === "string"
      ? obj["businessId"].trim()
      : "";

  if (!guestId || !businessId) return null;
  if (expectedBusinessId && businessId !== expectedBusinessId.trim()) return null;

  const customerName = (
    isCompact
      ? typeof obj["n"] === "string"
        ? obj["n"]
        : ""
      : typeof obj["customerName"] === "string"
        ? obj["customerName"]
        : ""
  )
    .trim()
    .slice(0, 80);

  const customerPhone = (
    isCompact
      ? typeof obj["p"] === "string"
        ? obj["p"]
        : ""
      : typeof obj["customerPhone"] === "string"
        ? obj["customerPhone"]
        : ""
  )
    .trim()
    .slice(0, 20);

  const customerAddress = (
    isCompact
      ? typeof obj["a"] === "string"
        ? obj["a"]
        : ""
      : typeof obj["customerAddress"] === "string"
        ? obj["customerAddress"]
        : ""
  )
    .trim()
    .slice(0, 300);

  const rawTable = isCompact ? obj["t"] : obj["tableToken"];
  const tableToken =
    typeof rawTable === "string" && rawTable.trim().length > 0 ? rawTable.trim().slice(0, 40) : null;

  const updatedAtRaw = isCompact ? obj["u"] : obj["updatedAt"];
  const updatedAt =
    typeof updatedAtRaw === "string" && updatedAtRaw.trim()
      ? updatedAtRaw.trim()
      : new Date().toISOString();

  const rawOrders = isCompact ? obj["o"] : obj["orders"];
  const cleanedOrders: GuestTrackedOrderRef[] = [];
  if (Array.isArray(rawOrders)) {
    for (const item of rawOrders) {
      const cleaned = isCompact ? cleanCompactOrderRef(item) : cleanOrderRef(item);
      if (cleaned) cleanedOrders.push(cleaned);
    }
  }

  const session: GuestVisitSession = {
    guestId: guestId.slice(0, 32),
    businessId,
    customerName,
    customerPhone,
    tableToken,
    orders: dedupeAndCapOrders(cleanedOrders),
    updatedAt,
  };
  if (customerAddress) session.customerAddress = customerAddress;
  return session;
}

function buildCompactCookiePayload(session: GuestVisitSession): string {
  const compact: Record<string, unknown> = {
    v: 1,
    g: session.guestId,
    b: session.businessId,
    n: session.customerName,
    p: session.customerPhone,
    t: session.tableToken,
    u: session.updatedAt,
    o: session.orders.map((ord) =>
      ord.tableLabel
        ? [ord.orderId, ord.orderToken, ord.placedAt, ord.tableLabel]
        : [ord.orderId, ord.orderToken, ord.placedAt],
    ),
  };
  if (session.customerAddress) {
    compact["a"] = session.customerAddress;
  }
  return JSON.stringify(compact);
}

/**
 * Serializes and URI-encodes the session for HTTP cookie storage, strictly capped at
 * 15 orders and <= 3000 encoded bytes so cookies never overflow browser limits.
 */
export function serializeGuestSessionCookie(session: GuestVisitSession): string {
  let orders = dedupeAndCapOrders(session.orders);
  let address = session.customerAddress ?? "";

  let encoded = encodeURIComponent(
    buildCompactCookiePayload({
      ...session,
      ...(address ? { customerAddress: address } : {}),
      orders,
    }),
  );

  while (encoded.length > MAX_COOKIE_VALUE_BYTES && orders.length > 0) {
    orders = orders.slice(0, orders.length - 1);
    encoded = encodeURIComponent(
      buildCompactCookiePayload({
        ...session,
        ...(address ? { customerAddress: address } : {}),
        orders,
      }),
    );
  }

  if (encoded.length > MAX_COOKIE_VALUE_BYTES && address.length > 0) {
    address = address.slice(0, 120);
    encoded = encodeURIComponent(
      buildCompactCookiePayload({
        ...session,
        ...(address ? { customerAddress: address } : {}),
        orders,
      }),
    );
  }

  while (encoded.length > MAX_COOKIE_VALUE_BYTES && address.length > 0) {
    address = address.slice(0, Math.max(0, address.length - 30));
    encoded = encodeURIComponent(
      buildCompactCookiePayload({
        ...session,
        ...(address ? { customerAddress: address } : {}),
        orders,
      }),
    );
  }

  return encoded;
}

function readLocalCache(businessId: string): GuestVisitSession | null {
  if (!isBrowser()) return null;
  try {
    const ls = window.localStorage;
    if (!ls || typeof ls.getItem !== "function") return null;
    const raw = ls.getItem(guestCacheKey(businessId));
    return parseGuestSession(raw, businessId);
  } catch {
    return null;
  }
}

function writeLocalCache(session: GuestVisitSession): void {
  if (!isBrowser()) return;
  try {
    const ls = window.localStorage;
    if (!ls || typeof ls.setItem !== "function") return;
    ls.setItem(guestCacheKey(session.businessId), JSON.stringify(session));
  } catch {
    // Ignore storage quota or private-mode localStorage errors; cookie remains written.
  }
}

function removeLocalCache(businessId: string): void {
  if (!isBrowser()) return;
  try {
    const ls = window.localStorage;
    if (!ls || typeof ls.removeItem !== "function") return;
    ls.removeItem(guestCacheKey(businessId));
  } catch {
    // Ignore private-mode localStorage errors.
  }
}

function cookieSecurityAttr(): string {
  if (typeof location !== "undefined" && location.protocol === "https:") {
    return "; Secure";
  }
  return "";
}

function readCookieSession(businessId: string): GuestVisitSession | null {
  if (!isBrowser()) return null;
  try {
    const name = guestCookieName(businessId);
    const prefix = `${name}=`;
    const parts = document.cookie ? document.cookie.split(";") : [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) continue;
      const decoded = decodeURIComponent(trimmed.slice(prefix.length));
      const parsed = parseGuestSession(decoded, businessId);
      if (parsed) return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCookieSession(session: GuestVisitSession): void {
  if (!isBrowser()) return;
  try {
    const name = guestCookieName(session.businessId);
    const encoded = serializeGuestSessionCookie(session);
    document.cookie = `${name}=${encoded}; Path=/; Max-Age=${GUEST_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${cookieSecurityAttr()}`;
  } catch {
    // Ignore cookie errors in restricted contexts.
  }
}

function expireCookieSession(businessId: string): void {
  if (!isBrowser()) return;
  try {
    const name = guestCookieName(businessId);
    document.cookie = `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${cookieSecurityAttr()}`;
  } catch {
    // Ignore cookie errors in restricted contexts.
  }
}

function persistSession(session: GuestVisitSession): GuestVisitSession {
  const normalized: GuestVisitSession = {
    guestId: session.guestId,
    businessId: session.businessId,
    customerName: session.customerName.trim().slice(0, 80),
    customerPhone: session.customerPhone.trim().slice(0, 20),
    tableToken: session.tableToken ? session.tableToken.trim().slice(0, 40) : null,
    orders: dedupeAndCapOrders(session.orders),
    updatedAt: session.updatedAt || new Date().toISOString(),
  };
  const addr = session.customerAddress?.trim().slice(0, 300);
  if (addr) normalized.customerAddress = addr;
  writeLocalCache(normalized);
  writeCookieSession(normalized);
  return normalized;
}

/**
 * Sync read strategy: reads browser cache (localStorage) first; if missing or empty,
 * hydrates from the business-scoped HTTP cookie and writes back to cache.
 */
export function readGuestSession(businessId: string): GuestVisitSession | null {
  const cleanId = businessId.trim();
  if (!cleanId || !isBrowser()) return null;

  const cached = readLocalCache(cleanId);
  if (cached) return cached;

  const fromCookie = readCookieSession(cleanId);
  if (fromCookie) {
    writeLocalCache(fromCookie);
    return fromCookie;
  }
  return null;
}

export function getOrCreateGuestSession(
  businessId: string,
  opts?: { tableToken?: string | null | undefined },
): GuestVisitSession {
  const cleanId = businessId.trim();
  const nextTableToken =
    typeof opts?.tableToken === "string" && opts.tableToken.trim().length > 0
      ? opts.tableToken.trim().slice(0, 40)
      : opts?.tableToken === null
        ? null
        : undefined;

  if (!isBrowser() || !cleanId) {
    return {
      guestId: generateGuestId(),
      businessId: cleanId,
      customerName: "",
      customerPhone: "",
      tableToken: nextTableToken ?? null,
      orders: [],
      updatedAt: new Date().toISOString(),
    };
  }

  const existing = readGuestSession(cleanId);
  if (existing) {
    if (nextTableToken !== undefined && nextTableToken !== null && nextTableToken !== existing.tableToken) {
      return persistSession({
        ...existing,
        tableToken: nextTableToken,
        updatedAt: new Date().toISOString(),
      });
    }
    return existing;
  }

  return persistSession({
    guestId: generateGuestId(),
    businessId: cleanId,
    customerName: "",
    customerPhone: "",
    tableToken: nextTableToken ?? null,
    orders: [],
    updatedAt: new Date().toISOString(),
  });
}

function applyProfilePatch(
  session: GuestVisitSession,
  patch?: GuestProfilePatch,
  opts?: { preserveNonEmptyOnBlank?: boolean },
): GuestVisitSession {
  if (!patch) return session;
  const preserve = opts?.preserveNonEmptyOnBlank === true;

  let customerName = session.customerName;
  if (patch.customerName !== undefined) {
    const trimmed = patch.customerName.trim().slice(0, 80);
    if (!preserve || trimmed.length > 0) customerName = trimmed;
  }

  let customerPhone = session.customerPhone;
  if (patch.customerPhone !== undefined) {
    const trimmed = patch.customerPhone.trim().slice(0, 20);
    if (!preserve || trimmed.length > 0) customerPhone = trimmed;
  }

  let customerAddress = session.customerAddress;
  if (patch.customerAddress !== undefined) {
    const trimmed = patch.customerAddress.trim().slice(0, 300);
    if (!preserve || trimmed.length > 0) {
      customerAddress = trimmed || undefined;
    }
  }

  let tableToken = session.tableToken;
  if (patch.tableToken !== undefined) {
    const cleanTbl = patch.tableToken ? patch.tableToken.trim().slice(0, 40) : null;
    if (!preserve || cleanTbl) {
      tableToken = cleanTbl;
    }
  }

  const updated: GuestVisitSession = {
    ...session,
    customerName,
    customerPhone,
    tableToken,
    updatedAt: new Date().toISOString(),
  };
  if (customerAddress) updated.customerAddress = customerAddress;
  else delete updated.customerAddress;
  return updated;
}

export function updateGuestProfile(businessId: string, patch: GuestProfilePatch): GuestVisitSession {
  const base = getOrCreateGuestSession(businessId);
  const next = applyProfilePatch(base, patch, { preserveNonEmptyOnBlank: false });
  return persistSession(next);
}

export function recordGuestOrder(
  businessId: string,
  ref: GuestTrackedOrderRef,
  profilePatch?: GuestProfilePatch,
): GuestVisitSession {
  const base = getOrCreateGuestSession(businessId);
  const cleanedRef = cleanOrderRef(ref);
  if (!cleanedRef) return base;

  const mergedOrders = dedupeAndCapOrders([
    cleanedRef,
    ...base.orders.filter((o) => o.orderId !== cleanedRef.orderId),
  ]);

  const withProfile = applyProfilePatch(base, profilePatch, { preserveNonEmptyOnBlank: true });
  return persistSession({
    ...withProfile,
    orders: mergedOrders,
    updatedAt: new Date().toISOString(),
  });
}

export function removeGuestOrder(businessId: string, orderId: string): GuestVisitSession | null {
  const existing = readGuestSession(businessId);
  if (!existing) return null;
  const nextOrders = existing.orders.filter((o) => o.orderId !== orderId);
  return persistSession({
    ...existing,
    orders: nextOrders,
    updatedAt: new Date().toISOString(),
  });
}

export function clearGuestSession(businessId: string): void {
  const cleanId = businessId.trim();
  if (!cleanId || !isBrowser()) return;
  removeLocalCache(cleanId);
  expireCookieSession(cleanId);
}

function effectiveOrderGrandTotal(order: GuestBillOrderRow): number {
  const rawGrand = Number(order.grand_total ?? 0);
  const subtotal = Math.max(0, Number(order.subtotal ?? 0));
  const tax = Math.max(0, Number(order.tax_total ?? 0));
  const service = Math.max(0, Number(order.service_charge ?? 0));
  const discount = Math.max(0, Number(order.discount ?? 0));
  if (rawGrand > 0) return round2(rawGrand);
  if (discount > 0) return 0;
  return round2(subtotal + tax + service);
}

function orderBalanceDue(order: GuestBillOrderRow): number {
  if (typeof order.balance_due === "number" && Number.isFinite(order.balance_due)) {
    return round2(Math.max(0, order.balance_due));
  }
  const grand = effectiveOrderGrandTotal(order);
  if (typeof order.paid_amount === "number" && Number.isFinite(order.paid_amount) && order.paid_amount > 0) {
    return round2(Math.max(0, grand - order.paid_amount));
  }
  return grand;
}

/**
 * Separates guest orders into applicable payable orders vs settled/cancelled orders.
 * Strictly excludes cancelled, paid, refunded, and voided orders from payable totals.
 */
export function summarizeApplicableGuestBill(
  orders: readonly GuestBillOrderRow[],
): GuestApplicableBillSummary {
  const applicableOrders: GuestBillOrderRow[] = [];
  const settledOrders: GuestBillOrderRow[] = [];
  const cancelledOrders: GuestBillOrderRow[] = [];

  let applicableSubtotal = 0;
  let applicableDiscount = 0;
  let applicableServiceCharge = 0;
  let applicableTax = 0;
  let applicableTotal = 0;
  let paidTotal = 0;

  for (const order of orders) {
    const status = (order.status || "").toLowerCase();
    const payStatus = (order.payment_status || "unpaid").toLowerCase();

    if (status === "cancelled") {
      cancelledOrders.push(order);
      continue;
    }

    if (payStatus === "paid" || payStatus === "refunded" || payStatus === "voided") {
      settledOrders.push(order);
      if (payStatus === "paid") {
        paidTotal += effectiveOrderGrandTotal(order);
      }
      continue;
    }

    applicableOrders.push(order);
    applicableSubtotal += Math.max(0, Number(order.subtotal ?? 0));
    applicableDiscount += Math.max(0, Number(order.discount ?? 0));
    applicableServiceCharge += Math.max(0, Number(order.service_charge ?? 0));
    applicableTax += Math.max(0, Number(order.tax_total ?? 0));
    applicableTotal += orderBalanceDue(order);
  }

  const activeInProgressCount = applicableOrders.filter(
    (o) => (o.status || "").toLowerCase() !== "completed",
  ).length;
  const completedUnpaidCount = applicableOrders.length - activeInProgressCount;

  return {
    applicableOrders,
    settledOrders,
    cancelledOrders,
    activeInProgressCount,
    completedUnpaidCount,
    applicableSubtotal: round2(applicableSubtotal),
    applicableDiscount: round2(applicableDiscount),
    applicableServiceCharge: round2(applicableServiceCharge),
    applicableTax: round2(applicableTax),
    applicableTotal: round2(applicableTotal),
    paidTotal: round2(paidTotal),
  };
}

// Separate shop-order tracker cache (localStorage per business) so online store
// guests can reopen order status & review links without bloating dining cookies.
export const SHOP_GUEST_CACHE_PREFIX = "rgp_shop_orders_v1:";

export function readGuestShopOrders(businessId: string): GuestTrackedOrderRef[] {
  const cleanId = businessId.trim();
  if (!cleanId || !isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(`${SHOP_GUEST_CACHE_PREFIX}${cleanId}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cleaned: GuestTrackedOrderRef[] = [];
    for (const item of parsed) {
      const ref = cleanOrderRef(item);
      if (ref) cleaned.push(ref);
    }
    return dedupeAndCapOrders(cleaned);
  } catch {
    return [];
  }
}

export function recordGuestShopOrder(
  businessId: string,
  order: GuestTrackedOrderRef,
): GuestTrackedOrderRef[] {
  const cleanId = businessId.trim();
  const valid = cleanOrderRef(order);
  if (!cleanId || !valid || !isBrowser()) return readGuestShopOrders(cleanId);
  const existing = readGuestShopOrders(cleanId);
  const next = dedupeAndCapOrders([valid, ...existing]);
  try {
    window.localStorage.setItem(`${SHOP_GUEST_CACHE_PREFIX}${cleanId}`, JSON.stringify(next));
  } catch {
    // Storage full or unavailable
  }
  return next;
}

export function clearGuestShopOrders(businessId: string): void {
  const cleanId = businessId.trim();
  if (!cleanId || !isBrowser()) return;
  try {
    window.localStorage.removeItem(`${SHOP_GUEST_CACHE_PREFIX}${cleanId}`);
  } catch {
    // Ignore storage errors
  }
}
