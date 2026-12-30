import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Pencil, Plus, Printer, Receipt, Scale, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import {
  deleteHardwarePrinter,
  deleteRecipe,
  getOpsWorkspace,
  markPrinterTestPrinted,
  saveHardwarePrinter,
  saveRecipe,
  saveTaxConfig,
  type HardwarePrinterRow,
  type RecipeRow,
} from "@/lib/ops-suite.functions";
import { useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";
import { ThermalPrinterSettingsDialog } from "./ThermalPrinterSettingsDialog";
import { printTestThermalTicket } from "@/lib/thermal-printer-client";

export function RecipeTaxHardwarePanel({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const isFood = catMeta.isFood;
  const fmt = bizLocale.format;
  const [busy, setBusy] = useState(false);
  const [printerSetupOpen, setPrinterSetupOpen] = useState(false);

  const loadFn = useServerFn(getOpsWorkspace);
  const saveRecipeFn = useServerFn(saveRecipe);
  const deleteRecipeFn = useServerFn(deleteRecipe);
  const saveTaxFn = useServerFn(saveTaxConfig);
  const savePrinterFn = useServerFn(saveHardwarePrinter);
  const deletePrinterFn = useServerFn(deleteHardwarePrinter);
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

  const [editRecipe, setEditRecipe] = useState<{
    id: string;
    catalogItemId: string;
    itemName: string;
    yieldQty: string;
    wastagePct: string;
    notes: string;
    ingredients: {
      key: string;
      productId: string;
      qtyPerServing: string;
      unit: string;
      costPerUnit: string;
    }[];
  } | null>(null);

  const [editPrinter, setEditPrinter] = useState<{
    id: string;
    name: string;
    role: HardwarePrinterRow["role"];
    paperWidth: HardwarePrinterRow["paper_width"];
    connectionMode: HardwarePrinterRow["connection_mode"];
    endpoint: string;
    stationId: string | null;
    active: boolean;
  } | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: "recipe"; id: string; label: string }
    | { kind: "printer"; id: string; label: string }
    | null
  >(null);

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(msg);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  function openEditRecipe(r: RecipeRow) {
    const item = d?.menu.find((m) => m.id === r.catalog_item_id);
    const firstProd = d?.products[0];
    setEditRecipe({
      id: r.id,
      catalogItemId: r.catalog_item_id,
      itemName: item?.name ?? r.catalog_item_id,
      yieldQty: String(r.yield_qty ?? 1),
      wastagePct: String(r.wastage_pct ?? 0),
      notes: r.notes ?? "",
      ingredients:
        r.ingredients.length > 0
          ? r.ingredients.map((ing, idx) => ({
              key: ing.id || `ing-${idx}`,
              productId: ing.product_id,
              qtyPerServing: String(ing.qty_per_serving),
              unit: ing.unit || "unit",
              costPerUnit: String(ing.cost_per_unit ?? 0),
            }))
          : [
              {
                key: `new-${Date.now()}`,
                productId: firstProd?.id ?? "",
                qtyPerServing: "1",
                unit: firstProd?.unit || "unit",
                costPerUnit: String(firstProd?.cost ?? 0),
              },
            ],
    });
  }

  function openEditPrinter(p: HardwarePrinterRow) {
    setEditPrinter({
      id: p.id,
      name: p.name,
      role: p.role,
      paperWidth: p.paper_width,
      connectionMode: p.connection_mode,
      endpoint: p.endpoint ?? "",
      stationId: p.station_id ?? null,
      active: Boolean(p.active),
    });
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
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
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
          <p className="text-xs text-muted-foreground">
            {isFood ? "Avg Kitchen Prep" : "Avg Prep Time"}
          </p>
          <p className="text-xl font-bold tabular-nums">{d?.analytics.avgPrepMin ?? 0} min</p>
        </div>
      </div>

      <SectionCard
        title="Recipes & Automatic Stock Deduction"
        description={
          isFood
            ? "Link menu items to inventory products. Completed POS orders deduct ingredient quantities once (idempotency-protected)."
            : "Link catalogue items or services to inventory consumables. Completed orders deduct stock quantities once (idempotency-protected)."
        }
      >
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-1">
            <Label htmlFor="rec-menu-item" className="text-[11px] font-medium text-muted-foreground">
              {isFood ? "Menu dish" : "Service / item"} *
            </Label>
            <select
              id="rec-menu-item"
              aria-label="Menu item"
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
              value={(d?.menu ?? []).some((m) => m.id === recipeForm.catalogItemId) ? recipeForm.catalogItemId : ""}
              onChange={(e) => setRecipeForm({ ...recipeForm, catalogItemId: e.target.value })}
            >
              <option value="">Select {isFood ? "menu item" : "catalogue item"}</option>
              {(d?.menu ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-ing-prod" className="text-[11px] font-medium text-muted-foreground">
              Ingredient / consumable *
            </Label>
            <select
              id="rec-ing-prod"
              aria-label="Ingredient product"
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
              value={(d?.products ?? []).some((p) => p.id === recipeForm.productId) ? recipeForm.productId : ""}
              onChange={(e) => setRecipeForm({ ...recipeForm, productId: e.target.value })}
            >
              <option value="">Ingredient (from Products)</option>
              {(d?.products ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.stock_qty} {p.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rec-qty" className="text-[11px] font-medium text-muted-foreground">
              Qty per serving / use
            </Label>
            <Input
              id="rec-qty"
              type="number"
              step="0.01"
              placeholder="Qty/serving"
              value={recipeForm.qtyPerServing}
              onChange={(e) => setRecipeForm({ ...recipeForm, qtyPerServing: e.target.value })}
            />
          </div>
          <Button
            type="button"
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
              const label = item?.name ?? r.catalog_item_id;
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{label}</p>
                    <p className="text-muted-foreground tabular-nums">
                      Est. cost {fmt(Number(r.estimated_cost))}/serving · Yield {r.yield_qty} ·
                      Wastage {r.wastage_pct}% · {r.ingredients.length} ingredient(s)
                    </p>
                    {r.notes && <p className="mt-0.5 truncate text-muted-foreground">{r.notes}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-8 px-2"
                      aria-label={`Edit recipe for ${label}`}
                      disabled={busy}
                      onClick={() => openEditRecipe(r)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-8 px-2 text-destructive hover:text-destructive"
                      aria-label={`Delete recipe for ${label}`}
                      disabled={busy}
                      onClick={() => setConfirmDelete({ kind: "recipe", id: r.id, label })}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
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
            type="button"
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
          description="Pocket 58mm, Counter 80mm, A4/A5, custom width, custom receipt lines, Bluetooth BLE & USB/Serial ESC/POS printing work across all devices."
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPrinterSetupOpen(true)}
            >
              <Printer className="size-3.5" /> 58mm Pocket &amp; Custom Additional
            </Button>
          }
        >
          <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
            <div className="grid gap-1 sm:col-span-2">
              <Label htmlFor="hw-pr-name" className="text-[11px] font-medium text-muted-foreground">
                Printer profile name *
              </Label>
              <Input
                id="hw-pr-name"
                placeholder="Printer name (e.g. Counter 80mm)"
                value={printerForm.name}
                onChange={(e) => setPrinterForm({ ...printerForm, name: e.target.value })}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hw-pr-role" className="text-[11px] font-medium text-muted-foreground">
                Printer role
              </Label>
              <select
                id="hw-pr-role"
                aria-label="Printer role"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={printerForm.role}
                onChange={(e) =>
                  setPrinterForm({ ...printerForm, role: e.target.value as typeof printerForm.role })
                }
              >
                <option value="receipt">Receipt</option>
                <option value="kitchen">{isFood ? "Kitchen (KOT)" : "Prep Station"}</option>
                <option value="bar">{isFood ? "Bar (BOT)" : "Counter / Beverage"}</option>
                <option value="invoice_a4">A4 Invoice</option>
                <option value="label">Barcode Label</option>
              </select>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="hw-pr-width" className="text-[11px] font-medium text-muted-foreground">
                Paper width
              </Label>
              <select
                id="hw-pr-width"
                aria-label="Paper width"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
                value={printerForm.paperWidth}
                onChange={(e) =>
                  setPrinterForm({
                    ...printerForm,
                    paperWidth: e.target.value as typeof printerForm.paperWidth,
                  })
                }
              >
                <option value="58mm">58mm pocket thermal</option>
                <option value="80mm">80mm counter thermal</option>
                <option value="A4">A4 sheet</option>
              </select>
            </div>
            <div className="grid gap-1 sm:col-span-2">
              <Label htmlFor="hw-pr-conn" className="text-[11px] font-medium text-muted-foreground">
                Connection mode
              </Label>
              <select
                id="hw-pr-conn"
                aria-label="Connection mode"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-card px-2 text-base sm:text-xs"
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
            <div className="grid gap-1 sm:col-span-2">
              <Label htmlFor="hw-pr-ep" className="text-[11px] font-medium text-muted-foreground">
                IP / bridge endpoint (optional)
              </Label>
              <Input
                id="hw-pr-ep"
                placeholder="Optional IP / bridge endpoint (e.g. 192.168.1.50:9100)"
                aria-label="Printer endpoint"
                value={printerForm.endpoint}
                onChange={(e) => setPrinterForm({ ...printerForm, endpoint: e.target.value })}
              />
            </div>
          </div>
          <Button
            type="button"
            className="mt-3"
            variant="hero"
            disabled={busy || !printerForm.name.trim()}
            onClick={() =>
              void run(
                () =>
                  savePrinterFn({
                    data: {
                      businessId,
                      ...printerForm,
                      name: printerForm.name.trim(),
                      endpoint: printerForm.endpoint.trim(),
                    },
                  }).then(() => setPrinterForm({ ...printerForm, name: "", endpoint: "" })),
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold">
                      {p.name} ({p.paper_width})
                    </p>
                    {!p.active && <Badge variant="secondary">Inactive</Badge>}
                  </div>
                  <p className="truncate text-muted-foreground">
                    {p.role} · {p.connection_mode.replace(/_/g, " ")}
                    {p.endpoint ? ` · ${p.endpoint}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-[11px]"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          testPrintFn({ data: { businessId, printerId: p.id } }).then(() =>
                            printTestThermalTicket(
                              businessId,
                              {
                                businessName: taxForm.legalName || bizLocale.businessName,
                                taxId: taxForm.gstin,
                                currency: bizLocale.currency,
                                locale: bizLocale.locale,
                              },
                              {
                                preset:
                                  p.paper_width === "58mm"
                                    ? "pocket_58"
                                    : p.paper_width === "A4"
                                      ? "a4"
                                      : "counter_80",
                              },
                            ),
                          ),
                        `Test slip sent (${p.paper_width})`,
                      )
                    }
                  >
                    <Printer className="size-3" /> Test
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2"
                    aria-label={`Edit printer ${p.name}`}
                    disabled={busy}
                    onClick={() => openEditPrinter(p)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-destructive hover:text-destructive"
                    aria-label={`Delete printer ${p.name}`}
                    disabled={busy}
                    onClick={() => setConfirmDelete({ kind: "printer", id: p.id, label: p.name })}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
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
          <Button type="button" size="sm" variant="outline" onClick={exportCsv}>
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

      {/* ---------- EDIT RECIPE DIALOG ---------- */}
      <Dialog open={editRecipe !== null} onOpenChange={(o) => !o && setEditRecipe(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Edit Recipe{editRecipe ? ` — ${editRecipe.itemName}` : ""}</DialogTitle>
            <DialogDescription>
              Update yield, wastage percentage, notes, and linked stock ingredients.
            </DialogDescription>
          </DialogHeader>
          {editRecipe && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-recipe-yield">Yield qty (servings)</Label>
                  <Input
                    id="edit-recipe-yield"
                    type="number"
                    min={0.01}
                    max={1000}
                    step="0.1"
                    value={editRecipe.yieldQty}
                    onChange={(e) => setEditRecipe({ ...editRecipe, yieldQty: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-recipe-waste">Wastage % (0–50)</Label>
                  <Input
                    id="edit-recipe-waste"
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    value={editRecipe.wastagePct}
                    onChange={(e) => setEditRecipe({ ...editRecipe, wastagePct: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-recipe-notes">Recipe notes</Label>
                <Textarea
                  id="edit-recipe-notes"
                  rows={2}
                  maxLength={300}
                  placeholder="Prep notes or portion guidance"
                  value={editRecipe.notes}
                  onChange={(e) => setEditRecipe({ ...editRecipe, notes: e.target.value })}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>Ingredients</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={editRecipe.ingredients.length >= 40 || (d?.products ?? []).length === 0}
                    onClick={() => {
                      const firstProd = d?.products[0];
                      setEditRecipe({
                        ...editRecipe,
                        ingredients: [
                          ...editRecipe.ingredients,
                          {
                            key: `new-${Date.now()}-${editRecipe.ingredients.length}`,
                            productId: firstProd?.id ?? "",
                            qtyPerServing: "1",
                            unit: firstProd?.unit || "unit",
                            costPerUnit: String(firstProd?.cost ?? 0),
                          },
                        ],
                      });
                    }}
                  >
                    <Plus className="size-3" /> Add ingredient
                  </Button>
                </div>
                {(d?.products ?? []).length === 0 && (
                  <p className="text-muted-foreground">
                    No inventory products found. Add products first to link recipe ingredients.
                  </p>
                )}
                <div className="space-y-2">
                  {editRecipe.ingredients.map((ing, idx) => (
                    <div
                      key={ing.key}
                      className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted/20 p-2 sm:grid-cols-12"
                    >
                      <select
                        aria-label={`Ingredient ${idx + 1} product`}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs sm:col-span-5"
                        value={ing.productId}
                        onChange={(e) => {
                          const nextProd = d?.products.find((p) => p.id === e.target.value);
                          setEditRecipe({
                            ...editRecipe,
                            ingredients: editRecipe.ingredients.map((row, rIdx) =>
                              rIdx === idx
                                ? {
                                    ...row,
                                    productId: e.target.value,
                                    unit: nextProd?.unit || row.unit || "unit",
                                    costPerUnit:
                                      nextProd !== undefined
                                        ? String(nextProd.cost ?? 0)
                                        : row.costPerUnit,
                                  }
                                : row,
                            ),
                          });
                        }}
                      >
                        <option value="">Select product</option>
                        {(d?.products ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.stock_qty} {p.unit})
                          </option>
                        ))}
                      </select>
                      <Input
                        type="number"
                        step="0.01"
                        min={0.001}
                        aria-label={`Ingredient ${idx + 1} quantity per serving`}
                        placeholder="Qty"
                        className="sm:col-span-2"
                        value={ing.qtyPerServing}
                        onChange={(e) =>
                          setEditRecipe({
                            ...editRecipe,
                            ingredients: editRecipe.ingredients.map((row, rIdx) =>
                              rIdx === idx ? { ...row, qtyPerServing: e.target.value } : row,
                            ),
                          })
                        }
                      />
                      <Input
                        maxLength={20}
                        aria-label={`Ingredient ${idx + 1} unit`}
                        placeholder="Unit"
                        className="sm:col-span-2"
                        value={ing.unit}
                        onChange={(e) =>
                          setEditRecipe({
                            ...editRecipe,
                            ingredients: editRecipe.ingredients.map((row, rIdx) =>
                              rIdx === idx ? { ...row, unit: e.target.value } : row,
                            ),
                          })
                        }
                      />
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        aria-label={`Ingredient ${idx + 1} cost per unit`}
                        placeholder="Cost"
                        className="sm:col-span-2"
                        value={ing.costPerUnit}
                        onChange={(e) =>
                          setEditRecipe({
                            ...editRecipe,
                            ingredients: editRecipe.ingredients.map((row, rIdx) =>
                              rIdx === idx ? { ...row, costPerUnit: e.target.value } : row,
                            ),
                          })
                        }
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 text-destructive hover:text-destructive sm:col-span-1"
                        aria-label={`Remove ingredient ${idx + 1}`}
                        disabled={editRecipe.ingredients.length <= 1}
                        onClick={() =>
                          setEditRecipe({
                            ...editRecipe,
                            ingredients: editRecipe.ingredients.filter((_, rIdx) => rIdx !== idx),
                          })
                        }
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditRecipe(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={
                busy ||
                !editRecipe ||
                !(Number(editRecipe.yieldQty) > 0) ||
                Number(editRecipe.wastagePct) < 0 ||
                Number(editRecipe.wastagePct) > 50 ||
                editRecipe.ingredients.length === 0 ||
                editRecipe.ingredients.some(
                  (i) =>
                    !i.productId ||
                    !(Number(i.qtyPerServing) > 0) ||
                    !i.unit.trim() ||
                    Number(i.costPerUnit) < 0,
                )
              }
              onClick={() => {
                if (!editRecipe) return;
                void run(
                  () =>
                    saveRecipeFn({
                      data: {
                        businessId,
                        catalogItemId: editRecipe.catalogItemId,
                        yieldQty: Number(editRecipe.yieldQty) || 1,
                        wastagePct: Math.max(0, Math.min(50, Number(editRecipe.wastagePct) || 0)),
                        notes: editRecipe.notes.trim(),
                        ingredients: editRecipe.ingredients.map((i) => ({
                          productId: i.productId,
                          qtyPerServing: Number(i.qtyPerServing),
                          unit: i.unit.trim() || "unit",
                          costPerUnit: Math.max(0, Number(i.costPerUnit) || 0),
                        })),
                      },
                    }).then(() => setEditRecipe(null)),
                  "Recipe updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- EDIT PRINTER DIALOG ---------- */}
      <Dialog open={editPrinter !== null} onOpenChange={(o) => !o && setEditPrinter(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Hardware Printer</DialogTitle>
            <DialogDescription>
              Update printer name, role, paper width, connection mode, endpoint, or active status.
            </DialogDescription>
          </DialogHeader>
          {editPrinter && (
            <div className="grid gap-3 py-2 text-xs">
              <div className="grid gap-1.5">
                <Label htmlFor="edit-pr-name">Printer name</Label>
                <Input
                  id="edit-pr-name"
                  maxLength={80}
                  value={editPrinter.name}
                  onChange={(e) => setEditPrinter({ ...editPrinter, name: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-pr-role">Role</Label>
                  <select
                    id="edit-pr-role"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editPrinter.role}
                    onChange={(e) =>
                      setEditPrinter({
                        ...editPrinter,
                        role: e.target.value as HardwarePrinterRow["role"],
                      })
                    }
                  >
                    <option value="receipt">Receipt</option>
                    <option value="kitchen">{isFood ? "Kitchen (KOT)" : "Prep Station"}</option>
                    <option value="bar">{isFood ? "Bar (BOT)" : "Counter / Beverage"}</option>
                    <option value="invoice_a4">A4 Invoice</option>
                    <option value="label">Barcode Label</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-pr-paper">Paper width</Label>
                  <select
                    id="edit-pr-paper"
                    className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                    value={editPrinter.paperWidth}
                    onChange={(e) =>
                      setEditPrinter({
                        ...editPrinter,
                        paperWidth: e.target.value as HardwarePrinterRow["paper_width"],
                      })
                    }
                  >
                    <option value="58mm">58mm thermal</option>
                    <option value="80mm">80mm thermal</option>
                    <option value="A4">A4 sheet</option>
                  </select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-pr-mode">Connection mode</Label>
                <select
                  id="edit-pr-mode"
                  className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                  value={editPrinter.connectionMode}
                  onChange={(e) =>
                    setEditPrinter({
                      ...editPrinter,
                      connectionMode: e.target.value as HardwarePrinterRow["connection_mode"],
                    })
                  }
                >
                  <option value="browser_print">Browser Print (ready on all OS)</option>
                  <option value="local_bridge">Local Print Bridge (requires agent)</option>
                  <option value="network_escpos">Network ESC/POS IP (LAN bridge)</option>
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-pr-endpoint">Endpoint / IP (optional)</Label>
                <Input
                  id="edit-pr-endpoint"
                  maxLength={200}
                  placeholder="192.168.1.50:9100 or http://localhost:4100"
                  value={editPrinter.endpoint}
                  onChange={(e) => setEditPrinter({ ...editPrinter, endpoint: e.target.value })}
                />
              </div>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                Active printer
                <Switch
                  checked={editPrinter.active}
                  onCheckedChange={(v) => setEditPrinter({ ...editPrinter, active: v })}
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditPrinter(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editPrinter?.name.trim()}
              onClick={() => {
                if (!editPrinter) return;
                void run(
                  () =>
                    savePrinterFn({
                      data: {
                        id: editPrinter.id,
                        businessId,
                        name: editPrinter.name.trim(),
                        role: editPrinter.role,
                        paperWidth: editPrinter.paperWidth,
                        connectionMode: editPrinter.connectionMode,
                        endpoint: editPrinter.endpoint.trim(),
                        stationId: editPrinter.stationId,
                        active: editPrinter.active,
                      },
                    }).then(() => setEditPrinter(null)),
                  "Printer profile updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- DELETE CONFIRMATION ---------- */}
      <ConfirmActionDialog
        open={confirmDelete !== null}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        destructive
        busy={busy}
        title={`Delete ${confirmDelete?.kind === "recipe" ? "recipe for " : "printer "}${confirmDelete?.label ?? ""}?`}
        description={
          confirmDelete?.kind === "recipe"
            ? isFood
              ? "Future POS orders for this dish will no longer auto-deduct ingredients. Existing stock movements are kept."
              : "Future POS orders for this item will no longer auto-deduct materials. Existing stock movements are kept."
            : "This printer configuration will be permanently removed."
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (!confirmDelete) return;
          const target = confirmDelete;
          if (target.kind === "recipe") {
            return run(
              () =>
                deleteRecipeFn({ data: { businessId, recipeId: target.id } }).then(() =>
                  setConfirmDelete(null),
                ),
              `Recipe for "${target.label}" deleted`,
            );
          }
          return run(
            () =>
              deletePrinterFn({ data: { businessId, printerId: target.id } }).then(() =>
                setConfirmDelete(null),
              ),
            `Printer "${target.label}" deleted`,
          );
        }}
      />
      <ThermalPrinterSettingsDialog
        businessId={businessId}
        open={printerSetupOpen}
        onOpenChange={setPrinterSetupOpen}
        defaultBusinessName={taxForm.legalName || bizLocale.businessName}
        defaultTaxId={taxForm.gstin}
        currency={bizLocale.currency}
        locale={bizLocale.locale}
      />
    </div>
  );
}

export function OpsRecipesReportsScreen(props: ModuleScreenProps) {
  return <RecipeTaxHardwarePanel businessId={props.businessId} />;
}
