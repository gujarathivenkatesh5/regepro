import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/crm-rules";
import type { LineItem } from "@/lib/ops-rules";

export type ItemRow = { product_id: string; name: string; hsn: string; qty: string; price: string; tax: string };
export type ProductOpt = { id: string; name: string; price: number; tax_rate: number; hsn: string; cost?: number };
export const blankItem: ItemRow = { product_id: "", name: "", hsn: "", qty: "1", price: "", tax: "18" };

export function toItemRows(items: unknown): ItemRow[] {
  const arr = Array.isArray(items) ? (items as Partial<LineItem>[]) : [];
  return arr.length ? arr.map((i) => ({ product_id: i.product_id ?? "", name: i.name ?? "", hsn: i.hsn ?? "", qty: String(i.qty ?? 1), price: String(i.price ?? 0), tax: String(i.tax ?? 0) })) : [{ ...blankItem }];
}
export function toLineItems(rows: ItemRow[]): LineItem[] {
  return rows.filter((r) => r.name.trim()).map((r) => ({
    ...(r.product_id ? { product_id: r.product_id } : {}), name: r.name.trim(), ...(r.hsn.trim() ? { hsn: r.hsn.trim() } : {}),
    qty: Number(r.qty) || 0, price: Number(r.price) || 0, tax: Number(r.tax) || 0,
  }));
}

export function LineItemsEditor({ rows, onChange, products, currency, readOnly, useCost }: {
  rows: ItemRow[]; onChange: (r: ItemRow[]) => void; products: ProductOpt[]; currency: string; readOnly?: boolean; useCost?: boolean;
}) {
  const set = (i: number, patch: Partial<ItemRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const pick = (i: number, id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) { set(i, { product_id: "" }); return; }
    set(i, { product_id: p.id, name: p.name, hsn: p.hsn, price: String(useCost ? p.cost ?? p.price : p.price), tax: String(p.tax_rate) });
  };
  return (
    <div className="grid gap-2">
      <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="p-2">Product</th><th className="p-2">Item</th><th className="w-24 p-2">HSN/SAC</th><th className="w-20 p-2">Qty</th><th className="w-28 p-2">Price</th><th className="w-20 p-2">GST %</th><th className="w-28 p-2 text-right">Amount</th><th className="w-10" /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                <td className="p-1">
                  <select aria-label={`Item ${i + 1} product`} disabled={readOnly} className="h-9 w-40 rounded-md border border-input bg-background px-2 text-sm" value={r.product_id} onChange={(e) => pick(i, e.target.value)}>
                    <option value="">Custom item</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </td>
                <td className="p-1"><Input aria-label={`Item ${i + 1} name`} readOnly={readOnly} maxLength={160} value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
                <td className="p-1"><Input aria-label={`Item ${i + 1} HSN`} readOnly={readOnly} maxLength={20} value={r.hsn} onChange={(e) => set(i, { hsn: e.target.value })} /></td>
                <td className="p-1"><Input aria-label={`Item ${i + 1} quantity`} readOnly={readOnly} inputMode="decimal" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                <td className="p-1"><Input aria-label={`Item ${i + 1} price`} readOnly={readOnly} inputMode="decimal" value={r.price} onChange={(e) => set(i, { price: e.target.value })} /></td>
                <td className="p-1"><Input aria-label={`Item ${i + 1} GST`} readOnly={readOnly} inputMode="decimal" value={r.tax} onChange={(e) => set(i, { tax: e.target.value })} /></td>
                <td className="p-2 text-right">{formatMoney(Math.round((Number(r.qty) || 0) * (Number(r.price) || 0) * 100) / 100, currency)}</td>
                <td className="p-1">{!readOnly && <Button type="button" size="icon" variant="ghost" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, j) => j !== i))}><X /></Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly && <Button type="button" size="sm" variant="glass" className="justify-self-start" disabled={rows.length >= 200} onClick={() => onChange([...rows, { ...blankItem }])}><Plus /> Add item</Button>}
    </div>
  );
}
