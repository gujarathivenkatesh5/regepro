import { ShopImage } from "@/components/shop/ShopImage";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  Camera,
  CheckCheck,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import {
  cellText,
  opts,
  RecordForm,
  RecordTable,
  useRefOptions,
  type Field,
  type RefMaps,
  type Row,
} from "@/components/module/RecordTable";
import { ScanDialog } from "@/components/loyalty/StampCards";
import { LineItemsEditor, toItemRows, toLineItems, type ItemRow } from "./LineItems";
import { has, StatusBadge, useBusinessLocale, useProducts, type ModuleProps } from "./common";
import type { ModuleScreenProps } from "./registry";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { emitLiveSync } from "@/lib/live-sync";
import { formatMoney } from "@/lib/crm-rules";
import { isLowStock, lineTotals, roundMoney, stockValue } from "@/lib/ops-rules";
import { localDateIn } from "@/lib/people-rules";
import {
  cleanImageUrls,
  IMAGE_URL_ERROR,
  isImageUrl,
  LISTING_TYPES,
  PRICE_MODES,
} from "@/lib/digital-shop";

const KIND_OPTS = opts(LISTING_TYPES.map((t) => [t.value, t.label] as [string, string]));
const PRICE_OPTS = opts(PRICE_MODES.map((t) => [t.value, t.label] as [string, string]));
const MOVE_KINDS = opts([
  ["in", "Stock in"],
  ["out", "Stock out / used"],
  ["adjust", "Count adjustment"],
  ["opening", "Opening stock"],
]);
const KIND_LABEL: Record<string, string> = {
  in: "Stock in",
  out: "Stock out",
  adjust: "Adjustment",
  opening: "Opening",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  sale: "Sale",
  purchase: "Purchase",
  return: "Return",
};

type CustomFieldDef = {
  key: string;
  label: string;
  field_type: string;
  options: string[];
  required: boolean;
};

type LowStockProduct = {
  id: string;
  name: string;
  price: number;
  cost: number;
  tax_rate: number;
  hsn: string;
  unit: string;
  track_stock: boolean;
  stock_qty: number;
  reorder_level: number;
};

type PoPrefillPayload = {
  items: ItemRow[];
  createdAt: number;
};

const poPrefillKey = (businessId: string) => `rg_po_prefill_${businessId}`;

function todayInTz(tz?: string): string {
  const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const zone = (tz ?? "").trim() || fallback;
  try {
    return localDateIn(zone);
  } catch {
    return localDateIn("UTC");
  }
}

function dateInTz(iso: string, tz?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const zone = (tz ?? "").trim() || fallback;
  try {
    return localDateIn(zone, d);
  } catch {
    return localDateIn("UTC", d);
  }
}

function addDaysYmd(ymd: string, days: number): string {
  const parts = ymd.split("-").map(Number);
  const y = parts[0] ?? 2026;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function useTabJump(onNavigate?: ((tab: string) => void) | undefined) {
  const navigate = useNavigate();
  return (target: string) => {
    if (onNavigate) {
      onNavigate(target);
      return;
    }
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const param = url.pathname.startsWith("/work") ? "view" : "tab";
    url.searchParams.set(param, target);
    void navigate({ href: `${url.pathname}${url.search}${url.hash}`, replace: true });
  };
}

function computeMarginPct(priceVal: unknown, costVal: unknown): number | null {
  const price = Number(priceVal);
  const cost = Number(costVal);
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    costVal === null ||
    costVal === undefined ||
    String(costVal).trim() === "" ||
    !Number.isFinite(cost) ||
    cost <= 0
  ) {
    return null;
  }
  return roundMoney(((price - cost) / price) * 100);
}

function MarginBadge({ price, cost }: { price: unknown; cost: unknown }) {
  const margin = computeMarginPct(price, cost);
  if (margin === null) return null;
  const variant = margin < 0 ? "destructive" : margin < 15 ? "warning" : "success";
  return (
    <Badge variant={variant} className="whitespace-nowrap text-[11px] font-medium tabular-nums">
      {margin.toFixed(1)}% margin
    </Badge>
  );
}

function toProductInput(f: Field, v: unknown): string | string[] {
  if (f.type === "images") return Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];
  if (v === null || v === undefined) return f.type === "ref" || f.type === "select" ? "__none__" : "";
  if (f.type === "tags") return Array.isArray(v) ? v.join(", ") : String(v);
  return String(v);
}

function fromProductInput(f: Field, s: string | boolean | string[]): unknown {
  if (f.type === "bool") return !!s;
  if (f.type === "images") {
    return Array.isArray(s)
      ? s.map((x) => x.trim()).filter(Boolean)
      : String(s)
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
  }
  const str = String(s);
  if (f.type === "ref" || f.type === "select") return str === "__none__" ? null : str;
  if (f.type === "number" || f.type === "money")
    return str.trim() === "" ? (f.required ? 0 : null) : Number(str);
  if (f.type === "tags")
    return str
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  return str.trim();
}

function lowStockToItemRows(items: LowStockProduct[]): ItemRow[] {
  return items.map((p) => {
    const deficit = Math.ceil(Number(p.reorder_level) - Math.max(0, Number(p.stock_qty)));
    return {
      product_id: p.id,
      name: p.name,
      hsn: p.hsn ?? "",
      qty: String(Math.max(1, deficit)),
      price: String(p.cost > 0 ? p.cost : p.price),
      tax: String(p.tax_rate ?? 0),
    };
  });
}

// ---------------- Products & services ----------------
type ProductPill = "all" | "low_stock" | "out_of_stock" | "in_shop" | "services";

export function ProductsScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const write = has(perms, "inventory.manage");

  const queryKey = ["records", "products", businessId];
  const productsQ = useQuery({
    queryKey,
    queryFn: () =>
      readAllPages<Row>((from, to) =>
        db
          .from("products")
          .select("*")
          .eq("business_id", businessId)
          .order("name", { ascending: true })
          .order("id")
          .range(from, to),
      ),
  });
  const customQ = useQuery({
    queryKey: ["custom_fields", businessId, "products"],
    queryFn: async () => {
      const { data, error } = await db
        .from("custom_fields")
        .select("key, label, field_type, options, required")
        .eq("business_id", businessId)
        .eq("entity", "products")
        .order("position");
      if (error) throw new Error(error.message);
      return (data ?? []) as CustomFieldDef[];
    },
  });

  const [q, setQ] = useState("");
  const [pill, setPill] = useState<ProductPill>("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Row | "new" | null>(null);
  const [move, setMove] = useState<Row | null>(null);
  const [scanOpen, setScanOpen] = useState(false);

  useEffect(() => setPage(0), [q, pill, kindFilter, businessId]);

  const fields = useMemo<Field[]>(
    () => [
      {
        key: "name",
        label: "Name",
        required: true,
        list: true,
        max: 160,
        render: (r) => (
          <span className="flex min-w-0 items-center gap-2">
            <ShopImage
              src={typeof r["image_url"] === "string" ? r["image_url"] : null}
              alt=""
              name={String(r["name"] ?? "")}
              className="size-8 shrink-0 overflow-hidden rounded-md [&_svg]:size-4"
            />
            <span className="min-w-0 truncate">{String(r["name"] ?? "")}</span>
          </span>
        ),
      },
      {
        key: "kind",
        label: "Type",
        type: "select",
        options: KIND_OPTS,
        required: true,
        list: true,
        default: "product",
      },
      { key: "sku", label: "SKU / code", list: true, max: 60 },
      { key: "category", label: "Category", list: true, max: 80 },
      { key: "unit", label: "Unit", default: "pcs", max: 20 },
      { key: "hsn", label: "HSN / SAC code", max: 20 },
      {
        key: "price",
        label: "Selling price",
        type: "money",
        required: true,
        list: true,
        render: (r) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tabular-nums">{formatMoney(Number(r["price"] ?? 0), currency)}</span>
            <MarginBadge price={r["price"]} cost={r["cost"]} />
          </div>
        ),
      },
      {
        key: "price_mode",
        label: "Price shown in shop",
        type: "select",
        options: PRICE_OPTS,
        required: true,
        default: "fixed",
        help: "“Price on request” items take enquiries only",
      },
      {
        key: "sale_price",
        label: "Sale price (optional)",
        type: "money",
        help: "Used in the online shop when lower than the selling price",
      },
      { key: "duration_minutes", label: "Duration in minutes (services)", type: "number" },
      { key: "cost", label: "Cost price", type: "money" },
      { key: "tax_rate", label: "GST %", type: "number", default: 18, required: true },
      { key: "barcode", label: "Barcode", max: 60 },
      {
        key: "track_stock",
        label: "Track stock",
        type: "bool",
        help: "Invoices and shop orders take it out of stock",
      },
      {
        key: "reorder_level",
        label: "Reorder level",
        type: "number",
        default: 0,
        help: "Alert when stock falls below this",
      },
      {
        key: "stock_qty",
        label: "In stock",
        type: "number",
        list: true,
        form: false,
        render: (r) =>
          r["track_stock"] ? (
            <span className={isLowStock(r as never) ? "font-medium text-destructive" : ""}>
              {String(r["stock_qty"])} {String(r["unit"])}
            </span>
          ) : (
            <span className="text-muted-foreground">not tracked</span>
          ),
      },
      { key: "show_in_shop", label: "Show in online shop", type: "bool" },
      { key: "featured", label: "Featured in online shop", type: "bool" },
      {
        key: "image_url",
        label: "Main product / service image",
        type: "image",
        max: 1000,
        full: true,
        help: "Upload an image or paste a public https:// link.",
      },
      {
        key: "image_urls",
        label: "Gallery images",
        type: "images",
        max: 8,
        full: true,
        help: "Up to 8 additional product or service photos.",
      },
      { key: "tags", label: "Tags (comma separated)", type: "tags" },
      { key: "active", label: "Active", type: "bool", default: true },
      { key: "description", label: "Description", type: "textarea" },
    ],
    [currency],
  );

  const refs = useRefOptions(businessId, []);
  const refMaps: RefMaps = {};

  const allRows = useMemo(() => productsQ.data ?? [], [productsQ.data]);
  const counts = useMemo(
    () => ({
      all: allRows.length,
      low_stock: allRows.filter((r) => isLowStock(r as never)).length,
      out_of_stock: allRows.filter(
        (r) => Boolean(r["track_stock"]) && Number(r["stock_qty"] ?? 0) <= 0,
      ).length,
      in_shop: allRows.filter((r) => Boolean(r["show_in_shop"])).length,
      services: allRows.filter((r) => String(r["kind"] ?? "") === "service").length,
    }),
    [allRows],
  );

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return allRows.filter((r) => {
      if (pill === "low_stock" && !isLowStock(r as never)) return false;
      if (
        pill === "out_of_stock" &&
        (!r["track_stock"] || Number(r["stock_qty"] ?? 0) > 0)
      )
        return false;
      if (pill === "in_shop" && !r["show_in_shop"]) return false;
      if (pill === "services" && String(r["kind"] ?? "") !== "service") return false;
      if (kindFilter !== "all" && String(r["kind"] ?? "") !== kindFilter) return false;
      if (term) {
        const hay = ["name", "sku", "category", "barcode", "hsn"]
          .map((k) => String(r[k] ?? "").toLowerCase())
          .join(" ");
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [allRows, pill, kindFilter, q]);

  const reload = () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: ["low-stock-products", businessId] });
    void qc.invalidateQueries({ queryKey: ["stock", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };

  function handleScannedCode(rawCode: string) {
    setScanOpen(false);
    const code = rawCode.trim();
    if (!code) return;
    setPill("all");
    setKindFilter("all");
    setQ(code);
    const term = code.toLowerCase();
    const matches = allRows.filter((r) =>
      ["name", "sku", "category", "barcode", "hsn"].some((k) =>
        String(r[k] ?? "")
          .toLowerCase()
          .includes(term),
      ),
    );
    if (matches.length === 0) {
      toast.info(`No product matched code "${code}"`);
    } else if (matches.length === 1 && matches[0]) {
      toast.success(`Found ${String(matches[0]["name"])}`);
    } else {
      toast.success(`${matches.length} products match "${code}"`);
    }
  }

  if (productsQ.error || customQ.error) {
    return (
      <SectionCard title="Products & services">
        <p className="text-sm text-destructive">
          {errorMessage(productsQ.error ?? customQ.error)}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void productsQ.refetch();
            void customQ.refetch();
          }}
        >
          Retry
        </Button>
      </SectionCard>
    );
  }
  if (productsQ.isLoading) return <div className="glass h-48 animate-pulse rounded-2xl" />;

  const listFields = fields.filter((f) => f.list);
  const pillItems: { id: ProductPill; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "low_stock", label: "Low stock", count: counts.low_stock },
    { id: "out_of_stock", label: "Out of stock", count: counts.out_of_stock },
    { id: "in_shop", label: "In online shop", count: counts.in_shop },
    { id: "services", label: "Services", count: counts.services },
  ];

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Items" value={allRows.length} />
        <Stat label="Low stock" value={counts.low_stock} />
        <Stat label="Stock value (cost)" value={formatMoney(stockValue(allRows as never), currency)} />
        <Stat label="In online shop" value={counts.in_shop} />
      </div>

      <SectionCard
        title="Products & services"
        description="Your catalogue for invoices, purchase orders, bookings and the online shop. Stock is changed only by stock movements, sales and purchases."
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={productsQ.isFetching}
              aria-label="Refresh Products & services"
              onClick={() => void reload()}
            >
              <RefreshCw className={productsQ.isFetching ? "animate-spin" : undefined} /> Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="glass"
              disabled={!rows.length}
              onClick={() =>
                downloadCsv(
                  `products_${businessId}.csv`,
                  fields.map((f) => f.label),
                  rows.map((r) =>
                    fields.map((f) =>
                      Array.isArray(r[f.key])
                        ? (r[f.key] as unknown[]).join("; ")
                        : (r[f.key] ?? ""),
                    ),
                  ),
                )
              }
            >
              CSV
            </Button>
            {write && (
              <Button type="button" size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> Add
              </Button>
            )}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap gap-1.5">
          {pillItems.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={pill === p.id ? "default" : "outline"}
              className="rounded-pill"
              onClick={() => setPill(p.id)}
            >
              {p.label}
              <span className="ml-1 text-xs opacity-80">({p.count})</span>
            </Button>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search name, SKU, barcode, category or HSN"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search Products & services"
            />
          </div>
          <Button type="button" variant="glass" onClick={() => setScanOpen(true)}>
            <Camera /> Scan barcode
          </Button>
          <SimpleSelect
            id="flt-products-kind"
            className="w-44"
            value={kindFilter}
            onChange={setKindFilter}
            options={[{ value: "all", label: "Any type" }, ...KIND_OPTS]}
          />
        </div>

        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {allRows.length ? "Nothing matches." : "Nothing here yet."}
            </p>
            {allRows.length ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setQ("");
                  setPill("all");
                  setKindFilter("all");
                }}
              >
                Clear filters
              </Button>
            ) : write ? (
              <Button type="button" size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> Add
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-secondary/40 text-left text-xs text-muted-foreground">
                <tr>
                  {listFields.map((f) => (
                    <th key={f.key} className="px-3 py-2 font-medium">
                      {f.label}
                    </th>
                  ))}
                  <th className="w-px" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * 50, page * 50 + 50).map((r) => (
                  <tr key={r.id} className="border-t border-border align-top">
                    {listFields.map((f) => (
                      <td key={f.key} className="px-3 py-2">
                        {cellText(f, r, refMaps, currency)}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      {write && r["track_stock"] ? (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setMove(r)}>
                          <PackagePlus /> Stock
                        </Button>
                      ) : null}
                      {write && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Edit"
                          onClick={() => setOpen(r)}
                        >
                          <Pencil />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 50 && (
          <div className="mt-3 flex items-center justify-end gap-3 text-sm">
            <Button
              type="button"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </Button>
            <span>
              Page {page + 1} of {Math.ceil(rows.length / 50)} · {rows.length} records
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={(page + 1) * 50 >= rows.length}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </SectionCard>

      {open && (
        <ProductEditorDialog
          businessId={businessId}
          row={open === "new" ? null : open}
          fields={fields}
          refOptions={refs.data ?? {}}
          custom={customQ.data ?? []}
          canWrite={write}
          onClose={() => setOpen(null)}
          onSaved={reload}
        />
      )}

      {move && (
        <MovementDialog
          businessId={businessId}
          product={move}
          onClose={() => setMove(null)}
          onSaved={reload}
        />
      )}

      {scanOpen && (
        <ScanDialog
          title="Scan product barcode or QR"
          description="Point the camera at a product barcode or QR code, or enter it manually to find the item."
          manualPlaceholder="Enter barcode, SKU, or product code"
          onClose={() => setScanOpen(false)}
          onCode={handleScannedCode}
        />
      )}
    </div>
  );
}

function ProductEditorDialog({
  businessId,
  row,
  fields,
  refOptions,
  custom,
  canWrite,
  onClose,
  onSaved,
}: {
  businessId: string;
  row: Row | null;
  fields: Field[];
  refOptions: Record<string, { value: string; label: string; retired?: boolean }[]>;
  custom: CustomFieldDef[];
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>(() => {
    const v: Record<string, string | boolean | string[]> = {};
    for (const f of fields) {
      const raw = row ? row[f.key] : f.default;
      v[f.key] = f.type === "bool" ? !!raw : toProductInput(f, raw);
    }
    return v;
  });
  const [cv, setCv] = useState<Record<string, string | boolean>>(
    () => (row?.["custom"] as Record<string, string | boolean>) ?? {},
  );
  const [busy, setBusy] = useState(false);

  const liveMargin = computeMarginPct(values["price"], values["cost"]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.form === false || f.readOnly) continue;
      const val = fromProductInput(f, values[f.key] ?? "");
      if (f.required && (val === null || val === "")) {
        toast.error(`${f.label} is required`);
        return;
      }
      if (
        (f.type === "number" || f.type === "money") &&
        val !== null &&
        Number.isNaN(val as number)
      ) {
        toast.error(`${f.label} must be a number`);
        return;
      }
      out[f.key] = val;
    }
    for (const c of custom) {
      if (c.required && (cv[c.key] === undefined || cv[c.key] === "")) {
        toast.error(`${c.label} is required`);
        return;
      }
    }
    out["custom"] = cv;
    if (Number(out["tax_rate"]) < 0 || Number(out["tax_rate"]) > 100) {
      toast.error("GST must be between 0 and 100");
      return;
    }
    const imgs = cleanImageUrls((out["image_urls"] as string[] | undefined) ?? []);
    if (!imgs.ok) {
      toast.error(imgs.error);
      return;
    }
    const main = String(out["image_url"] ?? "").trim();
    if (main && !main.startsWith("data:") && !isImageUrl(main)) {
      toast.error(IMAGE_URL_ERROR);
      return;
    }
    const tags = ((out["tags"] as string[] | undefined) ?? []).slice(0, 20);
    const finalPayload = { ...out, image_urls: imgs.urls, tags };

    setBusy(true);
    const res = row
      ? await db
          .from("products")
          .update(finalPayload)
          .eq("id", row.id)
          .eq("business_id", businessId)
      : await db.from("products").insert({ ...finalPayload, business_id: businessId });
    setBusy(false);
    if (res.error) {
      toast.error(errorMessage(res.error));
      return;
    }
    toast.success(row ? "Saved" : "Added");
    emitLiveSync({ businessId, domains: ["ops", "calendar"] });
    onSaved();
    onClose();
  }

  async function remove() {
    if (!row || busy || !confirm("Delete this record?")) return;
    setBusy(true);
    const { error } = await db
      .from("products")
      .delete()
      .eq("id", row.id)
      .eq("business_id", businessId);
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Deleted");
      emitLiveSync({ businessId, domains: ["ops", "calendar"] });
      onSaved();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{row ? "Edit — Products & services" : "Add — Products & services"}</span>
            {liveMargin !== null && <MarginBadge price={values["price"]} cost={values["cost"]} />}
          </DialogTitle>
          <DialogDescription>
            Your catalogue for invoices, purchase orders, bookings and the online shop. Fields
            marked * are required.
          </DialogDescription>
        </DialogHeader>
        <form id="rf-products" onSubmit={save}>
          <RecordForm
            fields={fields}
            values={values}
            onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
            refOptions={refOptions}
            idPrefix="rf-products"
            businessId={businessId}
            custom={custom}
            customValues={cv}
            onCustomChange={(k, v) => setCv((s) => ({ ...s, [k]: v }))}
          />
        </form>
        <DialogFooter className="gap-2">
          {row && canWrite && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-destructive"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 /> Delete
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rf-products" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MovementDialog({
  businessId,
  product,
  onClose,
  onSaved,
}: {
  businessId: string;
  product: Row;
  onClose: () => void;
  onSaved: () => void;
}) {
  const wh = useQuery({
    queryKey: ["warehouses-opt", businessId],
    queryFn: async () => {
      const { data, error } = await db
        .from("warehouses")
        .select("id, name")
        .eq("business_id", businessId)
        .eq("active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });
  const [f, setF] = useState({
    kind: "in",
    qty: "",
    warehouse: "",
    to: "",
    unit_cost: "",
    batch: "",
    expiry: "",
    note: "",
    transfer: false,
  });
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    const q = Number(f.qty);
    if (!q || (f.kind !== "adjust" && q < 0)) {
      toast.error("Enter a quantity (use Count adjustment for minus)");
      return;
    }
    setBusy(true);
    let error;
    if (f.transfer) {
      if (!f.warehouse || !f.to) {
        setBusy(false);
        toast.error("Pick both warehouses");
        return;
      }
      ({ error } = await db.rpc("transfer_stock", {
        _product: product.id,
        _from: f.warehouse,
        _to: f.to,
        _qty: q,
        _note: f.note,
      }));
    } else {
      ({ error } = await db.from("stock_movements").insert({
        business_id: businessId,
        product_id: product.id,
        warehouse_id: f.warehouse || null,
        kind: f.kind,
        qty: f.kind === "out" ? -Math.abs(q) : q,
        unit_cost: f.unit_cost ? Number(f.unit_cost) : null,
        batch: f.batch.trim(),
        expiry_date: f.expiry || null,
        note: f.note.trim(),
      }));
    }
    setBusy(false);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    toast.success("Stock updated");
    onSaved();
    onClose();
  }
  const whOpts = [
    { value: "", label: "No warehouse" },
    ...(wh.data ?? []).map((w) => ({ value: w.id, label: w.name })),
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Stock — {String(product["name"])}</DialogTitle>
          <DialogDescription>
            Now in stock: {String(product["stock_qty"])} {String(product["unit"])}. Every change is
            kept in the stock ledger.
          </DialogDescription>
        </DialogHeader>
        <form id="mv-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={f.transfer}
              onChange={(e) => setF({ ...f, transfer: e.target.checked })}
              disabled={(wh.data?.length ?? 0) < 2}
            />{" "}
            Transfer between warehouses
          </label>
          {!f.transfer && (
            <SimpleSelect
              id="mv-kind"
              label="Type"
              value={f.kind}
              onChange={(v) => setF({ ...f, kind: v })}
              options={MOVE_KINDS}
            />
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="mv-qty">Quantity{f.kind === "adjust" ? " (+ or −)" : ""}</Label>
            <Input
              id="mv-qty"
              inputMode="decimal"
              value={f.qty}
              onChange={(e) => setF({ ...f, qty: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="mv-wh">{f.transfer ? "From" : "Warehouse"}</Label>
            <select
              id="mv-wh"
              className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm"
              value={f.warehouse}
              onChange={(e) => setF({ ...f, warehouse: e.target.value })}
            >
              {whOpts.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {f.transfer && (
            <div className="grid gap-1.5">
              <Label htmlFor="mv-to">To</Label>
              <select
                id="mv-to"
                className="h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-base sm:text-sm"
                value={f.to}
                onChange={(e) => setF({ ...f, to: e.target.value })}
              >
                {whOpts.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!f.transfer && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="mv-cost">Unit cost</Label>
                <Input
                  id="mv-cost"
                  inputMode="decimal"
                  value={f.unit_cost}
                  onChange={(e) => setF({ ...f, unit_cost: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mv-batch">Batch</Label>
                <Input
                  id="mv-batch"
                  maxLength={60}
                  value={f.batch}
                  onChange={(e) => setF({ ...f, batch: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mv-exp">Expiry</Label>
                <Input
                  id="mv-exp"
                  type="date"
                  value={f.expiry}
                  onChange={(e) => setF({ ...f, expiry: e.target.value })}
                />
              </div>
            </>
          )}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="mv-note">Note</Label>
            <Input
              id="mv-note"
              maxLength={500}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mv-form" variant="hero" disabled={busy}>
            {busy ? (
              <Loader2 className="animate-spin" />
            ) : f.transfer ? (
              <ArrowLeftRight />
            ) : (
              <PackagePlus />
            )}{" "}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Stock & ledger ----------------
export function StockScreen({ businessId, perms, timezone, onNavigate }: ModuleScreenProps) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const cutoff30 = addDaysYmd(todayStr, 30);
  const jumpTo = useTabJump(onNavigate);
  const canManageInv = has(perms, "inventory.manage");
  const canPurchase = has(perms, "purchasing.manage");

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["stock", businessId],
    queryFn: async () => {
      const [moves, p, w, lv] = await Promise.all([
        readAllPages((from, to) =>
          db
            .from("stock_movements")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        db
          .from("products")
          .select("id, name, unit, stock_qty, reorder_level, track_stock, price, cost, tax_rate, hsn")
          .eq("business_id", businessId)
          .order("name"),
        db.from("warehouses").select("id, name").eq("business_id", businessId).order("name"),
        db.from("stock_levels").select("*").eq("business_id", businessId),
      ]);
      if (p.error) throw p.error;
      if (w.error) throw w.error;
      if (lv.error) throw lv.error;
      return {
        moves: moves as Row[],
        products: (p.data ?? []) as (Row & LowStockProduct)[],
        wh: (w.data ?? []) as Row[],
        levels: (lv.data ?? []) as Row[],
      };
    },
  });

  const [ledgerQ, setLedgerQ] = useState("");
  const [ledgerProduct, setLedgerProduct] = useState("all");
  const [ledgerWh, setLedgerWh] = useState("all");
  const [ledgerKind, setLedgerKind] = useState("all");
  const [ledgerFrom, setLedgerFrom] = useState("");
  const [ledgerTo, setLedgerTo] = useState("");
  const [adjustProd, setAdjustProd] = useState<Row | null>(null);

  const pn = useMemo(
    () => new Map((data?.products ?? []).map((p) => [p.id, p])),
    [data?.products],
  );
  const wn = useMemo(
    () => new Map((data?.wh ?? []).map((w) => [w.id, String(w["name"])])),
    [data?.wh],
  );

  const filteredMoves = useMemo(() => {
    const moves = data?.moves ?? [];
    const term = ledgerQ.trim().toLowerCase();
    return moves.filter((m) => {
      if (ledgerProduct !== "all" && String(m["product_id"]) !== ledgerProduct) return false;
      if (ledgerWh === "__none__" && m["warehouse_id"]) return false;
      if (ledgerWh !== "all" && ledgerWh !== "__none__" && String(m["warehouse_id"] ?? "") !== ledgerWh)
        return false;
      if (ledgerKind !== "all" && String(m["kind"] ?? "") !== ledgerKind) return false;
      if (ledgerFrom || ledgerTo) {
        const ymd = dateInTz(String(m["created_at"] ?? ""), tz);
        if (ledgerFrom && (!ymd || ymd < ledgerFrom)) return false;
        if (ledgerTo && (!ymd || ymd > ledgerTo)) return false;
      }
      if (term) {
        const prodName = String(pn.get(String(m["product_id"]))?.["name"] ?? "");
        const hay = [prodName, m["batch"], m["reference"], m["note"]]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [data?.moves, ledgerQ, ledgerProduct, ledgerWh, ledgerKind, ledgerFrom, ledgerTo, tz, pn]);

  if (error)
    return (
      <div
        role="alert"
        className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"
      >
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;

  const low = data.products.filter((p) => isLowStock(p as never));
  const expiring = data.moves.filter(
    (m) =>
      m["expiry_date"] &&
      String(m["expiry_date"]) <= cutoff30 &&
      Number(m["qty"]) > 0,
  );

  function createPoForLowStock() {
    if (!low.length) return;
    try {
      const payload: PoPrefillPayload = {
        items: lowStockToItemRows(low),
        createdAt: Date.now(),
      };
      sessionStorage.setItem(poPrefillKey(businessId), JSON.stringify(payload));
    } catch {
      // Ignore sessionStorage errors in restricted environments.
    }
    jumpTo("purchase_orders");
  }

  const hasLedgerFilter =
    Boolean(ledgerQ.trim()) ||
    ledgerProduct !== "all" ||
    ledgerWh !== "all" ||
    ledgerKind !== "all" ||
    Boolean(ledgerFrom) ||
    Boolean(ledgerTo);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Tracked items" value={data.products.filter((p) => p["track_stock"]).length} />
        <Stat label="Low stock" value={low.length} />
        <Stat label="Batches expiring in 30 days" value={expiring.length} />
        <Stat label="Warehouses" value={data.wh.length} />
      </div>

      {(low.length > 0 || expiring.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {low.length > 0 && (
            <SectionCard
              title="Reorder now"
              description="Tracked items below their reorder threshold."
              actions={
                canPurchase ? (
                  <Button type="button" size="sm" variant="hero" onClick={createPoForLowStock}>
                    <ShoppingCart /> Create PO for low-stock items
                  </Button>
                ) : undefined
              }
            >
              <ul className="grid gap-2 text-sm">
                {low.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-alt px-3 py-2"
                  >
                    <span className="min-w-0 break-words font-medium">{String(p["name"])}</span>
                    <span className="shrink-0 text-xs font-medium text-destructive tabular-nums">
                      {String(p["stock_qty"])} {String(p["unit"])} left (reorder at{" "}
                      {String(p["reorder_level"])})
                    </span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          <SectionCard
            title="Expiring Soon (next 30 days)"
            description="Stock-in batches expiring within 30 days (or already past expiry)."
          >
            {expiring.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No batches expiring in the next 30 days.
              </p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {expiring.map((m) => {
                  const prod = pn.get(String(m["product_id"]));
                  const expDate = String(m["expiry_date"] ?? "");
                  const daysLeft = diffDaysYmd(todayStr, expDate);
                  const whName = wn.get(String(m["warehouse_id"] ?? ""));
                  return (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface-alt px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">
                          {String(prod?.["name"] ?? "Product")}
                          {m["batch"] ? ` · batch ${String(m["batch"])}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Qty {String(m["qty"])} {String(prod?.["unit"] ?? "")}
                          {whName ? ` · ${whName}` : ""} · expires {expDate}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={daysLeft < 0 ? "destructive" : "warning"}>
                          <CalendarClock className="mr-1 size-3" />
                          {daysLeft < 0
                            ? `Expired ${Math.abs(daysLeft)}d ago`
                            : daysLeft === 0
                              ? "Expires today"
                              : `${daysLeft}d left`}
                        </Badge>
                        {prod && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setLedgerProduct(prod.id)}
                          >
                            Ledger
                          </Button>
                        )}
                        {canManageInv && prod && (
                          <Button
                            type="button"
                            size="sm"
                            variant="glass"
                            onClick={() => setAdjustProd(prod)}
                          >
                            <PackagePlus /> Adjust
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {data.wh.length > 0 && (
        <SectionCard title="Stock by warehouse">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">Product</th>
                  {data.wh.map((w) => (
                    <th key={w.id} className="p-2 text-right">
                      {String(w["name"])}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.products
                  .filter((p) => p["track_stock"])
                  .map((p) => (
                    <tr key={p.id} className="border-t border-border">
                      <td className="p-2">{String(p["name"])}</td>
                      {data.wh.map((w) => (
                        <td key={w.id} className="p-2 text-right">
                          {Number(
                            data.levels.find(
                              (l) => l["product_id"] === p.id && l["warehouse_id"] === w.id,
                            )?.["qty"] ?? 0,
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Stock ledger"
        description="Movements cannot be edited or deleted — record a correcting adjustment instead."
        actions={
          hasLedgerFilter ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setLedgerQ("");
                setLedgerProduct("all");
                setLedgerWh("all");
                setLedgerKind("all");
                setLedgerFrom("");
                setLedgerTo("");
              }}
            >
              Clear filters
            </Button>
          ) : undefined
        }
      >
        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search product, batch, ref or note"
              value={ledgerQ}
              onChange={(e) => setLedgerQ(e.target.value)}
              aria-label="Search stock ledger"
            />
          </div>
          <SimpleSelect
            id="sl-prod"
            value={ledgerProduct}
            onChange={setLedgerProduct}
            options={[
              { value: "all", label: "All products" },
              ...data.products.map((p) => ({ value: p.id, label: String(p["name"]) })),
            ]}
          />
          <SimpleSelect
            id="sl-wh"
            value={ledgerWh}
            onChange={setLedgerWh}
            options={[
              { value: "all", label: "All warehouses" },
              { value: "__none__", label: "No warehouse" },
              ...data.wh.map((w) => ({ value: w.id, label: String(w["name"]) })),
            ]}
          />
          <SimpleSelect
            id="sl-kind"
            value={ledgerKind}
            onChange={setLedgerKind}
            options={[
              { value: "all", label: "All movement types" },
              ...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })),
            ]}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="date"
              aria-label="Ledger from date"
              title="From date"
              value={ledgerFrom}
              onChange={(e) => setLedgerFrom(e.target.value)}
            />
            <Input
              type="date"
              aria-label="Ledger to date"
              title="To date"
              value={ledgerTo}
              onChange={(e) => setLedgerTo(e.target.value)}
            />
          </div>
        </div>

        {data.moves.length === 0 ? (
          <div className="rounded-lg border border-border/70 bg-surface-alt px-4 py-8 text-center text-sm text-muted-foreground">
            No stock movements yet. Use &ldquo;Stock&rdquo; on a tracked product.
          </div>
        ) : filteredMoves.length === 0 ? (
          <div className="rounded-lg border border-border/70 bg-surface-alt px-4 py-8 text-center text-sm text-muted-foreground">
            No stock movements match the active filters.
          </div>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              Showing {filteredMoves.length} of {data.moves.length} movements
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">When</th>
                    <th className="p-2">Product</th>
                    <th className="p-2">Type</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2">Warehouse</th>
                    <th className="p-2">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMoves.map((m) => (
                    <tr key={m.id} className="border-t border-border">
                      <td className="p-2">{new Date(String(m["created_at"])).toLocaleString()}</td>
                      <td className="p-2">
                        {String(pn.get(String(m["product_id"]))?.["name"] ?? "—")}
                      </td>
                      <td className="p-2">{KIND_LABEL[String(m["kind"])] ?? String(m["kind"])}</td>
                      <td
                        className={`p-2 text-right ${Number(m["qty"]) < 0 ? "text-destructive" : ""}`}
                      >
                        {Number(m["qty"]) > 0 ? "+" : ""}
                        {String(m["qty"])}
                      </td>
                      <td className="p-2">{wn.get(String(m["warehouse_id"])) ?? "—"}</td>
                      <td className="p-2">
                        {[m["reference"], m["batch"] && `batch ${m["batch"]}`, m["note"]]
                          .filter(Boolean)
                          .join(" · ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      {adjustProd && (
        <MovementDialog
          businessId={businessId}
          product={adjustProd}
          onClose={() => setAdjustProd(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ["stock", businessId] });
            void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
          }}
        />
      )}
    </div>
  );
}

export function WarehousesScreen({ businessId, perms }: ModuleProps) {
  return (
    <RecordTable
      businessId={businessId}
      table="warehouses"
      title="Warehouses & stores"
      description="Places where you keep stock."
      canWrite={has(perms, "inventory.manage")}
      order={{ column: "name", ascending: true }}
      fields={[
        { key: "name", label: "Name", required: true, list: true },
        {
          key: "branch_id",
          label: "Branch",
          type: "ref",
          ref: { table: "branches", label: "name" },
          list: true,
        },
        { key: "address", label: "Address", list: true },
        { key: "active", label: "Active", type: "bool", default: true, list: true },
      ]}
    />
  );
}

export function SuppliersScreen({ businessId, perms }: ModuleProps) {
  return (
    <RecordTable
      businessId={businessId}
      table="suppliers"
      title="Suppliers"
      description="Who you buy from."
      canWrite={has(perms, "purchasing.manage")}
      order={{ column: "name", ascending: true }}
      fields={[
        { key: "name", label: "Name", required: true, list: true },
        { key: "contact_person", label: "Contact person", list: true },
        { key: "phone", label: "Phone", type: "phone", list: true },
        { key: "email", label: "Email", type: "email" },
        { key: "gstin", label: "GSTIN", list: true },
        { key: "payment_terms", label: "Payment terms", placeholder: "e.g. 30 days" },
        { key: "address", label: "Address", type: "textarea" },
        { key: "notes", label: "Notes", type: "textarea" },
        { key: "active", label: "Active", type: "bool", default: true },
      ]}
    />
  );
}

type Po = Row & {
  number: string;
  status: string;
  supplier_id: string | null;
  warehouse_id: string | null;
  items: unknown;
  subtotal: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  expected_date: string | null;
  bill_number: string;
  bill_date: string | null;
  notes: string;
};

export function PurchaseOrdersScreen({ businessId, perms, timezone }: ModuleProps) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const write = has(perms, "purchasing.manage");
  const key = ["purchase_orders", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [po, sup, wh] = await Promise.all([
        readAllPages((from, to) =>
          db
            .from("purchase_orders")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        db.from("suppliers").select("id, name").eq("business_id", businessId).order("name"),
        db.from("warehouses").select("id, name").eq("business_id", businessId).order("name"),
      ]);
      if (sup.error) throw sup.error;
      if (wh.error) throw wh.error;
      return {
        po: po as Po[],
        sup: (sup.data ?? []) as { id: string; name: string }[],
        wh: (wh.data ?? []) as { id: string; name: string }[],
      };
    },
  });
  const [open, setOpen] = useState<Po | "new" | null>(null);
  const [prefillItems, setPrefillItems] = useState<ItemRow[] | undefined>(undefined);

  useEffect(() => {
    if (!write) return;
    try {
      const raw = sessionStorage.getItem(poPrefillKey(businessId));
      if (!raw) return;
      sessionStorage.removeItem(poPrefillKey(businessId));
      const parsed = JSON.parse(raw) as PoPrefillPayload;
      if (
        parsed &&
        Array.isArray(parsed.items) &&
        parsed.items.length > 0 &&
        Date.now() - Number(parsed.createdAt ?? 0) < 5 * 60_000
      ) {
        setPrefillItems(parsed.items);
        setOpen("new");
      }
    } catch {
      // Ignore malformed prefill payloads.
    }
  }, [businessId, write]);

  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["approvals", businessId] });
    void qc.invalidateQueries({ queryKey: ["stock", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
    void qc.invalidateQueries({ queryKey: ["low-stock-products", businessId] });
    void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  if (error)
    return (
      <div
        role="alert"
        className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"
      >
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const sn = new Map(data.sup.map((s) => [s.id, s.name]));
  const overduePos = data.po.filter(
    (p) => Boolean(p.expected_date) && String(p.expected_date) < todayStr && p.status === "ordered",
  );
  const currentMonth = todayStr.slice(0, 7);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Open orders"
          value={
            data.po.filter((p) => ["ordered", "approved", "pending_approval"].includes(p.status))
              .length
          }
          hint={overduePos.length > 0 ? `${overduePos.length} overdue delivery` : undefined}
        />
        <Stat
          label="Waiting approval"
          value={data.po.filter((p) => p.status === "pending_approval").length}
        />
        <Stat
          label="You owe suppliers"
          value={formatMoney(
            data.po
              .filter((p) => p.status === "received")
              .reduce((a, p) => a + Math.max(0, Number(p.total) - Number(p.amount_paid)), 0),
            currency,
          )}
        />
        <Stat
          label="Received this month"
          value={
            data.po.filter(
              (p) =>
                p.status === "received" &&
                String(p["received_at"] ?? "").startsWith(currentMonth),
            ).length
          }
        />
      </div>

      {overduePos.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive-container px-4 py-3 text-sm text-destructive"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              <strong>{overduePos.length}</strong> purchase order
              {overduePos.length === 1 ? "" : "s"} past expected delivery date.
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {overduePos.slice(0, 4).map((p) => (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setPrefillItems(undefined);
                  setOpen(p);
                }}
              >
                {p.number} ({diffDaysYmd(String(p.expected_date), todayStr)}d late)
              </Button>
            ))}
          </div>
        </div>
      )}

      <SectionCard
        title="Purchase orders"
        description="Draft → (approval if a rule applies) → placed → received. Receiving adds the stock once. Record the supplier bill and what you paid on received orders."
        actions={
          write ? (
            <Button
              type="button"
              size="sm"
              variant="hero"
              onClick={() => {
                setPrefillItems(undefined);
                setOpen("new");
              }}
            >
              <Plus /> New purchase order
            </Button>
          ) : undefined
        }
      >
        {data.po.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No purchase orders yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.po.map((p) => {
              const balanceDue = Math.max(0, roundMoney(Number(p.total) - Number(p.amount_paid)));
              const isOverdueDelivery =
                Boolean(p.expected_date) &&
                String(p.expected_date) < todayStr &&
                p.status === "ordered";
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      setPrefillItems(undefined);
                      setOpen(p);
                    }}
                  >
                    <p className="font-medium">
                      <span className="font-mono">{p.number}</span> ·{" "}
                      {sn.get(p.supplier_id ?? "") ?? "No supplier"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(String(p["created_at"])).toLocaleDateString()}
                      {p.expected_date ? ` · expected ${p.expected_date}` : ""}
                      {p.bill_number ? ` · bill ${p.bill_number}` : ""}
                    </p>
                  </button>
                  <div className="text-right">
                    <span className="block font-medium">
                      {formatMoney(Number(p.total), currency)}
                    </span>
                    {["received", "ordered"].includes(p.status) && balanceDue > 0.005 && (
                      <span className="block text-xs text-warning tabular-nums">
                        Balance due: {formatMoney(balanceDue, currency)}
                      </span>
                    )}
                  </div>
                  {isOverdueDelivery && (
                    <StatusBadge
                      value="overdue"
                      label={`Overdue ${diffDaysYmd(String(p.expected_date), todayStr)}d`}
                    />
                  )}
                  <StatusBadge value={p.status} />
                  <Button asChild size="icon" variant="ghost" aria-label={`Print ${p.number}`}>
                    <Link to="/purchase-order/$poId" params={{ poId: p.id }} target="_blank">
                      <Printer />
                    </Link>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {open && (
        <PoEditor
          businessId={businessId}
          po={open === "new" ? null : open}
          suppliers={data.sup}
          warehouses={data.wh}
          currency={currency}
          todayStr={todayStr}
          canWrite={write}
          initialItems={open === "new" ? prefillItems : undefined}
          onClose={() => {
            setOpen(null);
            setPrefillItems(undefined);
          }}
          onSaved={reload}
        />
      )}
    </div>
  );
}

function PoEditor({
  businessId,
  po,
  suppliers,
  warehouses,
  currency,
  todayStr,
  canWrite,
  initialItems,
  onClose,
  onSaved,
}: {
  businessId: string;
  po: Po | null;
  suppliers: { id: string; name: string }[];
  warehouses: { id: string; name: string }[];
  currency: string;
  todayStr: string;
  canWrite: boolean;
  initialItems?: ItemRow[] | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const products = useProducts(businessId);
  const lowStockQ = useQuery({
    queryKey: ["low-stock-products", businessId],
    queryFn: async () => {
      const { data, error } = await db
        .from("products")
        .select("id, name, price, cost, tax_rate, hsn, unit, track_stock, stock_qty, reorder_level")
        .eq("business_id", businessId)
        .eq("active", true)
        .eq("track_stock", true)
        .order("name");
      if (error) throw error;
      return ((data ?? []) as LowStockProduct[]).filter((p) => isLowStock(p));
    },
  });

  const itemsLocked = !!po && !["draft"].includes(po.status);
  const [rows, setRows] = useState<ItemRow[]>(() =>
    initialItems && initialItems.length > 0 ? initialItems : toItemRows(po?.items),
  );
  const [f, setF] = useState({
    supplier: po?.supplier_id ?? "",
    warehouse: po?.warehouse_id ?? "",
    expected: po?.expected_date ?? "",
    notes: po?.notes ?? "",
    bill_number: po?.bill_number ?? "",
    bill_date: po?.bill_date ?? "",
    paid: po ? String(po.amount_paid) : "0",
  });
  const [busy, setBusy] = useState(false);
  const items = toLineItems(rows);
  const t = lineTotals(items);
  const totalNow = useMemo(() => roundMoney(t.subtotal + t.tax), [t]);
  const paidNum = Math.max(0, Number(f.paid) || 0);
  const supplierBalanceDue = Math.max(0, roundMoney(totalNow - paidNum));
  const isOverdueDelivery =
    !!po && Boolean(po.expected_date) && String(po.expected_date) < todayStr && po.status === "ordered";
  const lowProducts = lowStockQ.data ?? [];

  function addAllLowStock() {
    if (!lowProducts.length) {
      toast.info("No products are currently below their reorder level");
      return;
    }
    const existingIds = new Set(rows.map((r) => r.product_id).filter(Boolean));
    const missing = lowProducts.filter((p) => !existingIds.has(p.id));
    if (!missing.length) {
      toast.info("All low-stock items are already included in this order");
      return;
    }
    const toAdd = lowStockToItemRows(missing);
    const hasOnlyBlank =
      rows.length === 1 && !rows[0]?.product_id && !rows[0]?.name.trim();
    const next = (hasOnlyBlank ? toAdd : [...rows, ...toAdd]).slice(0, 200);
    setRows(next);
    toast.success(`Added ${toAdd.length} low-stock item${toAdd.length === 1 ? "" : "s"}`);
  }

  async function save(status?: string) {
    if (!items.length) {
      toast.error("Add at least one item");
      return;
    }
    const values: Record<string, unknown> = {
      supplier_id: f.supplier || null,
      warehouse_id: f.warehouse || null,
      expected_date: f.expected || null,
      notes: f.notes.trim(),
      bill_number: f.bill_number.trim(),
      bill_date: f.bill_date || null,
      amount_paid: paidNum,
      ...(itemsLocked ? {} : { items }),
      ...(status ? { status } : {}),
    };
    setBusy(true);
    try {
      const res = po
        ? await db
            .from("purchase_orders")
            .update(values)
            .eq("id", po.id)
            .eq("business_id", businessId)
            .select("id")
        : await db
            .from("purchase_orders")
            .insert({ ...values, business_id: businessId })
            .select("id");
      if (res.error) {
        toast.error(errorMessage(res.error));
        return;
      }
      if (!res.data || res.data.length === 0) {
        toast.error(
          "This purchase order no longer exists or you no longer have access to update it.",
        );
        return;
      }
      toast.success(
        status === "ordered"
          ? "Order placed"
          : status === "received"
            ? "Received — stock added"
            : "Saved",
      );
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }
  async function requestApproval() {
    if (!po || busy) return;
    setBusy(true);
    const { error } = await db.rpc("request_po_approval", { _id: po.id });
    setBusy(false);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Sent for approval");
      onSaved();
      onClose();
    }
  }
  async function cancel() {
    if (!po || busy || !confirm(`Cancel ${po.number}?`)) return;
    setBusy(true);
    try {
      const { data, error } = await db
        .from("purchase_orders")
        .update({ status: "cancelled" })
        .eq("id", po.id)
        .eq("business_id", businessId)
        .select("id");
      if (error) toast.error(errorMessage(error));
      else if (!data || data.length === 0)
        toast.error("This purchase order could not be cancelled.");
      else {
        onSaved();
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }
  const ro = !canWrite;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{po ? `Purchase order ${po.number}` : "New purchase order"}</span>
            {po && <StatusBadge value={po.status} />}
            {isOverdueDelivery && po?.expected_date && (
              <StatusBadge
                value="overdue"
                label={`Overdue ${diffDaysYmd(po.expected_date, todayStr)}d`}
              />
            )}
          </DialogTitle>
          <DialogDescription>
            Totals are calculated by the server. Items lock once the order leaves draft.
          </DialogDescription>
        </DialogHeader>
        {isOverdueDelivery && po?.expected_date && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive-container px-3 py-2 text-xs text-destructive"
          >
            <AlertTriangle className="size-4 shrink-0" />
            <span>
              Expected delivery was {po.expected_date} (
              {diffDaysYmd(po.expected_date, todayStr)} days overdue).
            </span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <SimpleSelect
            id="po-sup"
            label="Supplier"
            disabled={ro}
            value={f.supplier || "__none__"}
            onChange={(v) => setF({ ...f, supplier: v === "__none__" ? "" : v })}
            options={[
              { value: "__none__", label: "—" },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <SimpleSelect
            id="po-wh"
            label="Deliver to warehouse"
            disabled={ro}
            value={f.warehouse || "__none__"}
            onChange={(v) => setF({ ...f, warehouse: v === "__none__" ? "" : v })}
            options={[
              { value: "__none__", label: "—" },
              ...warehouses.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="po-exp">Expected date</Label>
            <Input
              id="po-exp"
              type="date"
              readOnly={ro}
              value={f.expected}
              onChange={(e) => setF({ ...f, expected: e.target.value })}
            />
          </div>
        </div>
        {!ro && !itemsLocked && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {lowProducts.length > 0
                ? `${lowProducts.length} item${lowProducts.length === 1 ? "" : "s"} currently below reorder level.`
                : "No items below reorder level."}
            </span>
            <Button
              type="button"
              size="sm"
              variant="glass"
              disabled={lowStockQ.isLoading || lowProducts.length === 0}
              onClick={addAllLowStock}
            >
              <ShoppingCart /> Add all low-stock items
              {lowProducts.length > 0 ? ` (${lowProducts.length})` : ""}
            </Button>
          </div>
        )}
        <LineItemsEditor
          rows={rows}
          onChange={setRows}
          products={products.data ?? []}
          currency={currency}
          readOnly={ro || itemsLocked}
          useCost
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="po-notes">Notes</Label>
            <Textarea
              id="po-notes"
              readOnly={ro}
              rows={3}
              maxLength={2000}
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </div>
          <dl className="grid grid-cols-2 gap-1 self-start rounded-xl bg-secondary/40 p-3 text-sm tabular-nums">
            <dt>Subtotal</dt>
            <dd className="text-right">{formatMoney(t.subtotal, currency)}</dd>
            <dt>GST</dt>
            <dd className="text-right">{formatMoney(t.tax, currency)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{formatMoney(totalNow, currency)}</dd>
            <dt>Paid to supplier</dt>
            <dd className="text-right">{formatMoney(paidNum, currency)}</dd>
            <dt className="font-semibold">Supplier balance due</dt>
            <dd
              className={`text-right font-semibold ${
                supplierBalanceDue > 0 ? "text-warning" : "text-success"
              }`}
            >
              {formatMoney(supplierBalanceDue, currency)}
            </dd>
          </dl>
        </div>
        {po && ["received", "ordered"].includes(po.status) && (
          <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="po-bill">Supplier bill no.</Label>
              <Input
                id="po-bill"
                readOnly={ro}
                maxLength={60}
                value={f.bill_number}
                onChange={(e) => setF({ ...f, bill_number: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="po-bdate">Bill date</Label>
              <Input
                id="po-bdate"
                type="date"
                readOnly={ro}
                value={f.bill_date}
                onChange={(e) => setF({ ...f, bill_date: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="po-paid">Paid to supplier</Label>
              <Input
                id="po-paid"
                readOnly={ro}
                inputMode="decimal"
                value={f.paid}
                onChange={(e) => setF({ ...f, paid: e.target.value })}
              />
            </div>
          </div>
        )}
        <DialogFooter className="flex-wrap gap-2">
          {po &&
            canWrite &&
            ["draft", "approved", "pending_approval", "ordered"].includes(po.status) && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                disabled={busy}
                onClick={cancel}
              >
                Cancel order
              </Button>
            )}
          {canWrite && (!po || po.status !== "cancelled") && (
            <Button type="button" variant="glass" disabled={busy} onClick={() => save()}>
              Save
            </Button>
          )}
          {canWrite && po?.status === "draft" && (
            <Button type="button" variant="glass" disabled={busy} onClick={requestApproval}>
              <ShieldCheck /> Request approval
            </Button>
          )}
          {canWrite && (!po || ["draft", "approved"].includes(po.status)) && (
            <Button type="button" variant="hero" disabled={busy} onClick={() => save("ordered")}>
              <Send /> Place order
            </Button>
          )}
          {canWrite && po?.status === "ordered" && (
            <Button type="button" variant="hero" disabled={busy} onClick={() => save("received")}>
              <CheckCheck /> Mark received
            </Button>
          )}
          {busy && <Loader2 className="animate-spin" />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
