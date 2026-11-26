import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ORDER_STATUS_LABELS, ORDER_STATUSES, orderTotal, validQuantity, validMoney, type OrderStatus } from "@/lib/smart-connect";
import { errText, NONE, useScBusinesses, useScProducts } from "./data";

/** Orders, production, dispatch and delivery of physical NFC / QR products. */
export function OrdersPanel() {
  const qc = useQueryClient();
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const productsQuery = useScProducts();
  const products = productsQuery.data ?? [];
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("open");
  const ordersQuery = useQuery({
    queryKey: ["sc", "orders"],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("physical_orders").select("*").order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });
  const orders = ordersQuery.data ?? [];
  const isLoading = ordersQuery.isLoading;
  const update = useMutation({
    mutationFn: async (p: { id: string; status?: OrderStatus; tracking?: string }) => {
      const { id, ...rest } = p;
      const { data, error } = await supabase.from("physical_orders").update(rest).eq("id", id).select("id").single();
      if (error || !data) throw error ?? new Error("Order was not updated");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sc"] }),
    onError: (e) => { toast.error(errText(e)); void qc.invalidateQueries({ queryKey: ["sc"] }); },
  });
  const shown = orders.filter((o) => filter === "all" || (filter === "open" ? !["delivered", "cancelled"].includes(o.status) : o.status === filter));
  const bizName = (id: string | null) => (id ? businesses.find((b) => b.id === id)?.name ?? `#${id}` : "");
  if (!readsReady([businessQuery, productsQuery, ordersQuery])) return <ReadState reads={[businessQuery, productsQuery, ordersQuery]} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="hero" onClick={() => setOpen(true)} disabled={!products.length}><Plus /> New order</Button>
        <Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="open">Open orders</SelectItem><SelectItem value="all">All orders</SelectItem>{ORDER_STATUSES.map((s) => <SelectItem key={s} value={s}>{ORDER_STATUS_LABELS[s]}</SelectItem>)}</SelectContent></Select>
      </div>
      {!products.length && <p className="text-sm text-muted-foreground">Add a product first in “Products & stock”.</p>}
      <div className="glass overflow-x-auto rounded-2xl">
        {isLoading ? <p className="p-4 text-muted-foreground">Loading…</p> : shown.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No orders here.</p> : (
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="p-3">Customer</th><th>Product</th><th>Qty</th><th>Total</th><th>Status</th><th>Tracking</th></tr></thead>
            <tbody>{shown.map((o) => (
              <tr key={o.id} className="border-t border-border/50">
                <td className="p-3"><p className="font-medium">{bizName(o.business_id) || o.customer_name || "—"}</p><p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString()}{o.notes ? ` · ${o.notes}` : ""}</p></td>
                <td>{products.find((p) => p.id === o.product_id)?.name ?? "—"}</td>
                <td>{o.quantity}</td>
                <td>₹{Number(o.total).toLocaleString("en-IN")}</td>
                <td><Select disabled={update.isPending} value={o.status} onValueChange={(v) => update.mutate({ id: o.id, status: v as OrderStatus })}><SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>{ORDER_STATUSES.map((s) => <SelectItem key={s} value={s}>{ORDER_STATUS_LABELS[s]}</SelectItem>)}</SelectContent></Select></td>
                <td><Input key={`${o.id}:${o.tracking}:${ordersQuery.dataUpdatedAt}`} disabled={update.isPending} className="h-8 w-40" defaultValue={o.tracking} placeholder="Courier / AWB" onBlur={(e) => e.target.value !== o.tracking && update.mutate({ id: o.id, tracking: e.target.value.slice(0, 120) })} /></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {open && <OrderDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function OrderDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const businessQuery = useScBusinesses();
  const businesses = businessQuery.data ?? [];
  const productsQuery = useScProducts();
  const products = productsQuery.data ?? [];
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [customer, setCustomer] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [qty, setQty] = useState(1);
  const product = products.find((p) => p.id === productId);
  const [price, setPrice] = useState(String(product?.price_inr ?? 0));
  const [notes, setNotes] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!validQuantity(qty, 100000) || !validMoney(price)) throw new Error("Enter a valid price and whole quantity between 1 and 100000");
      const { error } = await supabase.from("physical_orders").insert({ business_id: businessId, customer_name: customer.trim(), product_id: productId, quantity: qty, unit_price: Math.max(0, Number(price) || 0), notes: notes.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Order added"); qc.invalidateQueries({ queryKey: ["sc"] }); onClose(); },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>New order</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div><Label>Business</Label><Select value={businessId ?? NONE} onValueChange={(v) => setBusinessId(v === NONE ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={NONE}>Not a platform business</SelectItem>{businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name || `#${b.id}`}</SelectItem>)}</SelectContent></Select></div>
          {!businessId && <div><Label>Customer name</Label><Input value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={120} /></div>}
          <div><Label>Product</Label><Select value={productId} onValueChange={(v) => { setProductId(v); setPrice(String(products.find((p) => p.id === v)?.price_inr ?? 0)); }}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{products.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Quantity</Label><Input type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))} /></div>
            <div><Label>Unit price (₹)</Label><Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          </div>
          <p className="text-sm">Total: <b>₹{orderTotal(qty, Number(price) || 0).toLocaleString("en-IN")}</b></p>
          <div><Label>Notes</Label><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={!productId || !validQuantity(qty, 100000) || !validMoney(price) || (!businessId && !customer.trim()) || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="animate-spin" />} Add order</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
