import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/crm-rules";

type Item = { name: string; hsn?: string; qty: number; price: number; tax: number; amount?: number };
export type PrintDoc = {
  title: string; number: string; date: string; due?: string | null; currency: string;
  seller: { name: string; lines: string[]; gstin?: string; logo?: string };
  party?: { label: string; name: string; lines: string[]; gstin?: string } | null;
  items: Item[]; totals: [string, number, boolean?][]; notes?: string; terms?: string; footer?: string;
};

export function DocPrint({ doc }: { doc: PrintDoc }) {
  return (
    <div className="min-h-screen bg-background py-8 print:bg-card print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl justify-end px-4 print:hidden">
        <Button variant="hero" onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
      </div>
      <article className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-8 text-card-foreground print:rounded-none print:border-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {doc.seller.logo && <img src={doc.seller.logo} alt="" className="mb-2 h-12 w-auto" />}
            <h1 className="text-xl font-bold">{doc.seller.name}</h1>
            {doc.seller.lines.filter(Boolean).map((l) => <p key={l} className="text-sm text-muted-foreground">{l}</p>)}
            {doc.seller.gstin && <p className="text-sm">GSTIN: <span className="font-mono">{doc.seller.gstin}</span></p>}
          </div>
          <div className="text-right">
            <p className="text-2xl font-bold">{doc.title}</p>
            <p className="font-mono">{doc.number}</p>
            <p className="text-sm text-muted-foreground">Date {doc.date}</p>
            {doc.due && <p className="text-sm text-muted-foreground">Due {doc.due}</p>}
          </div>
        </header>
        {doc.party && (
          <section className="mt-6 text-sm">
            <p className="text-xs uppercase text-muted-foreground">{doc.party.label}</p>
            <p className="font-medium">{doc.party.name}</p>
            {doc.party.lines.filter(Boolean).map((l) => <p key={l} className="text-muted-foreground">{l}</p>)}
            {doc.party.gstin && <p>GSTIN: <span className="font-mono">{doc.party.gstin}</span></p>}
          </section>
        )}
        <div className="mt-6 min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] tabular-nums text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground"><tr><th className="py-2">Item</th><th className="py-2">HSN/SAC</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Rate</th><th className="py-2 text-right">GST</th><th className="py-2 text-right">Amount</th></tr></thead>
          <tbody>
            {doc.items.map((i, n) => (
              <tr key={n} className="border-b border-border/60 align-top">
                <td className="py-2">{i.name}</td><td className="py-2 font-mono text-xs">{i.hsn ?? ""}</td>
                <td className="py-2 text-right">{i.qty}</td><td className="py-2 text-right">{formatMoney(i.price, doc.currency)}</td>
                <td className="py-2 text-right">{i.tax}%</td><td className="py-2 text-right">{formatMoney(i.amount ?? Math.round(i.qty * i.price * 100) / 100, doc.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <dl className="ml-auto mt-4 grid w-full max-w-72 grid-cols-2 gap-1 tabular-nums text-sm">
          {doc.totals.map(([l, v, bold]) => <div key={l} className="contents"><dt className={bold ? "font-bold" : ""}>{l}</dt><dd className={`text-right ${bold ? "font-bold" : ""}`}>{formatMoney(v, doc.currency)}</dd></div>)}
        </dl>
        {doc.notes && <p className="mt-6 whitespace-pre-wrap text-sm">{doc.notes}</p>}
        {doc.terms && <p className="mt-4 whitespace-pre-wrap text-xs text-muted-foreground">{doc.terms}</p>}
        {doc.footer && <p className="mt-8 text-center text-xs text-muted-foreground">{doc.footer}</p>}
      </article>
    </div>
  );
}
