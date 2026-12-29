import { readAllPages } from "@/lib/complete-read";
import { ReadState, readsReady } from "./ReadState";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isLowStock, validMoney, PRODUCT_FORMATS, type ProductFormat } from "@/lib/smart-connect";
import { errText, useScProducts } from "./data";

type Product = Database["public"]["Tables"]["physical_products"]["Row"];
const REASONS = [
  { key: "received", label: "Received stock", sign: 1 },
  { key: "returned", label: "Returned", sign: 1 },
  { key: "used", label: "Used / issued", sign: -1 },
  { key: "damaged", label: "Damaged", sign: -1 },
  { key: "lost", label: "Lost", sign: -1 },
  { key: "adjustment", label: "Count adjustment (+/−)", sign: 0 },
] as const;

/** Product catalogue, pricing and physical stock (kept separate from code activation and chip encoding). */
export function ProductsPanel() {
  const productsQuery = useScProducts();
  const products = productsQuery.data ?? [];
  const isLoading = productsQuery.isLoading;
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  if (!readsReady([productsQuery])) return <ReadState reads={[productsQuery]} />;
  return (
    <div className="space-y-4">
      <Button variant="hero" onClick={() => setEdit("new")}><Plus /> New product</Button>
      <div className="glass overflow-x-auto rounded-2xl">
        {isLoading ? <p className="p-4 text-muted-foreground">Loading…</p> : products.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No products yet. Add NFC cards, stickers, QR stands and more.</p> : (
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="p-3">Product</th><th>Format</th><th>Price</th><th>In stock</th><th>Status</th><th /></tr></thead>
            <tbody>{products.map((p) => (
              <tr key={p.id} className="border-t border-border/50">
                <td className="p-3"><p className="font-medium">{p.name}</p>{p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}</td>
                <td>{PRODUCT_FORMATS.find((f) => f.key === p.format)?.label ?? p.format}</td>
                <td>₹{Number(p.price_inr).toLocaleString("en-IN")}</td>
                <td className={isLowStock(p) ? "font-medium text-destructive" : ""}>{p.stock_on_hand}{isLowStock(p) && " (low)"}</td>
                <td><Badge variant={p.is_active ? "default" : "secondary"}>{p.is_active ? "Selling" : "Hidden"}</Badge></td>
                <td className="whitespace-nowrap pr-3 text-right">
                  <Button size="sm" variant="glass" onClick={() => setStockFor(p)}>Stock</Button>{" "}
                  <Button size="sm" variant="ghost" aria-label="Edit" onClick={() => setEdit(p)}><Pencil /></Button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {edit && <ProductDialog product={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {stockFor && <StockDialog product={stockFor} onClose={() => setStockFor(null)} />}
    </div>
  );
}

function ProductDialog({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(product?.name ?? "");
  const [format, setFormat] = useState<ProductFormat>((product?.format as ProductFormat) ?? "nfc_card");
  const [description, setDescription] = useState(product?.description ?? "");
  const [price, setPrice] = useState(String(product?.price_inr ?? 0));
  const [low, setLow] = useState(String(product?.low_stock_at ?? 10));
  const [active, setActive] = useState(product?.is_active ?? true);
  const save = useMutation({
    mutationFn: async () => {
      if (!validMoney(price) || !Number.isInteger(Number(low)) || Number(low) < 0) throw new Error("Enter a valid price and whole low-stock threshold");
      const row = { name: name.trim(), format, description: description.trim(), price_inr: Math.max(0, Number(price) || 0), low_stock_at: Math.max(0, Math.round(Number(low) || 0)), is_active: active };
      const { error } = product ? await supabase.from("physical_products").update(row).eq("id", product.id) : await supabase.from("physical_products").insert(row);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Product saved"); qc.invalidateQueries({ queryKey: ["sc"] }); onClose(); },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{product ? "Edit product" : "New product"}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
          <div><Label>Format</Label>
            <Select value={format} onValueChange={(v) => setFormat(v as ProductFormat)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRODUCT_FORMATS.map((f) => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Description / print specs</Label><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Size, material, chip type (e.g. NTAG215), finish…" /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Price (₹)</Label><Input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
            <div><Label>Low-stock alert at</Label><Input type="number" min={0} value={low} onChange={(e) => setLow(e.target.value)} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={active} onCheckedChange={setActive} /> Available for orders</label>
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="hero" disabled={!name.trim() || !validMoney(price) || !Number.isInteger(Number(low)) || Number(low) < 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StockDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState<(typeof REASONS)[number]["key"]>("received");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const movesQuery = useQuery({
    queryKey: ["sc", "stock", product.id],
    queryFn: async () => {
      return readAllPages((from, to) => supabase.from("physical_stock_movements").select("*").eq("product_id", product.id).order("created_at", { ascending: false }).order("id").range(from, to));
    },
  });
  const productsQuery = useScProducts();
  const current = productsQuery.data?.find((row) => row.id === product.id) ?? product;
  const moves = movesQuery.data ?? [];
  const r = REASONS.find((x) => x.key === reason) ?? REASONS[0];
  const n = Math.round(Number(qty) || 0);
  const change = r.sign === 0 ? n : r.sign * Math.abs(n);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("physical_stock_movements").insert({ product_id: product.id, change, reason, note: note.trim() });
      if (error) throw new Error(error.message.includes("stock_on_hand") ? "Stock can't go below zero" : error.message);
    },
    onSuccess: () => { toast.success("Stock updated"); setQty(""); setNote(""); qc.invalidateQueries({ queryKey: ["sc"] }); },
    onError: (e) => toast.error(errText(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Stock — {product.name}</DialogTitle></DialogHeader>
        {!readsReady([movesQuery, productsQuery]) ? <ReadState reads={[movesQuery, productsQuery]} /> : <div className="grid gap-3 text-sm">
          <p>In stock: <b>{current.stock_on_hand}</b></p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Movement</Label><Select value={reason} onValueChange={(v) => setReason(v as typeof reason)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{REASONS.map((x) => <SelectItem key={x.key} value={x.key}>{x.label}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Quantity</Label><Input type="number" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
          </div>
          <div><Label>Note</Label><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></div>
          <Button variant="hero" disabled={change === 0 || !Number.isInteger(Number(qty)) || !Number.isFinite(Number(qty)) || save.isPending} onClick={() => save.mutate()}>Record {change > 0 ? `+${change}` : change}</Button>
          <ul className="space-y-1">{moves.map((m) => <li key={m.id} className="flex justify-between gap-2 border-t border-border/50 pt-1"><span>{REASONS.find((x) => x.key === m.reason)?.label ?? m.reason}{m.note ? ` · ${m.note}` : ""}</span><span className={m.change < 0 ? "text-destructive" : ""}>{m.change > 0 ? `+${m.change}` : m.change} · {new Date(m.created_at).toLocaleDateString()}</span></li>)}</ul>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
