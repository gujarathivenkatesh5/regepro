import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";


// Public (visitor) side of the industry tools. Everything goes through security-definer functions that
// re-check prices, capacity and availability; visitors can never read other customers' records.

const businessId = z.string().regex(BUSINESS_ID_RE);
const phone = z.string().trim().min(8).max(20);
const name = z.string().trim().min(2).max(80);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function fail(error: { message: string } | null): never {
  throw new Error(error?.message?.replace(/^.*?ERROR:\s*/, "") || "Something went wrong");
}

async function businessCard(sb: ReturnType<typeof createPublicClient>, id: string) {
  const { data } = await sb.from("businesses").select("id, name, logo_url, location, phone, business_type, account_status").eq("id", id).maybeSingle();
  if (!data || ["suspended", "archived"].includes(data.account_status)) return null;
  return { id: data.id, name: data.name, logo_url: data.logo_url, location: data.location, phone: data.phone, business_type: data.business_type };
}

// ---------- Menu & orders ----------
export const getPublicMenu = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ businessId, table: z.string().max(40).optional() }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const business = await businessCard(sb, data.businessId);
    if (!business) return null;
    const { data: items, error } = await sb.rpc("public_catalog", { _business_id: data.businessId });
    if (error) fail(error);
    let table: { id: string; label: string } | null = null;
    if (data.table) {
      const { data: t } = await sb.rpc("public_table", { _business_id: data.businessId, _token: data.table });
      table = t?.[0] ?? null;
    }
    return { business, items: (items ?? []).map((i) => ({ ...i, price: Number(i.price) })), table };
  });

export const placeOrder = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({
      businessId,
      table: z.string().max(40).default(""),
      mode: z.enum(["dine_in", "takeaway", "pickup", "delivery"]),
      items: z.array(z.object({ id: z.string().uuid(), qty: z.number().int().min(1).max(50) })).min(1).max(40),
      name: z.string().trim().max(80).default(""),
      phone: z.string().trim().max(20).default(""),
      address: z.string().trim().max(300).default(""),
      note: z.string().trim().max(300).default(""),
    }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("place_customer_order", {
      _business_id: data.businessId, _table_token: data.table, _mode: data.mode, _items: data.items,
      _name: data.name, _phone: data.phone, _address: data.address, _note: data.note,
    });
    if (error) fail(error);
    const r = rows?.[0];
    if (!r) throw new Error("Order could not be placed");
    const { orderToken } = await import("./order-token.server");
    return { orderId: r.order_id, orderNo: r.order_no, subtotal: Number(r.subtotal), token: await orderToken(r.order_id) };
  });

export const getOrderStatus = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ orderId: z.string().uuid(), token: z.string().regex(/^[a-f0-9]{32}$/) }).parse(i))
  .handler(async ({ data }) => {
    const { orderTokenMatches } = await import("./order-token.server");
    if (!(await orderTokenMatches(data.orderId, data.token))) return null;
    // The database function is closed to visitors; only this token-checked handler may call it.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.rpc("customer_order_status", { _order_id: data.orderId });
    if (error) fail(error);
    const r = rows?.[0];
    return r ? { orderNo: r.order_no, status: r.status, subtotal: Number(r.subtotal), table: r.table_label, items: r.items as { name: string; qty: number; price: number }[] } : null;
  });


export const getStayPage = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ businessId }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    return { business: await businessCard(sb, data.businessId) };
  });

export const getRoomAvailability = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ businessId, from: day, to: day }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("public_room_availability", { _business_id: data.businessId, _from: data.from, _to: data.to });
    if (error) fail(error);
    return (rows ?? []).map((r) => ({ ...r, base_rate: Number(r.base_rate) }));
  });

export const requestStay = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z.object({ businessId, roomTypeId: z.string().uuid(), checkIn: day, checkOut: day, rooms: z.number().int().min(1).max(50), guests: z.number().int().min(1).max(200), name, phone, email: z.union([z.literal(""), z.string().email().max(120)]).default(""), note: z.string().trim().max(500).default("") }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: id, error } = await sb.rpc("request_stay", {
      _business_id: data.businessId, _room_type_id: data.roomTypeId, _check_in: data.checkIn, _check_out: data.checkOut, _rooms: data.rooms, _guests: data.guests,
      _name: data.name, _phone: data.phone, _email: data.email, _note: data.note,
    });
    if (error) fail(error);
    return { id: id as string };
  });

// ---------- Gallery ----------
export const getGallery = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ token: z.string().regex(/^[a-f0-9]{20}$/) }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("public_gallery", { _token: data.token });
    if (error) fail(error);
    return rows?.[0] ?? null;
  });
