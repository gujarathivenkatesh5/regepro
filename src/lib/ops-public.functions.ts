import { BUSINESS_ID_RE } from "@/lib/business-id";
// Customer-facing booking, queue, support and shop actions. Everything goes through
// security-definer database functions with the publishable key, so visitors only ever see
// what those functions choose to return (free/busy times, token numbers, their own ticket).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { sanitizePublicQuoteItems, type MultiSessionQuoteItem } from "./multi-session-quote";
import { countryLocale } from "./world-locale";

const bid = z.string().regex(BUSINESS_ID_RE, "Invalid business");
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const sb = createPublicClient() as unknown as Rpc;
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message.replace(/^.*?ERROR:\s*/, ""));
  return data as T;
}

export type BookingPage = {
  name: string; timezone: string; currency: string; slot_minutes: number; days_ahead: number; open_hours: Record<string, [string, string]>;
  services: { name: string; minutes: number; price: number }[]; note: string; deposit_note: string; require_confirmation: boolean;
  resources: { id: string; name: string; kind: string }[];
  capacity_mode: "resource" | "guests"; venue_capacity: number | null; slot_capacity: Record<string, number>; max_guests: number; buffer_minutes: number;
  special_days: { day: string; closed: boolean; open: string | null; close: string | null; capacity: number | null }[];
  blocks: { starts_at: string; ends_at: string }[];
};
async function resolvePublicCurrency(businessId: string): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [crm, biz] = await Promise.all([
      supabaseAdmin.from("crm_settings").select("currency").eq("business_id", businessId).maybeSingle(),
      supabaseAdmin.from("businesses").select("country").eq("id", businessId).maybeSingle(),
    ]);
    const savedCurrency = typeof crm.data?.currency === "string" ? crm.data.currency.trim() : "";
    const countryCurrency = biz.data?.country ? countryLocale(biz.data.country).currency : "";
    return (savedCurrency || countryCurrency || "INR").toUpperCase();
  } catch {
    return "INR";
  }
}

export const getBookingPage = createServerFn({ method: "GET" }).inputValidator((d: { businessId: string }) => ({ businessId: bid.parse(d.businessId) }))
  .handler(async ({ data }): Promise<BookingPage | null> => {
    const page = await call<BookingPage | null>("booking_page", { _business_id: data.businessId });
    if (!page) return null;
    if (typeof page.currency === "string" && page.currency.trim()) {
      return { ...page, currency: page.currency.trim().toUpperCase() };
    }
    const currency = await resolvePublicCurrency(data.businessId);
    return { ...page, currency };
  });

export const getBookingBusy = createServerFn({ method: "POST" })
  .inputValidator((d: { businessId: string; from: string; to: string }) => z.object({ businessId: bid, from: z.string().datetime(), to: z.string().datetime() }).parse(d))
  .handler(({ data }) => call<{ resource_id: string | null; starts_at: string; ends_at: string }[]>("booking_busy", { _business_id: data.businessId, _from: data.from, _to: data.to }));

export const bookAppointment = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    businessId: bid, resource: z.string().uuid().nullable(), starts: z.string().datetime(), service: z.string().max(160),
    name: z.string().trim().min(1).max(120), phone: z.string().trim().min(8).max(30), email: z.string().trim().max(200), notes: z.string().max(1000),
    guests: z.number().int().min(1).max(1000).default(1),
  }).parse(d))
  .handler(({ data }) => call<{ number: string; cancel_token: string }>("book_appointment", { _business_id: data.businessId, _resource: data.resource, _starts: data.starts, _service: data.service, _name: data.name, _phone: data.phone, _email: data.email, _notes: data.notes, _guests: data.guests }));

export const getBookingLoad = createServerFn({ method: "POST" })
  .inputValidator((d: { businessId: string; from: string; to: string }) => z.object({ businessId: bid, from: z.string().datetime(), to: z.string().datetime() }).parse(d))
  .handler(({ data }) => call<{ starts_at: string; ends_at: string; guests: number }[]>("booking_guest_load", { _business_id: data.businessId, _from: data.from, _to: data.to }));

const linkToken = z.string().regex(/^[0-9a-f]{32}$/, "Invalid link");
export type BookingLookup = { number: string; status: string; starts_at: string; guests: number; service: string; business: string; timezone: string | null } | null;
export const lookupBooking = createServerFn({ method: "GET" }).inputValidator((d: { token: string }) => ({ token: linkToken.parse(d.token) }))
  .handler(({ data }) => call<BookingLookup>("booking_lookup", { _token: data.token }));
export const cancelBooking = createServerFn({ method: "POST" }).inputValidator((d: { token: string }) => ({ token: linkToken.parse(d.token) }))
  .handler(({ data }) => call<{ number: string; status: string }>("cancel_booking", { _token: data.token }));

export type PublicQuote = {
  number: string; title: string; items: MultiSessionQuoteItem[];
  subtotal: number; discount: number; tax_total: number; total: number; currency: string; status: string; valid_until: string | null;
  notes: string; terms: string; created_at: string; decided_at: string | null;
  business: { name: string; phone: string | null; email: string | null; address: string | null; logo_url: string | null };
} | null;
export const getPublicQuote = createServerFn({ method: "GET" }).inputValidator((d: { token: string }) => ({ token: linkToken.parse(d.token) }))
  .handler(async ({ data }) => {
    const q = await call<PublicQuote>("quote_public", { _token: data.token });
    if (!q) return null;
    return {
      ...q,
      items: sanitizePublicQuoteItems(Array.isArray(q.items) ? q.items : []),
    };
  });
export const answerQuote = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ token: linkToken, accept: z.boolean(), name: z.string().trim().min(1).max(120), comment: z.string().max(1000) }).parse(d))
  .handler(({ data }) => call<string>("decide_quote", { _token: data.token, _accept: data.accept, _name: data.name, _comment: data.comment }));

export type QueueBoard = { id: string | null; name: string | null; now: string | null; waiting: number }[];
export const getQueueBoard = createServerFn({ method: "GET" }).inputValidator((d: { businessId: string }) => ({ businessId: bid.parse(d.businessId) }))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const [board, biz] = await Promise.all([
      call<QueueBoard | null>("queue_board", { _business_id: data.businessId }),
      sb.from("businesses").select("name").eq("id", data.businessId).maybeSingle(),
    ]);
    return { name: (biz.data?.name as string | undefined) ?? "", counters: (board ?? []).filter((c) => c.id) };
  });

export const takeQueueToken = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ businessId: bid, counter: z.string().uuid(), name: z.string().max(80), phone: z.string().max(30) }).parse(d))
  .handler(({ data }) => call<{ token: string; ahead: number; counter: string }>("take_queue_token", { _business_id: data.businessId, _counter: data.counter, _name: data.name, _phone: data.phone }));

export const getSupportPage = createServerFn({ method: "GET" }).inputValidator((d: { businessId: string }) => ({ businessId: bid.parse(d.businessId) }))
  .handler(({ data }) => call<{ business: string; articles: { id: string; title: string; category: string; body: string }[] } | null>("public_kb", { _business_id: data.businessId }));

export const createSupportTicket = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    businessId: bid, name: z.string().trim().min(1).max(120), email: z.string().trim().max(200), phone: z.string().trim().max(30),
    subject: z.string().trim().min(1).max(200), description: z.string().max(5000),
  }).parse(d))
  .handler(({ data }) => call<string>("create_support_ticket", { _business_id: data.businessId, _name: data.name, _email: data.email, _phone: data.phone, _subject: data.subject, _description: data.description }));

const token = z.string().min(20).max(80).regex(/^[A-Za-z0-9_-]+$/);
export type TicketView = { business: string; number: string; subject: string; description: string; status: string; priority: string; created_at: string; csat: number | null; messages: { author: string; name: string; body: string; at: string }[] };
export const getTicket = createServerFn({ method: "GET" }).inputValidator((d: { token: string }) => ({ token: token.parse(d.token) }))
  .handler(({ data }) => call<TicketView | null>("ticket_portal", { _token: data.token }));
export const replyTicket = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ token, body: z.string().trim().min(1).max(5000) }).parse(d))
  .handler(async ({ data }) => { await call("ticket_portal_reply", { _token: data.token, _body: data.body }); return true; });
export const rateTicket = createServerFn({ method: "POST" }).inputValidator((d: unknown) => z.object({ token, csat: z.number().int().min(1).max(5), comment: z.string().max(1000) }).parse(d))
  .handler(async ({ data }) => { await call("ticket_portal_rate", { _token: data.token, _csat: data.csat, _comment: data.comment }); return true; });

export type ShopPage = {
  name: string; logo: string | null; accept_cod: boolean; allow_pickup: boolean; min_order: number; delivery_note: string;
  currency?: string;
  shop_name?: string; description?: string; cover?: string | null; allow_orders?: boolean; whatsapp?: string | null; seo_title?: string; seo_description?: string;
  products: { id: string; name: string; description: string; price: number; tax: number; unit: string; image: string | null; category: string; in_stock: boolean;
    images?: string[] | null; kind?: string | null; sale_price?: number | null; price_mode?: string | null; duration?: number | null; tags?: string[] | null; featured?: boolean | null }[];
};
export const getShopPage = createServerFn({ method: "GET" }).inputValidator((d: { businessId: string }) => ({ businessId: bid.parse(d.businessId) }))
  .handler(async ({ data }): Promise<ShopPage | null> => {
    const shop = await call<ShopPage | null>("shop_page", { _business_id: data.businessId });
    if (!shop) return null;
    if (typeof shop.currency === "string" && shop.currency.trim()) {
      return { ...shop, currency: shop.currency.trim().toUpperCase() };
    }
    const currency = await resolvePublicCurrency(data.businessId);
    return { ...shop, currency };
  });

export const placeShopOrder = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    businessId: bid, items: z.array(z.object({ product_id: z.string().uuid(), qty: z.number().positive().max(999) })).min(1).max(50),
    name: z.string().trim().min(1).max(120), phone: z.string().trim().min(8).max(30), email: z.string().trim().max(200), address: z.string().max(500),
    fulfilment: z.enum(["delivery", "pickup"]), notes: z.string().max(1000),
    idempotencyKey: z.string().trim().min(6).max(120).optional(),
  }).parse(d))
  .handler(async ({ data }): Promise<{ orderNumber: string; orderId: string | null; token: string | null; duplicate?: boolean }> => {
    const {
      assertShopOrderIntervalGap,
      getCachedIdempotentOrder,
      recordRecentActorOrder,
      setCachedIdempotentOrder,
      withOrderSubmissionLock,
    } = await import("./order-dedup.server");
    const {
      buildOrderContentKey,
      normalizeOrderItemsSignature,
      normalizeOrderPhone,
      ORDER_PUBLIC_MIN_INTERVAL_SEC,
      ORDER_SAME_PAYLOAD_INTERVAL_SEC,
    } = await import("./order-dedup");
    const { visitorHash } = await import("./visitor.server");

    type ShopOrderOut = { orderNumber: string; orderId: string | null; token: string | null; duplicate?: boolean };

    if (data.idempotencyKey) {
      const cached = await getCachedIdempotentOrder<ShopOrderOut>("shop", data.businessId, data.idempotencyKey);
      if (cached) return { ...cached, duplicate: true };
    }

    const vHash = await visitorHash(data.businessId);
    const cleanPhone = normalizeOrderPhone(data.phone);
    const cleanEmail = data.email.trim().toLowerCase();
    const actorKeys = [
      vHash ? `v:${vHash}` : "",
      cleanPhone ? `p:${cleanPhone}` : "",
      cleanEmail ? `email:${cleanEmail}` : "",
    ].filter(Boolean);
    const itemsSig = normalizeOrderItemsSignature(data.items);
    const payloadKey = `${data.businessId}|${actorKeys.join(",")}|${buildOrderContentKey({ mode: data.fulfilment, itemsSignature: itemsSig, note: data.notes })}`;

    return withOrderSubmissionLock<ShopOrderOut>(
      {
        scope: "shop",
        businessId: data.businessId,
        idempotencyKey: data.idempotencyKey,
        payloadLockKey: payloadKey.slice(0, 80),
      },
      async () => {
        if (data.idempotencyKey) {
          const cached = await getCachedIdempotentOrder<ShopOrderOut>("shop", data.businessId, data.idempotencyKey);
          if (cached) return { ...cached, duplicate: true };
        }

        await assertShopOrderIntervalGap({
          businessId: data.businessId,
          items: data.items,
          fulfilment: data.fulfilment,
          notes: data.notes,
          phone: cleanPhone,
          email: cleanEmail,
          actorKeys,
          minActorIntervalSec: ORDER_PUBLIC_MIN_INTERVAL_SEC,
          sameOrderIntervalSec: ORDER_SAME_PAYLOAD_INTERVAL_SEC,
        });

        const orderNumber = await call<string>("place_shop_order", {
          _business_id: data.businessId,
          _items: data.items,
          _name: data.name,
          _phone: data.phone,
          _email: data.email,
          _address: data.address,
          _fulfilment: data.fulfilment,
          _notes: data.notes,
        });
        let orderId: string | null = null;
        let token: string | null = null;
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: row } = await supabaseAdmin
            .from("shop_orders")
            .select("id")
            .eq("business_id", data.businessId)
            .eq("number", orderNumber)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (row?.id) {
            orderId = row.id;
            const { orderToken } = await import("./order-token.server");
            token = await orderToken(row.id);
          }
        } catch {
          // Non-fatal: still return confirmation even if review link lookup fails
        }
        const out: ShopOrderOut = { orderNumber, orderId, token, duplicate: false };
        await Promise.all([
          recordRecentActorOrder("shop", data.businessId, actorKeys, {
            id: orderId ?? orderNumber,
            orderNo: orderNumber,
            createdAt: new Date().toISOString(),
            status: "placed",
            mode: data.fulfilment,
            phone: cleanPhone,
            actorKey: actorKeys[0] ?? "",
            actorKeys,
            itemsSignature: itemsSig,
            note: data.notes,
          }),
          data.idempotencyKey
            ? setCachedIdempotentOrder("shop", data.businessId, data.idempotencyKey, out)
            : Promise.resolve(),
        ]);
        return out;
      },
      (first) => ({ ...first, duplicate: true }),
    );
  });

export type GuestShopOrderSummary = {
  id: string;
  number: string;
  status: string;
  fulfilment: string;
  subtotal: number;
  tax: number;
  total: number;
  created_at: string;
  token: string;
  items: { name: string; qty: number; price: number }[];
};

export const getGuestShopOrders = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        orders: z
          .array(
            z.object({
              orderId: z.string().uuid(),
              orderToken: z.string().min(10).max(200),
            }),
          )
          .max(15),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<GuestShopOrderSummary[]> => {
    if (data.orders.length === 0) return [];
    const { orderTokenMatches } = await import("./order-token.server");
    const deduped = new Map<string, string>();
    for (const o of data.orders) {
      if (!deduped.has(o.orderId)) deduped.set(o.orderId, o.orderToken);
    }
    const verified = await Promise.all(
      [...deduped.entries()].map(async ([orderId, tok]) => ({
        orderId,
        tok,
        ok: await orderTokenMatches(orderId, tok),
      })),
    );
    const verifiedMap = new Map<string, string>();
    for (const v of verified) {
      if (v.ok) verifiedMap.set(v.orderId, v.tok);
    }
    const ids = [...verifiedMap.keys()];
    if (ids.length === 0) return [];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [ordRes, prodRes] = await Promise.all([
      supabaseAdmin
        .from("shop_orders")
        .select("id, number, status, fulfilment, items, subtotal, tax_total, total, created_at")
        .eq("business_id", data.businessId)
        .in("id", ids)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("products")
        .select("id, name")
        .eq("business_id", data.businessId),
    ]);
    if (ordRes.error) throw new Error(ordRes.error.message);
    const prodNames = new Map<string, string>();
    for (const p of prodRes.data ?? []) {
      if (p.id && p.name) prodNames.set(p.id, String(p.name));
    }

    return (ordRes.data ?? []).map((row) => {
      const rawItems: unknown[] = Array.isArray(row.items) ? row.items : [];
      const items = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object" && !Array.isArray(it)))
        .map((it) => {
          const pid = String(it["product_id"] ?? it["id"] ?? "").trim();
          const rawLabel = typeof it["name"] === "string" ? it["name"] : typeof it["title"] === "string" ? it["title"] : "";
          const name = (rawLabel.trim() || (pid ? prodNames.get(pid) ?? "" : "") || "Item").trim();
          return {
            name: name || "Item",
            qty: Math.max(1, Number(it["qty"] ?? 1) || 1),
            price: Number(it["price"] ?? 0) || 0,
          };
        });
      return {
        id: row.id,
        number: String(row.number ?? ""),
        status: String(row.status ?? "new"),
        fulfilment: String(row.fulfilment ?? "delivery"),
        subtotal: Number(row.subtotal ?? 0),
        tax: Number(row.tax_total ?? 0),
        total: Number(row.total ?? 0),
        created_at: String(row.created_at ?? ""),
        token: verifiedMap.get(row.id) ?? "",
        items,
      };
    });
  });
