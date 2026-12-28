import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { nextOrderStatus, ORDER_LABELS, ORDER_MODES, type OrderMode, type OrderStatus } from "@/lib/operations";
import { getKotStatusesForOrders } from "@/lib/ops-suite.functions";
import { TICKET_STATUS_META } from "@/lib/ops-suite-rules";
import { errMsg } from "./ShareLink";
import { useBusinessLocale } from "@/components/ops/common";

const ACTIVE: OrderStatus[] = ["placed", "accepted", "preparing", "ready", "served"];

/** Kitchen / counter board: new orders appear automatically (checks every 10 seconds). */
export function OrdersTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const [view, setView] = useState<"live" | "today" | "all">("live");
  const { data: orders = [], error, isLoading, refetch, dataUpdatedAt } = useQuery({
    queryKey: ["ops", "orders", businessId, view],
    refetchInterval: view === "live" ? 10000 : false,
    queryFn: async () => {
      let q = supabase.from("customer_orders").select("*").eq("business_id", businessId).order("created_at", { ascending: view === "live" }).limit(300);
      if (view === "live") q = q.in("status", ACTIVE);
      if (view === "today") q = q.gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString());
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });
  const kotFn = useServerFn(getKotStatusesForOrders);
  const orderIds = orders.map((o) => o.id);
  const kotQ = useQuery({
    queryKey: ["order-kot-badges", businessId, orderIds.join(",")],
    enabled: orderIds.length > 0,
    refetchInterval: view === "live" ? 10000 : false,
    queryFn: () => kotFn({ data: { businessId, orderIds } }),
  });
  const setStatus = useMutation({
    mutationFn: async (p: { id: string; status: OrderStatus }) => {
      const { error } = await supabase.from("customer_orders").update({ status: p.status }).eq("id", p.id).eq("business_id", businessId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] });
      void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const orderTotal = (o: (typeof orders)[number]) =>
    Number((o as { grand_total?: number | string | null; subtotal: number | string }).grand_total || o.subtotal);
  const done = orders.filter((o) => o.status !== "cancelled");
  const takings = done.reduce((a, o) => a + orderTotal(o), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-2xl font-bold">Orders &amp; kitchen</h2><p className="text-muted-foreground">Move each order along as it's prepared. Customers see the status on their phone.</p></div>
        <Select value={view} onValueChange={(v) => setView(v as typeof view)}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="live">Open orders (live)</SelectItem><SelectItem value="today">Today</SelectItem><SelectItem value="all">Recent (all)</SelectItem></SelectContent></Select>
      </div>
      {view !== "live" && <p className="text-sm text-muted-foreground">{done.length} orders · {fmt(takings)} (cancelled orders not counted)</p>}
      {view === "live" && <p className="text-xs text-muted-foreground">Last checked {new Date(dataUpdatedAt || Date.now()).toLocaleTimeString()}</p>}
      {error ? <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm"><span>Could not load orders.</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div> : isLoading ? <p className="text-muted-foreground">Loading…</p> : orders.length === 0 ? <p className="glass rounded-2xl p-4 text-sm text-muted-foreground">No orders here yet.</p> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{orders.map((o) => {
          const items = (o.items as { name: string; qty: number; price: number }[]) ?? [];
          const next = nextOrderStatus(o.status as OrderStatus, o.mode as OrderMode);
          return (
            <div key={o.id} className="glass space-y-2 rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div><p className="font-display text-xl font-bold">#{o.order_no}</p><p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {o.table_label ? `Table ${o.table_label}` : ORDER_MODES[o.mode as OrderMode]}</p></div>
                <Badge variant={o.status === "placed" ? "default" : "secondary"}>{ORDER_LABELS[o.status as OrderStatus]}</Badge>
              </div>
              <ul className="text-sm">{items.map((i, n) => <li key={n} className="flex justify-between gap-2"><span>{i.qty} × {i.name}</span><span className="text-muted-foreground">{fmt(i.price * i.qty)}</span></li>)}</ul>
              {(kotQ.data?.[o.id] ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {(kotQ.data?.[o.id] ?? []).map((b) => {
                    const meta = TICKET_STATUS_META[b.status] ?? TICKET_STATUS_META.new;
                    return (
                      <Badge key={b.ticket_no} variant="outline" className={`text-[10px] ${meta.badgeClass}`}>
                        {b.ticket_no} · {b.station_name}: {meta.label}
                      </Badge>
                    );
                  })}
                </div>
              )}
              {o.note && <p className="rounded-lg bg-accent/40 p-2 text-sm">Note: {o.note}</p>}
              {(o.customer_name || o.customer_phone) && <p className="text-xs text-muted-foreground">{o.customer_name} {o.customer_phone && <a className="underline" href={`tel:${o.customer_phone}`}>{o.customer_phone}</a>}</p>}
              {o.address && <p className="text-xs text-muted-foreground">Deliver to: {o.address}</p>}
              <p className="flex justify-between border-t border-border/50 pt-2 font-semibold"><span>Total</span><span>{fmt(orderTotal(o))}</span></p>
              <div className="flex flex-wrap gap-2">
                {next && <Button size="sm" variant="hero" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: o.id, status: next })}>{setStatus.isPending && <Loader2 className="animate-spin" />} Mark {ORDER_LABELS[next].toLowerCase()}</Button>}
                {o.status !== "cancelled" && o.status !== "completed" && <Button size="sm" variant="ghost" onClick={() => confirm(`Cancel order #${o.order_no}?`) && setStatus.mutate({ id: o.id, status: "cancelled" })}>Cancel</Button>}
              </div>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}
