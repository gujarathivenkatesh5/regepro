import { ShopImage } from "@/components/shop/ShopImage";
import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  CheckCheck,
  Loader2,
  PackagePlus,
  Plus,
  Printer,
  Send,
  ShieldCheck,
} from "lucide-react";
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
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { LineItemsEditor, toItemRows, toLineItems, type ItemRow } from "./LineItems";
import { has, StatusBadge, useCurrency, useProducts, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import { isLowStock, lineTotals, stockValue } from "@/lib/ops-rules";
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

export function ProductsScreen({ businessId, perms }: ModuleProps) {
  const currency = useCurrency(businessId);
  const write = has(perms, "inventory.manage");
  const [move, setMove] = useState<Row | null>(null);
  const qc = useQueryClient();
  return (
    <>
      <RecordTable
        businessId={businessId}
        table="products"
        title="Products & services"
        currency={currency}
        customEntity="products"
        description="Your catalogue for invoices, purchase orders, bookings and the online shop. Stock is changed only by stock movements, sales and purchases."
        canWrite={write}
        order={{ column: "name", ascending: true }}
        search={["name", "sku", "category", "barcode", "hsn"]}
        queryKey={["records", "products", businessId]}
        filters={[{ key: "kind", label: "Type", options: KIND_OPTS }]}
        stats={(rows) => [
          { label: "Items", value: rows.length },
          { label: "Low stock", value: rows.filter((r) => isLowStock(r as never)).length },
          { label: "Stock value (cost)", value: formatMoney(stockValue(rows as never), currency) },
          { label: "In online shop", value: rows.filter((r) => r["show_in_shop"]).length },
        ]}
        fields={[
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
          { key: "price", label: "Selling price", type: "money", required: true, list: true },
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
        ]}
        transform={(v) => {
          if (Number(v["tax_rate"]) < 0 || Number(v["tax_rate"]) > 100)
            return "GST must be between 0 and 100";
          const imgs = cleanImageUrls((v["image_urls"] as string[] | undefined) ?? []);
          if (!imgs.ok) return imgs.error;
          const main = String(v["image_url"] ?? "").trim();
          if (main && !main.startsWith("data:") && !isImageUrl(main)) return IMAGE_URL_ERROR;
          const tags = ((v["tags"] as string[] | undefined) ?? []).slice(0, 20);
          return { ...v, image_urls: imgs.urls, tags };
        }}
        rowActions={(r) =>
          write && r["track_stock"] ? (
            <Button size="sm" variant="ghost" onClick={() => setMove(r)}>
              <PackagePlus /> Stock
            </Button>
          ) : null
        }
      />
      {move && (
        <MovementDialog
          businessId={businessId}
          product={move}
          onClose={() => setMove(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
            void qc.invalidateQueries({ queryKey: ["stock", businessId] });
            void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
            void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
            void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
            void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
            void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
          }}
        />
      )}
    </>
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
          <Button variant="ghost" onClick={onClose}>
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

export function StockScreen({ businessId }: ModuleProps) {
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
          .select("id, name, unit, stock_qty, reorder_level, track_stock")
          .eq("business_id", businessId),
        db.from("warehouses").select("id, name").eq("business_id", businessId),
        db.from("stock_levels").select("*").eq("business_id", businessId),
      ]);
      if (p.error) throw p.error;
      if (w.error) throw w.error;
      if (lv.error) throw lv.error;
      return {
        moves: moves as Row[],
        products: (p.data ?? []) as Row[],
        wh: (w.data ?? []) as Row[],
        levels: (lv.data ?? []) as Row[],
      };
    },
  });
  if (error) return <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const pn = new Map(data.products.map((p) => [p.id, p]));
  const wn = new Map(data.wh.map((w) => [w.id, String(w["name"])]));
  const low = data.products.filter((p) => isLowStock(p as never));
  const expiring = data.moves.filter(
    (m) =>
      m["expiry_date"] &&
      String(m["expiry_date"]) <=
        new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) &&
      Number(m["qty"]) > 0,
  );
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Tracked items" value={data.products.filter((p) => p["track_stock"]).length} />
        <Stat label="Low stock" value={low.length} />
        <Stat label="Batches expiring in 30 days" value={expiring.length} />
        <Stat label="Warehouses" value={data.wh.length} />
      </div>
      {low.length > 0 && (
        <SectionCard title="Reorder now">
          <ul className="grid gap-1 text-sm">
            {low.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2">
                <span className="min-w-0 break-words">{String(p["name"])}</span>
                <span className="shrink-0 text-destructive">
                  {String(p["stock_qty"])} left (reorder at {String(p["reorder_level"])})
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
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
      >
        {data.moves.length === 0 ? (
          <div className="rounded-lg border border-border/70 bg-surface-alt px-4 py-8 text-center text-sm text-muted-foreground">
            No stock movements yet. Use &ldquo;Stock&rdquo; on a tracked product.
          </div>
        ) : (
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
                {data.moves.map((m) => (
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
        )}
      </SectionCard>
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

export function PurchaseOrdersScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const write = has(perms, "purchasing.manage");
  const currency = useCurrency(businessId);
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
  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["approvals", businessId] });
    void qc.invalidateQueries({ queryKey: ["stock", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
    void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
  };
  if (error) return <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const sn = new Map(data.sup.map((s) => [s.id, s.name]));
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Open orders"
          value={
            data.po.filter((p) => ["ordered", "approved", "pending_approval"].includes(p.status))
              .length
          }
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
              .reduce((a, p) => a + Number(p.total) - Number(p.amount_paid), 0),
            currency,
          )}
        />
        <Stat
          label="Received this month"
          value={
            data.po.filter(
              (p) =>
                p.status === "received" &&
                String(p["received_at"] ?? "").startsWith(new Date().toISOString().slice(0, 7)),
            ).length
          }
        />
      </div>
      <SectionCard
        title="Purchase orders"
        description="Draft → (approval if a rule applies) → placed → received. Receiving adds the stock once. Record the supplier bill and what you paid on received orders."
        actions={
          write ? (
            <Button size="sm" variant="hero" onClick={() => setOpen("new")}>
              <Plus /> New purchase order
            </Button>
          ) : undefined
        }
      >
        {data.po.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No purchase orders yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.po.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setOpen(p)}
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
                <span className="font-medium">{formatMoney(Number(p.total), currency)}</span>
                <StatusBadge value={p.status} />
                <Button asChild size="icon" variant="ghost" aria-label={`Print ${p.number}`}>
                  <Link to="/purchase-order/$poId" params={{ poId: p.id }} target="_blank">
                    <Printer />
                  </Link>
                </Button>
              </li>
            ))}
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
          canWrite={write}
          onClose={() => setOpen(null)}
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
  canWrite,
  onClose,
  onSaved,
}: {
  businessId: string;
  po: Po | null;
  suppliers: { id: string; name: string }[];
  warehouses: { id: string; name: string }[];
  currency: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const products = useProducts(businessId);
  const itemsLocked = !!po && !["draft"].includes(po.status);
  const [rows, setRows] = useState<ItemRow[]>(() => toItemRows(po?.items));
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
  const totalNow = useMemo(() => Math.round((t.subtotal + t.tax) * 100) / 100, [t]);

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
      amount_paid: Number(f.paid) || 0,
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
        toast.error("This purchase order no longer exists or you no longer have access to update it.");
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
      else if (!data || data.length === 0) toast.error("This purchase order could not be cancelled.");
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
          <DialogTitle>
            {po ? `Purchase order ${po.number}` : "New purchase order"}{" "}
            {po && <StatusBadge value={po.status} />}
          </DialogTitle>
          <DialogDescription>
            Totals are calculated by the server. Items lock once the order leaves draft.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <SimpleSelect
            id="po-sup"
            label="Supplier"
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
          <dl className="grid grid-cols-2 gap-1 self-start rounded-xl bg-secondary/40 p-3 text-sm">
            <dt>Subtotal</dt>
            <dd className="text-right">{formatMoney(t.subtotal, currency)}</dd>
            <dt>GST</dt>
            <dd className="text-right">{formatMoney(t.tax, currency)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{formatMoney(totalNow, currency)}</dd>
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
              <Button variant="ghost" className="mr-auto text-destructive" disabled={busy} onClick={cancel}>
                Cancel order
              </Button>
            )}
          {canWrite && (!po || po.status !== "cancelled") && (
            <Button variant="glass" disabled={busy} onClick={() => save()}>
              Save
            </Button>
          )}
          {canWrite && po?.status === "draft" && (
            <Button variant="glass" disabled={busy} onClick={requestApproval}>
              <ShieldCheck /> Request approval
            </Button>
          )}
          {canWrite && (!po || ["draft", "approved"].includes(po.status)) && (
            <Button variant="hero" disabled={busy} onClick={() => save("ordered")}>
              <Send /> Place order
            </Button>
          )}
          {canWrite && po?.status === "ordered" && (
            <Button variant="hero" disabled={busy} onClick={() => save("received")}>
              <CheckCheck /> Mark received
            </Button>
          )}
          {busy && <Loader2 className="animate-spin" />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
