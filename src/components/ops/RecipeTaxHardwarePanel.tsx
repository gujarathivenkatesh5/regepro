import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Printer, Receipt, Scale } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/manage/shared";
import {
  getOpsWorkspace,
  markPrinterTestPrinted,
  saveHardwarePrinter,
  saveRecipe,
  saveTaxConfig,
} from "@/lib/ops-suite.functions";
import { useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";

export function RecipeTaxHardwarePanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt = bizLocale.format;
  const [busy, setBusy] = useState(false);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveRecipeFn = useServerFn(saveRecipe);
  const saveTaxFn = useServerFn(saveTaxConfig);
  const savePrinterFn = useServerFn(saveHardwarePrinter);
  const testPrintFn = useServerFn(markPrinterTestPrinted);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const d = q.data;
  const [recipeForm, setRecipeForm] = useState({
    catalogItemId: "",
    productId: "",
    qtyPerServing: "0.2",
    unit: "kg",
    costPerUnit: "120",
    wastagePct: "5",
  });
  const [taxForm, setTaxForm] = useState({
    legalName: "",
    gstin: "",
    defaultTaxRate: "5",
    pricesIncludeTax: false,
    interstateMode: false,
    serviceChargeEnabled: false,
    serviceChargePct: "0",
    invoicePrefix: "INV",
  });
  useEffect(() => {
    const tc = d?.taxConfig;
    if (!tc) return;
    setTaxForm({
      legalName: tc.legal_name ?? "",
      gstin: tc.gstin ?? "",
      defaultTaxRate: String(tc.default_tax_rate ?? 5),
      pricesIncludeTax: Boolean(tc.prices_include_tax),
      interstateMode: Boolean(tc.interstate_mode),
      serviceChargeEnabled: Boolean(tc.service_charge_enabled),
      serviceChargePct: String(tc.service_charge_pct ?? 0),
      invoicePrefix: tc.invoice_prefix ?? "INV",
    });
  }, [d?.taxConfig]);
  const [printerForm, setPrinterForm] = useState({
    name: "",
    role: "receipt" as "receipt" | "kitchen" | "bar" | "invoice_a4" | "label",
    paperWidth: "80mm" as "58mm" | "80mm" | "A4",
    connectionMode: "browser_print" as "browser_print" | "local_bridge" | "network_escpos",
    endpoint: "",
  });

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const orders = d?.orders ?? [];
    const rows = [
      ["OrderNo", "Date", "Type", "Table", "Subtotal", "GST", "GrandTotal", "PaymentStatus"],
      ...orders.map((o) => [
        String(o.order_no),
        o.created_at.slice(0, 10),
        o.order_type,
        o.table_label,
        o.subtotal.toFixed(2),
        o.tax_total.toFixed(2),
        Number(o.grand_total || o.subtotal || 0).toFixed(2),
        o.payment_status,
      ]),
    ];
    const csv = rows
      .map((r) =>
        r
          .map((v) => {
            const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
            return `"${safe.replace(/"/g, '""')}"`;
          })
          .join(","),
      )
      .join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reviewgeniepro-ops-sales-${businessId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load recipes, tax settings, and hardware."}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Total Sales</p>
          <p className="text-xl font-bold tabular-nums">
            {fmt(d?.analytics.totalSales ?? 0)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Orders</p>
          <p className="text-xl font-bold tabular-nums">{d?.analytics.orderCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Avg Order Value</p>
          <p className="text-xl font-bold tabular-nums">
            {fmt(d?.analytics.avgOrderValue ?? 0)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Avg Kitchen Prep</p>
          <p className="text-xl font-bold tabular-nums">{d?.analytics.avgPrepMin ?? 0} min</p>
        </div>
      </div>

      <SectionCard
        title="Recipes & Automatic Stock Deduction"
        description="Link menu items to inventory products. Completed POS orders deduct ingredient quantities once (idempotency-protected)."
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <select
            className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
            value={recipeForm.catalogItemId}
            onChange={(e) => setRecipeForm({ ...recipeForm, catalogItemId: e.target.value })}
          >
            <option value="">Select menu item</option>
            {(d?.menu ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <select
            className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
            value={recipeForm.productId}
            onChange={(e) => setRecipeForm({ ...recipeForm, productId: e.target.value })}
          >
            <option value="">Ingredient (from Products)</option>
            {(d?.products ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.stock_qty} {p.unit})
              </option>
            ))}
          </select>
          <Input
            type="number"
            step="0.01"
            placeholder="Qty/serving"
            value={recipeForm.qtyPerServing}
            onChange={(e) => setRecipeForm({ ...recipeForm, qtyPerServing: e.target.value })}
          />
          <Button
            variant="hero"
            disabled={busy || !recipeForm.catalogItemId || !recipeForm.productId}
            onClick={() =>
              void run(
                () =>
                  saveRecipeFn({
                    data: {
                      businessId,
                      catalogItemId: recipeForm.catalogItemId,
                      wastagePct: Number(recipeForm.wastagePct) || 0,
                      ingredients: [
                        {
                          productId: recipeForm.productId,
                          qtyPerServing: Number(recipeForm.qtyPerServing) || 0.1,
                          unit: recipeForm.unit,
                          costPerUnit: Number(recipeForm.costPerUnit) || 0,
                        },
                      ],
                    },
                  }),
                "Recipe saved & linked to stock ledger",
              )
            }
          >
            <Scale className="size-3.5" /> Save
          </Button>
        </div>
        {(d?.recipes ?? []).length > 0 && (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {d!.recipes.map((r) => {
              const item = d!.menu.find((m) => m.id === r.catalog_item_id);
              return (
                <div key={r.id} className="rounded-xl border border-border bg-card p-3 text-xs">
                  <p className="font-semibold">{item?.name ?? r.catalog_item_id}</p>
                  <p className="text-muted-foreground tabular-nums">
                    Est. cost {fmt(Number(r.estimated_cost))}/serving · Wastage{" "}
                    {r.wastage_pct}% · {r.ingredients.length} ingredient(s)
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="GST & Tax Configuration"
          description="Configurable tax slabs — never hardcoded. Ordinary PDF invoices are not government e-invoicing until a GST ASP/GSP is connected."
        >
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="text-[11px]">Legal business name</Label>
              <Input
                value={taxForm.legalName}
                onChange={(e) => setTaxForm({ ...taxForm, legalName: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-[11px]">GSTIN</Label>
              <Input
                placeholder="22AAAAA0000A1Z5"
                value={taxForm.gstin}
                onChange={(e) => setTaxForm({ ...taxForm, gstin: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-[11px]">Default GST %</Label>
              <Input
                type="number"
                value={taxForm.defaultTaxRate}
                onChange={(e) => setTaxForm({ ...taxForm, defaultTaxRate: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-[11px]">Invoice prefix</Label>
              <Input
                value={taxForm.invoicePrefix}
                onChange={(e) => setTaxForm({ ...taxForm, invoicePrefix: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-[11px]">Service charge %</Label>
              <Input
                type="number"
                value={taxForm.serviceChargePct}
                onChange={(e) => setTaxForm({ ...taxForm, serviceChargePct: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={taxForm.pricesIncludeTax}
                onChange={(e) => setTaxForm({ ...taxForm, pricesIncludeTax: e.target.checked })}
              />
              Prices include GST
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={taxForm.interstateMode}
                onChange={(e) => setTaxForm({ ...taxForm, interstateMode: e.target.checked })}
              />
              Inter-state (IGST)
            </label>
          </div>
          <Button
            className="mt-3"
            variant="hero"
            disabled={busy}
            onClick={() =>
              void run(
                () => {
                  const parsedTax =
                    taxForm.defaultTaxRate.trim() === "" ? Number.NaN : Number(taxForm.defaultTaxRate);
                  const parsedSc =
                    taxForm.serviceChargePct.trim() === ""
                      ? Number.NaN
                      : Number(taxForm.serviceChargePct);
                  return saveTaxFn({
                    data: {
                      businessId,
                      legalName: taxForm.legalName,
                      gstin: taxForm.gstin,
                      defaultTaxRate: Number.isFinite(parsedTax) ? parsedTax : 5,
                      pricesIncludeTax: taxForm.pricesIncludeTax,
                      interstateMode: taxForm.interstateMode,
                      serviceChargeEnabled: Number.isFinite(parsedSc) && parsedSc > 0,
                      serviceChargePct: Number.isFinite(parsedSc) ? parsedSc : 0,
                      invoicePrefix: taxForm.invoicePrefix || "INV",
                    },
                  });
                },
                "GST configuration saved",
              )
            }
          >
            <Receipt className="size-3.5" /> Save Tax Config
          </Button>
        </SectionCard>

        <SectionCard
          title="Hardware Printers & Test Print"
          description="Browser printing works immediately on all devices. Direct USB/Bluetooth ESC/POS requires a local print bridge."
        >
          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <Input
              className="sm:col-span-2"
              placeholder="Printer name (e.g. Counter 80mm)"
              value={printerForm.name}
              onChange={(e) => setPrinterForm({ ...printerForm, name: e.target.value })}
            />
            <select
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
              value={printerForm.role}
              onChange={(e) =>
                setPrinterForm({ ...printerForm, role: e.target.value as typeof printerForm.role })
              }
            >
              <option value="receipt">Receipt</option>
              <option value="kitchen">Kitchen (KOT)</option>
              <option value="bar">Bar (BOT)</option>
              <option value="invoice_a4">A4 Invoice</option>
              <option value="label">Barcode Label</option>
            </select>
            <select
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
              value={printerForm.paperWidth}
              onChange={(e) =>
                setPrinterForm({
                  ...printerForm,
                  paperWidth: e.target.value as typeof printerForm.paperWidth,
                })
              }
            >
              <option value="58mm">58mm thermal</option>
              <option value="80mm">80mm thermal</option>
              <option value="A4">A4 sheet</option>
            </select>
            <select
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:col-span-2 sm:text-xs"
              value={printerForm.connectionMode}
              onChange={(e) =>
                setPrinterForm({
                  ...printerForm,
                  connectionMode: e.target.value as typeof printerForm.connectionMode,
                })
              }
            >
              <option value="browser_print">Browser Print (ready on all OS)</option>
              <option value="local_bridge">Local Print Bridge (requires agent)</option>
              <option value="network_escpos">Network ESC/POS IP (LAN bridge)</option>
            </select>
          </div>
          <Button
            className="mt-3"
            variant="hero"
            disabled={busy || !printerForm.name.trim()}
            onClick={() =>
              void run(
                () =>
                  savePrinterFn({
                    data: { businessId, ...printerForm, name: printerForm.name.trim() },
                  }).then(() => setPrinterForm({ ...printerForm, name: "" })),
                "Printer profile saved",
              )
            }
          >
            Add printer
          </Button>
          <div className="mt-3 space-y-2 text-xs">
            {(d?.printers ?? []).map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {p.name} ({p.paper_width})
                  </p>
                  <p className="text-muted-foreground">
                    {p.role} · {p.connection_mode.replace(/_/g, " ")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-[11px]"
                  onClick={() =>
                    void run(
                      () =>
                        testPrintFn({ data: { businessId, printerId: p.id } }).then(() =>
                          window.print(),
                        ),
                      "Test print triggered",
                    )
                  }
                >
                  <Printer className="size-3" /> Test
                </Button>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Operations Analytics & Export"
        description="Payment breakdown, popular items, and CSV export."
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex flex-wrap gap-2">
            {(d?.analytics.paymentBreakdown ?? []).map((pb) => (
              <Badge key={pb.method} variant="outline" className="uppercase tabular-nums">
                {pb.method}: {fmt(pb.amount)}
              </Badge>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="size-3.5" /> Export Orders CSV
          </Button>
        </div>
        {(d?.analytics.popularItems ?? []).length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            {d!.analytics.popularItems.map((it) => (
              <div key={it.name} className="rounded-xl border border-border bg-card p-3">
                <p className="truncate font-semibold">{it.name}</p>
                <p className="text-muted-foreground tabular-nums">
                  {it.qty} sold · {fmt(it.revenue)}
                </p>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function OpsRecipesReportsScreen(props: ModuleScreenProps) {
  return <RecipeTaxHardwarePanel businessId={props.businessId} />;
}
