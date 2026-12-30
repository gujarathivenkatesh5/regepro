import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { callerCoordsSchema } from "./premises-geofence";
import {
  calculateGstBill,
  defaultStationLabel,
  displayStationLabel,
  reconcilePayments,
} from "./ops-suite-rules";
import type { GuestBillOrderRow, GuestKitchenStage } from "./guest-session";
import { allowRateLimit, redisConfigured } from "./redis.server";
import { visitorHash } from "./visitor.server";
import { countryLocale } from "./world-locale";
import {
  buildOrderContentKey,
  normalizeOrderItemsSignature,
  normalizeOrderPhone,
  ORDER_PUBLIC_MIN_INTERVAL_SEC,
  ORDER_SAME_PAYLOAD_INTERVAL_SEC,
} from "./order-dedup";

// Public (visitor) side of the industry tools. Everything goes through security-definer functions that
// re-check prices, capacity and availability; visitors can never read other customers' records.

const businessId = z.string().regex(BUSINESS_ID_RE);
const phone = z.string().trim().min(8).max(20);
const name = z.string().trim().min(2).max(80);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const MAX_RATE_LIMIT_KEYS = 5000;
const memoryRateBuckets = new Map<string, number[]>();

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function checkMemoryWindow(key: string, maxRequests: number, windowSeconds: number): boolean {
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;
  const prev = memoryRateBuckets.get(key);
  const active = prev ? prev.filter((ts) => ts > cutoff) : [];
  if (active.length >= maxRequests) {
    memoryRateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  memoryRateBuckets.delete(key);
  memoryRateBuckets.set(key, active);
  if (memoryRateBuckets.size > MAX_RATE_LIMIT_KEYS) {
    for (const [k, stamps] of memoryRateBuckets) {
      const kept = stamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) memoryRateBuckets.delete(k);
      if (memoryRateBuckets.size <= MAX_RATE_LIMIT_KEYS) break;
    }
    while (memoryRateBuckets.size > MAX_RATE_LIMIT_KEYS) {
      const oldest = memoryRateBuckets.keys().next().value;
      if (!oldest) break;
      memoryRateBuckets.delete(oldest);
    }
  }
  return true;
}

async function enforcePublicActionRateLimit(
  action: string,
  bizId: string,
  tableToken: string,
  visitorMax: number,
  tableMax: number,
  windowSeconds: number,
): Promise<void> {
  const vKey = `pub:${action}:v:${await visitorHash(bizId)}`;
  const keys: Array<{ key: string; max: number }> = [{ key: vKey, max: visitorMax }];
  if (tableToken) {
    keys.push({
      key: `pub:${action}:t:${await sha256Hex(`${bizId}|${tableToken}`)}`,
      max: tableMax,
    });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  for (const item of keys) {
    let allowed: boolean;
    if (redisConfigured()) {
      allowed = (await allowRateLimit(item.key, item.max, windowSeconds)).allowed;
    } else {
      const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
        _visitor: item.key,
        _action: `ops_${action}`.slice(0, 40),
        _limit: item.max,
        _minutes: Math.max(1, Math.ceil(windowSeconds / 60)),
      });
      allowed = gate.error ? checkMemoryWindow(item.key, item.max, windowSeconds) : gate.data === true;
    }
    if (!allowed) {
      throw new Error("Too many requests. Please wait a moment.");
    }
  }
}

function fail(error: { message: string } | null): never {
  throw new Error(error?.message?.replace(/^.*?ERROR:\s*/, "") || "Something went wrong");
}

async function businessCard(id: string) {
  // anon lacks SELECT on businesses.country and businesses.deleted_at (revoked in 0009),
  // so read only the public card fields server-side with supabaseAdmin and never return private columns.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("businesses")
    .select(
      "id, name, logo_url, location, country, phone, business_type, industry_category, account_status, deleted_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("[operations-public] businessCard lookup failed:", error.message);
    return null;
  }
  if (!data || data.deleted_at != null || ["suspended", "archived", "inactive"].includes(data.account_status)) return null;
  const cl = countryLocale((data as { country?: string }).country);
  return {
    id: data.id,
    name: data.name,
    logo_url: data.logo_url,
    location: data.location,
    country: (data as { country?: string }).country ?? "",
    currency: cl.currency,
    dialCode: cl.dialCode,
    phone: data.phone,
    business_type: data.business_type,
    industry_category:
      (data as { industry_category?: string | null }).industry_category ?? null,
  };
}

// ---------- Menu & orders ----------
export const getPublicMenu = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) =>
    z.object({ businessId, table: z.string().max(40).optional() }).parse(i),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const business = await businessCard(data.businessId);
    if (!business) return null;
    const { loadBusinessSetupPremises } = await import("./premises-geofence.server");
    const [{ data: items, error }, premises] = await Promise.all([
      sb.rpc("public_catalog", {
        _business_id: data.businessId,
      }),
      loadBusinessSetupPremises(data.businessId),
    ]);
    if (error) fail(error);
    let table: { id: string; label: string } | null = null;
    if (data.table) {
      const { data: t, error: tableErr } = await sb.rpc("public_table", {
        _business_id: data.businessId,
        _token: data.table,
      });
      if (tableErr) {
        console.error("[operations-public] public_table lookup failed:", tableErr.message);
      }
      table = t?.[0] ?? null;
    }
    return {
      business,
      premisesConfigured: premises.configured,
      premisesRadiusMeters: premises.radiusMeters,
      items: (
        (items ?? []) as Array<{
          id: string;
          category: string;
          name: string;
          description: string;
          price: number | string;
          diet: string;
          is_available: boolean;
          image_url?: string;
        }>
      ).map((i) => ({
        ...i,
        price: Number(i.price),
        image_url: i.image_url ?? "",
      })),
      table,
    };
  });

export type PlacedCustomerOrderResult = {
  orderId: string;
  orderNo: number;
  subtotal: number;
  taxTotal: number;
  serviceCharge: number;
  grandTotal: number;
  paymentStatus: "unpaid";
  tableLabel: string;
  placedAt: string;
  token: string;
  duplicate?: boolean;
};

export const placeOrder = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        businessId,
        table: z.string().max(40).default(""),
        mode: z.enum(["dine_in", "takeaway", "pickup", "delivery"]),
        items: z
          .array(z.object({ id: z.string().uuid(), qty: z.number().int().min(1).max(50) }))
          .min(1)
          .max(40),
        name: z.string().trim().max(80).default(""),
        phone: z.string().trim().max(20).default(""),
        address: z.string().trim().max(300).default(""),
        note: z.string().trim().max(300).default(""),
        coords: callerCoordsSchema.nullable().optional(),
        idempotencyKey: z.string().trim().min(6).max(120).optional(),
        guestId: z.string().trim().max(40).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }): Promise<PlacedCustomerOrderResult> => {
    const {
      assertCustomerOrderIntervalGap,
      getCachedIdempotentOrder,
      orderAlreadyHasKotTickets,
      recordRecentActorOrder,
      resolvePublicCustomerOrderByIdem,
      setCachedIdempotentOrder,
      withOrderSubmissionLock,
    } = await import("./order-dedup.server");
    const { orderToken } = await import("./order-token.server");

    const vHash = await visitorHash(data.businessId);
    const itemsSig = normalizeOrderItemsSignature(data.items);
    const cleanPhone = normalizeOrderPhone(data.phone);
    const cleanGuest = (data.guestId ?? "").trim();
    const actorKeys = [
      vHash ? `v:${vHash}` : "",
      cleanGuest ? `g:${cleanGuest}` : "",
      cleanPhone ? `p:${cleanPhone}` : "",
    ].filter(Boolean);

    if (data.idempotencyKey) {
      const cached = await getCachedIdempotentOrder<PlacedCustomerOrderResult>(
        "qr",
        data.businessId,
        data.idempotencyKey,
      );
      if (cached) {
        return { ...cached, duplicate: true };
      }
      const existingRow = await resolvePublicCustomerOrderByIdem(
        data.businessId,
        data.idempotencyKey,
      );
      if (existingRow) {
        const existingResult: PlacedCustomerOrderResult = {
          orderId: existingRow.id,
          orderNo: existingRow.order_no,
          subtotal: existingRow.subtotal,
          taxTotal: existingRow.tax_total,
          serviceCharge: existingRow.service_charge,
          grandTotal: existingRow.grand_total,
          paymentStatus: "unpaid",
          tableLabel: existingRow.table_label,
          placedAt: existingRow.created_at,
          token: await orderToken(existingRow.id),
          duplicate: true,
        };
        await setCachedIdempotentOrder("qr", data.businessId, data.idempotencyKey, existingResult);
        return existingResult;
      }
    }

    const scopeLockToken = await sha256Hex(
      `${data.businessId}|${data.table.trim() || "notbl"}|${actorKeys.join(",")}|${buildOrderContentKey({ mode: data.mode, itemsSignature: itemsSig, note: data.note })}`,
    );

    return withOrderSubmissionLock(
      {
        scope: "qr",
        businessId: data.businessId,
        idempotencyKey: data.idempotencyKey,
        payloadLockKey: scopeLockToken.slice(0, 40),
      },
      async () => {
        if (data.idempotencyKey) {
          const cached = await getCachedIdempotentOrder<PlacedCustomerOrderResult>(
            "qr",
            data.businessId,
            data.idempotencyKey,
          );
          if (cached) return { ...cached, duplicate: true };
        }

        await enforcePublicActionRateLimit("place-order", data.businessId, data.table, 15, 20, 300);
        if (data.mode === "dine_in" || data.table.trim().length > 0) {
          const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
          await requireCallerWithinBusinessPremises({
            businessId: data.businessId,
            feature: "table_order",
            coords: data.coords,
          });
        }

        const sb = createPublicClient();
        let resolvedTableId: string | null = null;
        if (data.table.trim()) {
          const tRes = await sb.rpc("public_table", {
            _business_id: data.businessId,
            _token: data.table,
          });
          if (!tRes.error && tRes.data?.[0]?.id) {
            resolvedTableId = tRes.data[0].id;
          }
        }

        await assertCustomerOrderIntervalGap({
          scope: "qr",
          businessId: data.businessId,
          items: data.items,
          mode: data.mode,
          note: data.note,
          tableId: resolvedTableId,
          tableTokenOrLabel: data.table,
          phone: cleanPhone,
          actorKeys,
          minActorIntervalSec: ORDER_PUBLIC_MIN_INTERVAL_SEC,
          sameOrderIntervalSec: ORDER_SAME_PAYLOAD_INTERVAL_SEC,
        });

        const { data: rows, error } = await sb.rpc("place_customer_order", {
          _business_id: data.businessId,
          _table_token: data.table,
          _mode: data.mode,
          _items: data.items,
          _name: data.name,
          _phone: data.phone,
          _address: data.address,
          _note: data.note,
        });
        if (error) fail(error);
        const r = rows?.[0];
        if (!r) throw new Error("Order could not be placed");
        let resolvedTableLabel = "";
        let computedBill: { taxTotal: number; serviceCharge: number; grandTotal: number } | null = null;
        // Auto-route placed QR order items into KOT/BOT station tickets
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { asUntypedDb } = await import("./untyped-db");
          const { splitItemsIntoStationTickets } = await import("./ops-suite-rules");
          const db = asUntypedDb(supabaseAdmin);
          const [bizMetaRes, ordRes, catRes, stRes, taxRes, alreadyKot] = await Promise.all([
            db
              .from<{ business_type: string | null; industry_category: string | null }>("businesses")
              .select("business_type, industry_category")
              .eq("id", data.businessId)
              .maybeSingle(),
            db
              .from<{ table_label: string; table_id: string | null }>("customer_orders")
              .select("table_label, table_id")
              .eq("id", r.order_id)
              .eq("business_id", data.businessId)
              .maybeSingle(),
            db
              .from<{
                id: string;
                name: string;
                price: number | string;
                tax_rate?: number | string | null;
                kot_station_id: string | null;
                prep_time_min: number;
              }>("catalog_items")
              .select("id, name, price, tax_rate, kot_station_id, prep_time_min")
              .eq("business_id", data.businessId),
            db
              .from<{ id: string; name: string; station_kind: "kot" | "bot"; target_prep_min: number }>(
                "kitchen_stations",
              )
              .select("id, name, station_kind, target_prep_min")
              .eq("business_id", data.businessId),
            db
              .from<{
                default_tax_rate?: number | null;
                prices_include_tax?: boolean | null;
                interstate_mode?: boolean | null;
                service_charge_enabled?: boolean | null;
                service_charge_pct?: number | null;
              }>("tax_configurations")
              .select(
                "default_tax_rate, prices_include_tax, interstate_mode, service_charge_enabled, service_charge_pct",
              )
              .eq("business_id", data.businessId)
              .maybeSingle(),
            orderAlreadyHasKotTickets(data.businessId, r.order_id),
          ]);
          if (ordRes.error) console.error("[placeOrder] order lookup failed:", ordRes.error.message);
          if (catRes.error) console.error("[placeOrder] catalog lookup failed:", catRes.error.message);
          if (stRes.error) console.error("[placeOrder] kitchen_stations lookup failed:", stRes.error.message);
          resolvedTableLabel = ordRes.data?.table_label ?? "";
          if (ordRes.data?.table_id) resolvedTableId = ordRes.data.table_id;
          const catMap = new Map((catRes.data ?? []).map((c) => [c.id, c]));
          const stMap = new Map((stRes.data ?? []).map((s) => [s.id, s]));

          // Compute & persist tax + grand_total so QR table and online orders match POS billing & invoices.
          let tableSvcPct: number | undefined;
          if (ordRes.data?.table_id) {
            const tSvcRes = await db
              .from<{ service_charge_pct?: number | null }>("dining_tables")
              .select("service_charge_pct")
              .eq("id", ordRes.data.table_id)
              .eq("business_id", data.businessId)
              .maybeSingle();
            if (!tSvcRes.error && tSvcRes.data?.service_charge_pct != null) {
              tableSvcPct = Number(tSvcRes.data.service_charge_pct);
            }
          }
          const billLines = data.items
            .map((it) => {
              const cat = catMap.get(it.id);
              if (!cat) return null;
              return {
                price: Number(cat.price ?? 0),
                qty: it.qty,
                taxRate: cat.tax_rate != null ? Number(cat.tax_rate) : null,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          const orderPatch: Record<string, unknown> = {
            order_type: data.mode,
            ...(data.idempotencyKey ? { idempotency_key: data.idempotencyKey } : {}),
          };
          if (billLines.length > 0) {
            const taxCfg = taxRes.error || !taxRes.data ? null : taxRes.data;
            const bill = calculateGstBill(
              billLines,
              0,
              {
                defaultTaxRate: Number(taxCfg?.default_tax_rate ?? 5),
                pricesIncludeTax: Boolean(taxCfg?.prices_include_tax),
                interstateMode: Boolean(taxCfg?.interstate_mode),
                serviceChargeEnabled: Boolean(taxCfg?.service_charge_enabled),
                serviceChargePct: Number(taxCfg?.service_charge_pct ?? 0),
              },
              data.mode === "dine_in" ? tableSvcPct : 0,
            );
            computedBill = {
              taxTotal: bill.taxTotal,
              serviceCharge: bill.serviceCharge,
              grandTotal: bill.grandTotal,
            };
            orderPatch["cgst"] = bill.cgst;
            orderPatch["sgst"] = bill.sgst;
            orderPatch["igst"] = bill.igst;
            orderPatch["service_charge"] = bill.serviceCharge;
            orderPatch["tax_total"] = bill.taxTotal;
            orderPatch["grand_total"] = bill.grandTotal;
          }
          const totUpd = await db
            .from("customer_orders")
            .update(orderPatch)
            .eq("id", r.order_id)
            .eq("business_id", data.businessId);
          if (totUpd.error) {
            console.error("[placeOrder] order total/idempotency sync failed:", totUpd.error.message);
          }

          if (!alreadyKot) {
            const stationCtx = {
              businessType: bizMetaRes.data?.business_type ?? null,
              industryCategory: bizMetaRes.data?.industry_category ?? null,
            };
            const groups = splitItemsIntoStationTickets(
              data.items
                .map((it) => {
                  const cat = catMap.get(it.id);
                  if (!cat) return null;
                  const st = cat.kot_station_id ? stMap.get(cat.kot_station_id) : undefined;
                  const stationKind = (st?.station_kind ?? "kot") as "kot" | "bot";
                  return {
                    name: cat.name,
                    qty: it.qty,
                    specialNote: data.note,
                    stationId: st?.id ?? null,
                    stationName:
                      st?.name ?? defaultStationLabel({ ...stationCtx, kind: stationKind }),
                    stationKind,
                    targetPrepMin: st?.target_prep_min ?? cat.prep_time_min ?? 15,
                  };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null),
              stationCtx,
            );
            let idx = 1;
            for (const grp of groups) {
              const prefix = grp.ticketKind === "bot" ? "BOT" : "KOT";
              const { data: ticket, error: ticketErr } = await db
                .from<{ id: string }>("kot_tickets")
                .insert({
                  business_id: data.businessId,
                  order_id: r.order_id,
                  station_id: grp.stationId,
                  station_name: grp.stationName,
                  ticket_kind: grp.ticketKind,
                  ticket_no: `${prefix}-${r.order_no}-${idx++}`,
                  table_label: ordRes.data?.table_label ?? "",
                  order_type: data.mode,
                  status: "new",
                  target_prep_min: grp.targetPrepMin,
                  note: data.note,
                })
                .select("id")
                .single();
              if (ticketErr) {
                console.error("[placeOrder] kot_tickets insert failed:", ticketErr.message);
                continue;
              }
              if (ticket) {
                const { error: itemsErr } = await db.from("kot_ticket_items").insert(
                  grp.items.map((it) => ({
                    ticket_id: ticket.id,
                    business_id: data.businessId,
                    item_name: it.name,
                    qty: it.qty,
                    special_note: it.specialNote ?? "",
                    status: "new",
                  })),
                );
                if (itemsErr) {
                  console.error("[placeOrder] kot_ticket_items insert failed:", itemsErr.message);
                }
              }
            }
          }
          if (ordRes.data?.table_id) {
            const { error: tblErr } = await db
              .from("dining_tables")
              .update({ status: "order_placed", updated_at: new Date().toISOString() })
              .eq("id", ordRes.data.table_id)
              .eq("business_id", data.businessId);
            if (tblErr) {
              console.error("[placeOrder] dining_tables update failed:", tblErr.message);
            }
          }
        } catch (err) {
          // Ticket routing failure never drops a valid accepted customer order
          console.error("[placeOrder] KOT/BOT routing failed:", err instanceof Error ? err.message : err);
        }

        const placedAt = new Date().toISOString();
        const result: PlacedCustomerOrderResult = {
          orderId: r.order_id,
          orderNo: r.order_no,
          subtotal: Number(r.subtotal),
          taxTotal: computedBill?.taxTotal ?? 0,
          serviceCharge: computedBill?.serviceCharge ?? 0,
          grandTotal: computedBill?.grandTotal ?? Number(r.subtotal),
          paymentStatus: "unpaid",
          tableLabel: resolvedTableLabel,
          placedAt,
          token: await orderToken(r.order_id),
          duplicate: false,
        };

        await Promise.all([
          recordRecentActorOrder("qr", data.businessId, actorKeys, {
            id: r.order_id,
            orderNo: r.order_no,
            createdAt: placedAt,
            status: "placed",
            mode: data.mode,
            tableKey: resolvedTableId || resolvedTableLabel || data.table,
            phone: cleanPhone,
            actorKey: actorKeys[0] ?? "",
            actorKeys,
            itemsSignature: itemsSig,
            note: data.note,
          }),
          data.idempotencyKey
            ? setCachedIdempotentOrder("qr", data.businessId, data.idempotencyKey, result)
            : Promise.resolve(),
        ]);

        return result;
      },
      (first) => ({ ...first, duplicate: true }),
    );
  });

export const requestTableAction = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        businessId,
        tableToken: z.string().min(8).max(40),
        action: z.enum(["waiter_assistance", "request_bill"]),
        coords: callerCoordsSchema.nullable().optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    await enforcePublicActionRateLimit(
      "table-action",
      data.businessId,
      data.tableToken,
      10,
      12,
      120,
    );
    const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
    await requireCallerWithinBusinessPremises({
      businessId: data.businessId,
      feature: "table_order",
      coords: data.coords,
    });
    const sb = createPublicClient();
    const { data: tRows, error: tblErr } = await sb.rpc("public_table", {
      _business_id: data.businessId,
      _token: data.tableToken,
    });
    if (tblErr) {
      console.error("public_table lookup failed", tblErr.message);
      throw new Error("Couldn't verify this table QR right now. Please try again.");
    }
    const tbl = tRows?.[0];
    if (!tbl) throw new Error("This table QR token is invalid or inactive.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { asUntypedDb } = await import("./untyped-db");
    const db = asUntypedDb(supabaseAdmin);
    const nowIso = new Date().toISOString();
    if (data.action === "request_bill") {
      const { error } = await db
        .from("dining_tables")
        .update({ status: "bill_requested", updated_at: nowIso })
        .eq("id", tbl.id)
        .eq("business_id", data.businessId);
      if (error) {
        console.error("[requestTableAction] request_bill failed", error);
        throw new Error("Could not process table request. Please alert staff directly.");
      }
    } else if (data.action === "waiter_assistance") {
      const stamp = `Waiter assistance requested at ${nowIso}`;
      const [ordRes, sessRes] = await Promise.all([
        db
          .from<{ id: string }>("customer_orders")
          .select("id")
          .eq("business_id", data.businessId)
          .eq("table_id", tbl.id)
          .not("status", "in", '("completed","cancelled")')
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        db
          .from<{ id: string; note: string }>("table_sessions")
          .select("id, note")
          .eq("business_id", data.businessId)
          .eq("table_id", tbl.id)
          .in("status", ["open", "bill_requested"])
          .order("opened_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (ordRes.error) console.error("[requestTableAction] order lookup failed:", ordRes.error.message);
      if (sessRes.error) console.error("[requestTableAction] session lookup failed:", sessRes.error.message);
      if (ordRes.data?.id) {
        const { error: evErr } = await db.from("order_status_events").insert({
          business_id: data.businessId,
          order_id: ordRes.data.id,
          event_type: "waiter_assistance",
          to_status: "waiter_assistance",
          detail: `Table ${tbl.label}: ${stamp}`,
        });
        if (evErr) {
          console.error("[requestTableAction] waiter event failed", evErr);
          throw new Error("Could not process table request. Please alert staff directly.");
        }
      }
      if (sessRes.data?.id) {
        const nextNote = sessRes.data.note ? `${sessRes.data.note}\n${stamp}`.slice(-1000) : stamp;
        const { error: sessErr } = await db
          .from("table_sessions")
          .update({ note: nextNote })
          .eq("id", sessRes.data.id)
          .eq("business_id", data.businessId);
        if (sessErr) {
          console.error("[requestTableAction] session update failed", sessErr);
          throw new Error("Could not process table request. Please alert staff directly.");
        }
      } else if (!ordRes.data?.id) {
        const { error: newSessErr } = await db.from("table_sessions").insert({
          business_id: data.businessId,
          table_id: tbl.id,
          guest_count: 1,
          status: "open",
          note: stamp,
        });
        if (newSessErr) {
          console.error("[requestTableAction] session insert failed", newSessErr);
          throw new Error("Could not process table request. Please alert staff directly.");
        }
      }
      const { error: tblUpdErr } = await db
        .from("dining_tables")
        .update({ updated_at: nowIso })
        .eq("id", tbl.id)
        .eq("business_id", data.businessId);
      if (tblUpdErr) {
        console.error("[requestTableAction] dining_tables timestamp update failed:", tblUpdErr.message);
      }
    }
    return { ok: true, tableLabel: tbl.label, action: data.action };
  });

export const getOrderStatus = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) =>
    z.object({ orderId: z.string().uuid(), token: z.string().regex(/^[a-f0-9]{32}$/) }).parse(i),
  )
  .handler(async ({ data }) => {
    const { orderTokenMatches } = await import("./order-token.server");
    if (!(await orderTokenMatches(data.orderId, data.token))) return null;
    // The database function is closed to visitors; only this token-checked handler may call it.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { asUntypedDb } = await import("./untyped-db");
    const [{ data: rows, error }, extraRes] = await Promise.all([
      supabaseAdmin.rpc("customer_order_status", {
        _order_id: data.orderId,
      }),
      asUntypedDb(supabaseAdmin)
        .from<{
          payment_status?: string | null;
          mode?: string | null;
          discount?: number | string | null;
          service_charge?: number | string | null;
          tax_total?: number | string | null;
          grand_total?: number | string | null;
          created_at?: string | null;
        }>("customer_orders")
        .select("payment_status, mode, discount, service_charge, tax_total, grand_total, created_at")
        .eq("id", data.orderId)
        .maybeSingle(),
    ]);
    if (error) fail(error);
    const r = rows?.[0];
    if (!r) return null;
    const extra = extraRes.error ? null : extraRes.data;
    const subtotal = Number(r.subtotal);
    const discount = Number(extra?.discount ?? 0);
    const serviceCharge = Number(extra?.service_charge ?? 0);
    const taxTotal = Number(extra?.tax_total ?? 0);
    const rawGrand = Number(extra?.grand_total ?? 0);
    const grandTotal =
      rawGrand > 0
        ? rawGrand
        : discount > 0
          ? 0
          : Math.round((subtotal + taxTotal + serviceCharge) * 100) / 100;
    return {
      orderNo: r.order_no,
      status: r.status,
      paymentStatus: (extra?.payment_status ?? "unpaid") as string,
      mode: (extra?.mode ?? "dine_in") as string,
      subtotal,
      discount,
      serviceCharge,
      taxTotal,
      grandTotal,
      table: r.table_label,
      createdAt: extra?.created_at ?? r.created_at,
      items: r.items as { name: string; qty: number; price: number }[],
    };
  });

export const getGuestTrackedOrders = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        businessId,
        orders: z
          .array(
            z.object({
              orderId: z.string().uuid(),
              orderToken: z.string().min(10).max(200),
            }),
          )
          .max(20),
      })
      .parse(i),
  )
  .handler(async ({ data }): Promise<GuestBillOrderRow[]> => {
    if (data.orders.length === 0) return [];
    const biz = await businessCard(data.businessId);
    if (!biz) return [];

    const { orderTokenMatches } = await import("./order-token.server");
    const deduped = new Map<string, string>();
    for (const o of data.orders) {
      if (!deduped.has(o.orderId)) {
        deduped.set(o.orderId, o.orderToken);
      }
    }

    const verification = await Promise.all(
      [...deduped.entries()].map(async ([orderId, token]) => ({
        orderId,
        token,
        ok: await orderTokenMatches(orderId, token),
      })),
    );
    const verifiedMap = new Map<string, string>();
    for (const v of verification) {
      if (v.ok) verifiedMap.set(v.orderId, v.token);
    }
    const verifiedIds = [...verifiedMap.keys()];
    if (verifiedIds.length === 0) return [];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { asUntypedDb } = await import("./untyped-db");
    const db = asUntypedDb(supabaseAdmin);

    type DbOrderRow = {
      id: string;
      order_no: number;
      status: string;
      payment_status?: string | null;
      mode: string;
      order_type?: string | null;
      subtotal: number | string;
      discount?: number | string | null;
      service_charge?: number | string | null;
      tax_total?: number | string | null;
      grand_total?: number | string | null;
      table_id: string | null;
      table_label: string;
      note: string;
      items: unknown;
      created_at: string;
    };

    const [ordersRes, ticketsRes, paymentsRes] = await Promise.all([
      db
        .from<DbOrderRow>("customer_orders")
        .select(
          "id, order_no, status, payment_status, mode, order_type, subtotal, discount, service_charge, tax_total, grand_total, table_id, table_label, note, items, created_at",
        )
        .eq("business_id", data.businessId)
        .in("id", verifiedIds)
        .order("created_at", { ascending: false }),
      db
        .from<{
          order_id: string;
          ticket_no: string;
          station_name: string;
          ticket_kind: "kot" | "bot";
          status: string;
        }>("kot_tickets")
        .select("order_id, ticket_no, station_name, ticket_kind, status")
        .eq("business_id", data.businessId)
        .in("order_id", verifiedIds),
      db
        .from<{ order_id: string; amount: number | string; status: string }>("pos_payments")
        .select("order_id, amount, status")
        .eq("business_id", data.businessId)
        .in("order_id", verifiedIds),
    ]);

    if (ordersRes.error) fail(ordersRes.error);
    const rows = ordersRes.data ?? [];
    if (rows.length === 0) return [];

    const tableIds = [
      ...new Set(rows.map((r) => r.table_id).filter((id): id is string => Boolean(id))),
    ];
    const tableMap = new Map<string, { label: string; status: string }>();
    if (tableIds.length > 0) {
      const tblRes = await db
        .from<{ id: string; label: string; status: string }>("dining_tables")
        .select("id, label, status")
        .eq("business_id", data.businessId)
        .in("id", tableIds);
      if (!tblRes.error) {
        for (const t of tblRes.data ?? []) {
          tableMap.set(t.id, { label: t.label, status: t.status });
        }
      }
    }

    const ticketsByOrder = new Map<string, GuestKitchenStage[]>();
    if (!ticketsRes.error) {
      for (const t of ticketsRes.data ?? []) {
        const list = ticketsByOrder.get(t.order_id) ?? [];
        list.push({
          ticket_no: t.ticket_no,
          station_name: displayStationLabel(t.station_name, {
            businessType: biz.business_type,
            industryCategory: biz.industry_category,
            kind: t.ticket_kind,
          }),
          ticket_kind: t.ticket_kind,
          status: t.status,
        });
        ticketsByOrder.set(t.order_id, list);
      }
    }

    const paymentsByOrder = new Map<string, { amount: number; status: string }[]>();
    if (!paymentsRes.error) {
      for (const p of paymentsRes.data ?? []) {
        const list = paymentsByOrder.get(p.order_id) ?? [];
        list.push({ amount: Number(p.amount ?? 0), status: p.status });
        paymentsByOrder.set(p.order_id, list);
      }
    }

    return rows.map((row): GuestBillOrderRow => {
      const subtotal = Number(row.subtotal ?? 0);
      const discount = Number(row.discount ?? 0);
      const serviceCharge = Number(row.service_charge ?? 0);
      const taxTotal = Number(row.tax_total ?? 0);
      const rawGrand = Number(row.grand_total ?? 0);
      const grandTotal =
        rawGrand > 0
          ? rawGrand
          : discount > 0
            ? 0
            : Math.round((subtotal + taxTotal + serviceCharge) * 100) / 100;
      const paymentStatus = row.payment_status || "unpaid";
      const orderPayments = paymentsByOrder.get(row.id) ?? [];
      const rec = orderPayments.length > 0 ? reconcilePayments(grandTotal, orderPayments) : null;
      const paidAmount = paymentStatus === "paid" ? grandTotal : rec ? rec.paidTotal : 0;
      const balanceDue =
        row.status === "cancelled" ||
        paymentStatus === "paid" ||
        paymentStatus === "refunded" ||
        paymentStatus === "voided"
          ? 0
          : rec
            ? rec.balance
            : grandTotal;

      const tbl = row.table_id ? tableMap.get(row.table_id) : undefined;
      const rawItems = Array.isArray(row.items) ? row.items : [];
      const items = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object"))
        .map((it) => ({
          ...(typeof it["id"] === "string" ? { id: it["id"] } : {}),
          name: String(it["name"] ?? ""),
          qty: Number(it["qty"] ?? 1),
          price: Number(it["price"] ?? 0),
          ...(typeof it["diet"] === "string" ? { diet: it["diet"] } : {}),
          ...(typeof it["customizations"] === "string" && it["customizations"]
            ? { customizations: it["customizations"] }
            : {}),
          ...(typeof it["specialNote"] === "string" && it["specialNote"]
            ? { specialNote: it["specialNote"] }
            : {}),
        }));

      return {
        id: row.id,
        order_no: Number(row.order_no ?? 0),
        status: row.status,
        payment_status: paymentStatus,
        subtotal,
        discount,
        service_charge: serviceCharge,
        tax_total: taxTotal,
        grand_total: grandTotal,
        paid_amount: paidAmount,
        balance_due: balanceDue,
        items,
        created_at: row.created_at,
        mode: row.mode || row.order_type || "dine_in",
        table_label: tbl?.label || row.table_label || "",
        notes: row.note || "",
        token: verifiedMap.get(row.id) ?? "",
        table_status: tbl?.status ?? null,
        kitchen_stages: ticketsByOrder.get(row.id) ?? [],
      };
    });
  });

export const getStayPage = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ businessId }).parse(i))
  .handler(async ({ data }) => {
    return { business: await businessCard(data.businessId) };
  });

export const getRoomAvailability = createServerFn({ method: "GET" })
  .inputValidator((i: unknown) => z.object({ businessId, from: day, to: day }).parse(i))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("public_room_availability", {
      _business_id: data.businessId,
      _from: data.from,
      _to: data.to,
    });
    if (error) fail(error);
    return (
      (rows ?? []) as Array<{
        room_type_id: string;
        name: string;
        description: string;
        capacity: number;
        base_rate: number | string;
        free: number;
        image_url?: string;
      }>
    ).map((r) => ({
      ...r,
      base_rate: Number(r.base_rate),
      image_url: r.image_url ?? "",
    }));
  });

export const requestStay = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) =>
    z
      .object({
        businessId,
        roomTypeId: z.string().uuid(),
        checkIn: day,
        checkOut: day,
        rooms: z.number().int().min(1).max(50),
        guests: z.number().int().min(1).max(200),
        name,
        phone,
        email: z.union([z.literal(""), z.string().email().max(120)]).default(""),
        note: z.string().trim().max(500).default(""),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: id, error } = await sb.rpc("request_stay", {
      _business_id: data.businessId,
      _room_type_id: data.roomTypeId,
      _check_in: data.checkIn,
      _check_out: data.checkOut,
      _rooms: data.rooms,
      _guests: data.guests,
      _name: data.name,
      _phone: data.phone,
      _email: data.email,
      _note: data.note,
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
