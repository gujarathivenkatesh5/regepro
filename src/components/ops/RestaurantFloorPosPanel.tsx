import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  LayoutGrid,
  Minus,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ShoppingCart,
  Trash2,
  Users,
  UtensilsCrossed,
  Wrench,
} from "lucide-react";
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
import { SectionCard } from "@/components/manage/shared";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import {
  addWaitlistEntry,
  closeCashShift,
  createPosOrder,
  deleteDiningTable,
  deleteFloor,
  deleteKitchenStation,
  deleteReservation,
  deleteWaitlistEntry,
  getOpsWorkspace,
  makeOpsKey,
  openCashShift,
  openTableSession,
  recordPosPayment,
  saveDiningTable,
  saveFloor,
  saveKitchenStation,
  saveReservation,
  updateMenuItemMeta,
  updateOrderDispatchStatus,
  updateReservationStatus,
  updateTableStatus,
  updateWaitlistStatus,
} from "@/lib/ops-suite.functions";
import { emitLiveSync } from "@/lib/live-sync";
import {
  calculateGstBill,
  reconcilePayments,
  TABLE_STATUS_META,
  type TableStatus,
} from "@/lib/ops-suite-rules";
import { publicOrigin } from "@/lib/public-origin";
import { useBusinessCategoryMeta, useBusinessLocale } from "./common";
import type { ModuleScreenProps } from "./registry";
import { ThermalPrinterSettingsDialog } from "./ThermalPrinterSettingsDialog";
import { printThermalOrder } from "@/lib/thermal-printer-client";

type SubTab = "floor" | "pos" | "menu_stations" | "reservations";

function subTabLabel(subTab: SubTab, isFoodPos: boolean): string {
  switch (subTab) {
    case "floor":
      return isFoodPos ? "Floor & Tables" : "Desks & Zones";
    case "pos":
      return "POS Billing";
    case "menu_stations":
      return isFoodPos ? "Menu & KOT Stations" : "Catalogue & Prep Stations";
    case "reservations":
      return isFoodPos ? "Reservations & Waitlist" : "Bookings & Waitlist";
  }
}

export function RestaurantFloorPosPanel({
  businessId,
  initialTab = "floor",
  hubManaged = false,
}: {
  businessId: string;
  initialTab?: SubTab;
  hubManaged?: boolean;
}) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const catMeta = useBusinessCategoryMeta(businessId);
  const isFoodPos = catMeta.isFood;
  const fmt = bizLocale.format;
  const [tab, setTab] = useState<SubTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [posCooldownUntil, setPosCooldownUntil] = useState(0);
  const [posNowTick, setPosNowTick] = useState(() => Date.now());
  const [printerOpen, setPrinterOpen] = useState(false);

  useEffect(() => {
    if (posCooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => setPosNowTick(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [posCooldownUntil]);
  const posCooldownSec = Math.max(0, Math.ceil((posCooldownUntil - posNowTick) / 1000));

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadFn = useServerFn(getOpsWorkspace);
  const floorFn = useServerFn(saveFloor);
  const deleteFloorFn = useServerFn(deleteFloor);
  const tableFn = useServerFn(saveDiningTable);
  const deleteTableFn = useServerFn(deleteDiningTable);
  const tableStatusFn = useServerFn(updateTableStatus);
  const openSessionFn = useServerFn(openTableSession);
  const stationFn = useServerFn(saveKitchenStation);
  const deleteStationFn = useServerFn(deleteKitchenStation);
  const menuMetaFn = useServerFn(updateMenuItemMeta);
  const createOrderFn = useServerFn(createPosOrder);
  const updateOrderStatusFn = useServerFn(updateOrderDispatchStatus);
  const payFn = useServerFn(recordPosPayment);
  const openShiftFn = useServerFn(openCashShift);
  const closeShiftFn = useServerFn(closeCashShift);
  const resFn = useServerFn(saveReservation);
  const resStatusFn = useServerFn(updateReservationStatus);
  const deleteResFn = useServerFn(deleteReservation);
  const waitFn = useServerFn(addWaitlistEntry);
  const waitStatusFn = useServerFn(updateWaitlistStatus);
  const deleteWaitFn = useServerFn(deleteWaitlistEntry);

  const q = useQuery({
    queryKey: ["ops-suite", businessId],
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const d = q.data;
  const floors = useMemo(() => d?.floors ?? [], [d?.floors]);
  const tables = useMemo(() => d?.tables ?? [], [d?.tables]);
  const stations = useMemo(() => d?.stations ?? [], [d?.stations]);
  const menu = useMemo(() => d?.menu ?? [], [d?.menu]);
  const orders = d?.orders ?? [];
  const openShift = (d?.cashShifts ?? []).find((s) => s.status === "open") ?? null;

  // Floor & table form
  const [floorName, setFloorName] = useState("");
  const [floorKind, setFloorKind] = useState<
    "indoor" | "outdoor" | "rooftop" | "family" | "private" | "bar" | "takeaway" | "custom"
  >("indoor");
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [tblForm, setTblForm] = useState({
    label: "",
    capacity: "4",
    shape: "square" as "square" | "round" | "rect" | "combined",
    floorId: "",
  });

  // Edit / Delete dialogs
  const [editFloor, setEditFloor] = useState<{
    id: string;
    name: string;
    sectionKind: "indoor" | "outdoor" | "rooftop" | "family" | "private" | "bar" | "takeaway" | "custom";
    active: boolean;
  } | null>(null);
  const [editTable, setEditTable] = useState<{
    id: string;
    label: string;
    capacity: string;
    shape: "square" | "round" | "rect" | "combined";
    floorId: string;
    serviceChargePct: string;
    isActive: boolean;
  } | null>(null);
  const [editStation, setEditStation] = useState<{
    id: string;
    name: string;
    stationKind: "kot" | "bot";
    targetPrepMin: string;
    printerName: string;
    active: boolean;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: "floor"; id: string; label: string; count: number }
    | { kind: "table"; id: string; label: string }
    | { kind: "station"; id: string; label: string }
    | { kind: "reservation"; id: string; label: string }
    | { kind: "waitlist"; id: string; label: string }
    | { kind: "order"; id: string; label: string }
    | null
  >(null);

  const floorNameMap = useMemo(() => new Map(floors.map((f) => [f.id, f.name])), [floors]);
  const tableCountByFloor = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tables) {
      const k = t.floor_id ?? "__main__";
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [tables]);
  const visibleTables = useMemo(
    () =>
      floorFilter === "all"
        ? tables
        : floorFilter === "__main__"
          ? tables.filter((t) => !t.floor_id)
          : tables.filter((t) => t.floor_id === floorFilter),
    [tables, floorFilter],
  );

  // POS cart
  const [search, setSearch] = useState("");
  const [orderType, setOrderType] = useState<"dine_in" | "takeaway" | "delivery" | "counter">(
    isFoodPos ? "dine_in" : "counter",
  );
  useEffect(() => {
    if (catMeta.businessType && !isFoodPos && tables.length === 0 && orderType === "dine_in") {
      setOrderType("counter");
    }
  }, [catMeta.businessType, isFoodPos, tables.length, orderType]);
  const [posTableId, setPosTableId] = useState("");
  const [posCustomerName, setPosCustomerName] = useState("Walk-in");
  const [posDiscount, setPosDiscount] = useState("0");
  const [posNote, setPosNote] = useState("");
  const [cart, setCart] = useState<
    { id: string; name: string; price: number; taxRate: number; qty: number }[]
  >([]);
  const [payMethod, setPayMethod] = useState<
    "cash" | "upi" | "card" | "bank" | "wallet" | "credit"
  >("upi");
  const [payAmount, setPayAmount] = useState("");
  const [draftOrderKey, setDraftOrderKey] = useState(() => makeOpsKey("ord"));
  const [draftPayKey, setDraftPayKey] = useState(() => makeOpsKey("pay"));
  const [openingCash, setOpeningCash] = useState("2000");

  // Station form & inline price drafts
  const [stForm, setStForm] = useState({ name: "", kind: "kot" as "kot" | "bot", targetMin: "15" });
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  // Reservations & Waitlist
  const [resForm, setResForm] = useState({
    customerName: "",
    phone: "",
    date: new Date().toISOString().slice(0, 10),
    time: "20:00",
    partySize: "4",
  });
  const [waitForm, setWaitForm] = useState({ customerName: "", phone: "", partySize: "2" });

  const filteredMenu = useMemo(() => {
    const s = search.trim().toLowerCase();
    return menu.filter(
      (m) => !s || m.name.toLowerCase().includes(s) || m.category.toLowerCase().includes(s),
    );
  }, [menu, search]);

  const selectedTable = tables.find((t) => t.id === posTableId);
  const billPreview = useMemo(
    () =>
      calculateGstBill(
        cart.map((c) => ({ price: c.price, qty: c.qty, taxRate: c.taxRate })),
        Number(posDiscount) || 0,
        {
          defaultTaxRate: Number(d?.taxConfig.default_tax_rate ?? 5),
          pricesIncludeTax: Boolean(d?.taxConfig.prices_include_tax),
          interstateMode: Boolean(d?.taxConfig.interstate_mode),
          serviceChargeEnabled: Boolean(d?.taxConfig.service_charge_enabled),
          serviceChargePct: Number(d?.taxConfig.service_charge_pct ?? 0),
        },
        selectedTable ? Number(selectedTable.service_charge_pct) : undefined,
      ),
    [cart, posDiscount, d?.taxConfig, selectedTable],
  );
  const paymentsByOrder = useMemo(() => {
    const map = new Map<string, { amount: number; status: string }[]>();
    for (const p of d?.payments ?? []) {
      const list = map.get(p.order_id) ?? [];
      list.push({ amount: Number(p.amount ?? 0), status: p.status });
      map.set(p.order_id, list);
    }
    return map;
  }, [d?.payments]);

  async function run(fn: () => Promise<unknown>, okMsg: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await fn();
      const dup = Boolean(
        res && typeof res === "object" && "duplicate" in res && (res as { duplicate?: boolean }).duplicate,
      );
      if (dup) {
        const orderNo =
          "orderNo" in (res as Record<string, unknown>)
            ? (res as { orderNo?: number | string }).orderNo
            : undefined;
        toast.info(orderNo != null ? `Order #${orderNo} was already sent.` : okMsg);
      } else {
        toast.success(okMsg);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ops-suite", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "orders", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "menu", businessId] }),
        qc.invalidateQueries({ queryKey: ["ops", "tables", businessId] }),
        qc.invalidateQueries({ queryKey: ["order-kot-badges", businessId] }),
        qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] }),
        qc.invalidateQueries({ queryKey: ["role-calendar", businessId] }),
        qc.invalidateQueries({ queryKey: ["invoices", businessId] }),
        qc.invalidateQueries({ queryKey: ["finance-dash", businessId] }),
        qc.invalidateQueries({ queryKey: ["stock", businessId] }),
        qc.invalidateQueries({ queryKey: ["records", "products", businessId] }),
        qc.invalidateQueries({ queryKey: ["product-options", businessId] }),
        qc.invalidateQueries({ queryKey: ["loyalty", businessId] }),
      ]);
      emitLiveSync({ businessId, domains: ["orders", "ops", "notifications"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Operation failed");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function addToCart(item: (typeof menu)[number]) {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.id === item.id);
      if (idx >= 0) {
        return prev.map((x, i) => (i === idx ? { ...x, qty: x.qty + 1 } : x));
      }
      return [
        ...prev,
        { id: item.id, name: item.name, price: item.price, taxRate: item.tax_rate, qty: 1 },
      ];
    });
  }

  return (
    <div className="space-y-4">
      {q.error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
          <span>{q.error instanceof Error ? q.error.message : "Could not load floor & POS workspace."}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      )}
      {hubManaged ? (
        <div className="flex flex-wrap items-center gap-2">
          {tab !== "menu_stations" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setTab("menu_stations")}
              >
                {isFoodPos ? (
                  <UtensilsCrossed className="size-4" />
                ) : (
                  <Wrench className="size-4" />
                )}{" "}
                Prep Stations &amp; Tax Config
              </Button>
              {tab !== initialTab && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setTab(initialTab)}
                >
                  <ArrowLeft className="size-4" /> Back to {subTabLabel(initialTab, isFoodPos)}
                </Button>
              )}
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTab(initialTab)}
            >
              <ArrowLeft className="size-4" /> Back to {subTabLabel(initialTab, isFoodPos)}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "floor", label: "Floor & Tables", icon: LayoutGrid },
              { id: "pos", label: "POS Billing", icon: ShoppingCart },
              {
                id: "menu_stations",
                label: isFoodPos ? "Menu & KOT Stations" : "Catalogue & Prep Stations",
                icon: isFoodPos ? UtensilsCrossed : Package,
              },
              { id: "reservations", label: "Reservations & Waitlist", icon: CalendarClock },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={tab === id ? "hero" : "outline"}
              onClick={() => setTab(id)}
            >
              <Icon className="size-4" /> {label}
            </Button>
          ))}
        </div>
      )}

      {/* ---------- FLOOR & TABLES ---------- */}
      {tab === "floor" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard
              title="Floors & Dining Areas"
              description="Indoor, outdoor, rooftop, family, private dining or bar."
            >
              <div className="grid items-end gap-2.5 sm:grid-cols-[minmax(160px,1fr)_auto_auto]">
                <div className="grid gap-1">
                  <Label htmlFor="pos-floor-name" className="text-[11px] font-medium text-muted-foreground">
                    Floor / area name *
                  </Label>
                  <Input
                    id="pos-floor-name"
                    placeholder="e.g. Rooftop Lounge"
                    value={floorName}
                    onChange={(e) => setFloorName(e.target.value)}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pos-floor-kind" className="text-[11px] font-medium text-muted-foreground">
                    Area type
                  </Label>
                  <select
                    id="pos-floor-kind"
                    aria-label="Floor area type"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={floorKind}
                    onChange={(e) => setFloorKind(e.target.value as typeof floorKind)}
                  >
                    <option value="indoor">Indoor</option>
                    <option value="outdoor">Outdoor</option>
                    <option value="rooftop">Rooftop</option>
                    <option value="family">Family</option>
                    <option value="private">Private</option>
                    <option value="bar">Bar</option>
                    <option value="takeaway">Takeaway</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <Button
                  type="button"
                  variant="hero"
                  disabled={busy || !floorName.trim()}
                  onClick={() =>
                    void run(
                      () =>
                        floorFn({
                          data: { businessId, name: floorName.trim(), sectionKind: floorKind },
                        }).then(() => setFloorName("")),
                      "Floor added",
                    )
                  }
                >
                  Add floor
                </Button>
              </div>
              {floors.length > 0 && (
                <div className="mt-3 space-y-2">
                  {floors.map((f) => {
                    const count = tableCountByFloor.get(f.id) ?? 0;
                    return (
                      <div
                        key={f.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-foreground">{f.name}</span>{" "}
                          <Badge variant="outline" className="ml-1 capitalize text-[10px]">
                            {f.section_kind}
                          </Badge>
                          {!f.active && (
                            <Badge variant="secondary" className="ml-1 text-[10px]">
                              Hidden
                            </Badge>
                          )}
                          <span className="ml-2 text-muted-foreground tabular-nums">
                            {count} table{count === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-8 px-2"
                            aria-label={`Edit floor ${f.name}`}
                            disabled={busy}
                            onClick={() =>
                              setEditFloor({
                                id: f.id,
                                name: f.name,
                                sectionKind: (f.section_kind as
                                  | "indoor"
                                  | "outdoor"
                                  | "rooftop"
                                  | "family"
                                  | "private"
                                  | "bar"
                                  | "takeaway"
                                  | "custom") || "indoor",
                                active: f.active !== false,
                              })
                            }
                          >
                            <Pencil className="size-3.5" /> Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-8 px-2 text-destructive hover:text-destructive"
                            aria-label={`Delete floor ${f.name}`}
                            disabled={busy}
                            onClick={() =>
                              setConfirmDelete({ kind: "floor", id: f.id, label: f.name, count })
                            }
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

            <SectionCard
              title="Add Table"
              description="Every table receives a unique tamper-proof QR ordering token."
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="grid gap-1">
                  <Label htmlFor="pos-tbl-label" className="text-[11px] font-medium text-muted-foreground">
                    Table label *
                  </Label>
                  <Input
                    id="pos-tbl-label"
                    placeholder="Label (T1)"
                    value={tblForm.label}
                    onChange={(e) => setTblForm({ ...tblForm, label: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pos-tbl-seats" className="text-[11px] font-medium text-muted-foreground">
                    Seats
                  </Label>
                  <Input
                    id="pos-tbl-seats"
                    type="number"
                    min={1}
                    max={40}
                    placeholder="Seats"
                    value={tblForm.capacity}
                    onChange={(e) => setTblForm({ ...tblForm, capacity: e.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pos-tbl-shape" className="text-[11px] font-medium text-muted-foreground">
                    Table shape
                  </Label>
                  <select
                    id="pos-tbl-shape"
                    aria-label="Table shape"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={tblForm.shape}
                    onChange={(e) =>
                      setTblForm({ ...tblForm, shape: e.target.value as typeof tblForm.shape })
                    }
                  >
                    <option value="square">Square</option>
                    <option value="round">Round</option>
                    <option value="rect">Rectangle</option>
                    <option value="combined">Combined</option>
                  </select>
                </div>
                <div className="grid gap-1">
                  <Label htmlFor="pos-tbl-floor" className="text-[11px] font-medium text-muted-foreground">
                    Floor
                  </Label>
                  <select
                    id="pos-tbl-floor"
                    aria-label="Floor"
                    className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-sm"
                    value={floors.some((f) => f.id === tblForm.floorId) ? tblForm.floorId : ""}
                    onChange={(e) => setTblForm({ ...tblForm, floorId: e.target.value })}
                  >
                    <option value="">Main floor</option>
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <Button
                type="button"
                className="mt-3"
                variant="hero"
                disabled={busy || !tblForm.label.trim()}
                onClick={() =>
                  void run(
                    () =>
                      tableFn({
                        data: {
                          businessId,
                          label: tblForm.label.trim(),
                          capacity: Number(tblForm.capacity) || 4,
                          shape: tblForm.shape,
                          floorId: tblForm.floorId || null,
                        },
                      }).then(() => setTblForm({ ...tblForm, label: "" })),
                    "Table added with QR token",
                  )
                }
              >
                <Plus className="size-4" /> Create table
              </Button>
            </SectionCard>
          </div>

          <SectionCard
            title={`Live Floor Map (${d?.analytics.occupiedTables ?? 0}/${tables.length} occupied)`}
            description="Open table sessions, edit/delete tables, copy or preview QR ordering links, or jump straight to POS billing."
          >
            {tables.length > 0 && floors.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={floorFilter === "all" ? "hero" : "outline"}
                  className="min-h-8 text-xs"
                  onClick={() => setFloorFilter("all")}
                >
                  All floors ({tables.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={floorFilter === "__main__" ? "hero" : "outline"}
                  className="min-h-8 text-xs"
                  onClick={() => setFloorFilter("__main__")}
                >
                  Main floor ({tableCountByFloor.get("__main__") ?? 0})
                </Button>
                {floors.map((f) => (
                  <Button
                    key={f.id}
                    type="button"
                    size="sm"
                    variant={floorFilter === f.id ? "hero" : "outline"}
                    className="min-h-8 text-xs"
                    onClick={() => setFloorFilter(f.id)}
                  >
                    {f.name} ({tableCountByFloor.get(f.id) ?? 0})
                  </Button>
                ))}
              </div>
            )}
            {visibleTables.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                {tables.length === 0
                  ? "No tables yet. Create your first table above."
                  : "No tables on this floor."}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleTables.map((t) => {
                  const meta = TABLE_STATUS_META[t.status] ?? TABLE_STATUS_META.available;
                  const qrUrl = `/order/${businessId}?table=${encodeURIComponent(t.token)}`;
                  const floorLabel = t.floor_id ? (floorNameMap.get(t.floor_id) ?? "Main floor") : "Main floor";
                  return (
                    <article
                      key={t.id}
                      className={`flex flex-col gap-2.5 rounded-2xl border p-3.5 ${
                        t.shape === "round" ? "rounded-3xl" : ""
                      } ${t.is_active === false ? "border-dashed opacity-75" : "border-border"} bg-card`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-display text-lg font-bold">{t.label}</p>
                            {t.is_active === false && (
                              <Badge variant="secondary" className="text-[10px]">
                                Inactive
                              </Badge>
                            )}
                          </div>
                          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                            <Users className="size-3" /> {t.current_guests}/{t.capacity} · {t.shape} · {floorLabel}
                            {Number(t.service_charge_pct) > 0 ? ` · ${t.service_charge_pct}% svc` : ""}
                          </p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                        >
                          <span className={`size-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                      </div>

                      <select
                        aria-label={`Status for ${t.label}`}
                        className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                        value={t.status}
                        onChange={(e) =>
                          void run(
                            () =>
                              tableStatusFn({
                                data: {
                                  businessId,
                                  tableId: t.id,
                                  status: e.target.value as TableStatus,
                                },
                              }),
                            `${t.label} marked ${e.target.value.replace(/_/g, " ")}`,
                          )
                        }
                      >
                        {(Object.keys(TABLE_STATUS_META) as TableStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {TABLE_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>

                      <div className="flex flex-wrap gap-1.5">
                        {(t.status === "bill_requested" || t.status === "payment_pending") && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-9 text-xs"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () =>
                                    tableStatusFn({
                                      data: {
                                        businessId,
                                        tableId: t.id,
                                        status: "available",
                                      },
                                    }),
                                  `Table ${t.label} marked paid & cleared`,
                                )
                              }
                            >
                              <CheckCircle2 className="size-3" /> Mark paid &amp; clear
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-9 text-xs text-destructive hover:text-destructive"
                              disabled={busy}
                              onClick={() =>
                                void run(
                                  () =>
                                    tableStatusFn({
                                      data: {
                                        businessId,
                                        tableId: t.id,
                                        status: "cleaning",
                                      },
                                    }),
                                  `Alert cleared — ${t.label} marked cleaning`,
                                )
                              }
                            >
                              <Trash2 className="size-3" /> Clear alert
                            </Button>
                          </>
                        )}
                        {t.status === "available" && t.is_active !== false && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 text-xs"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                () =>
                                  openSessionFn({
                                    data: {
                                      businessId,
                                      tableId: t.id,
                                      guestCount: Math.min(2, t.capacity),
                                    },
                                  }),
                                `Session opened for ${t.label}`,
                              )
                            }
                          >
                            Seat guests
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="hero"
                          className="h-9 text-xs"
                          onClick={() => {
                            setPosTableId(t.id);
                            setOrderType("dine_in");
                            setTab("pos");
                          }}
                        >
                          POS Order
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 text-xs"
                          onClick={() => {
                            const full = `${publicOrigin()}${qrUrl}`;
                            void navigator.clipboard.writeText(full).then(
                              () => toast.success(`QR URL copied for ${t.label}`),
                              () => toast.error("Could not copy QR URL"),
                            );
                          }}
                        >
                          <QrCode className="size-3" /> QR Link
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 text-xs"
                          asChild
                        >
                          <a href={qrUrl} target="_blank" rel="noreferrer">
                            <ExternalLink className="size-3" /> Open
                          </a>
                        </Button>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 text-xs"
                          disabled={busy}
                          onClick={() =>
                            setEditTable({
                              id: t.id,
                              label: t.label,
                              capacity: String(t.capacity),
                              shape: t.shape,
                              floorId: t.floor_id ?? "",
                              serviceChargePct: String(Number(t.service_charge_pct || 0)),
                              isActive: t.is_active !== false,
                            })
                          }
                        >
                          <Pencil className="size-3.5" /> Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 px-2 text-xs text-destructive hover:text-destructive"
                          disabled={busy}
                          aria-label={`Delete table ${t.label}`}
                          onClick={() =>
                            setConfirmDelete({ kind: "table", id: t.id, label: t.label })
                          }
                        >
                          <Trash2 className="size-3.5" /> Delete
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* ---------- POS TERMINAL ---------- */}
      {tab === "pos" && (
        <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <SectionCard
              title={isFoodPos ? "POS Terminal" : "Counter POS & Quick Billing"}
              description={
                isFoodPos
                  ? "Fast billing with server-side GST math, automatic KOT/BOT routing, split payments & cash drawer shift tracking."
                  : "Fast billing with tax calculation, split payments & cash drawer shift tracking."
              }
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPrinterOpen(true)}
                >
                  <Printer className="size-3.5" /> 58mm / Setup
                </Button>
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <Input
                  className="max-w-xs"
                  placeholder={isFoodPos ? "Search menu item or category..." : "Search catalogue item or category..."}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {openShift ? (
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline">Drawer open ({fmt(openShift.opening_cash)})</Badge>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const c = window.prompt(
                          `Counted closing cash (${bizLocale.symbol}):`,
                          String(openShift.opening_cash),
                        );
                        if (c !== null && c.trim() !== "" && Number.isFinite(Number(c)) && Number(c) >= 0) {
                          void run(
                            () =>
                              closeShiftFn({
                                data: { businessId, shiftId: openShift.id, countedCash: Number(c.trim()) },
                              }),
                            "Cash drawer closed & reconciled",
                          );
                        }
                      }}
                    >
                      Close Drawer
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Input
                      className="h-8 w-24 text-xs"
                      type="number"
                      value={openingCash}
                      onChange={(e) => setOpeningCash(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void run(
                          () =>
                            openShiftFn({
                              data: { businessId, openingCash: Number(openingCash) || 0 },
                            }),
                          "Cash drawer opened",
                        )
                      }
                    >
                      Open Drawer
                    </Button>
                  </div>
                )}
              </div>

              {filteredMenu.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  {isFoodPos
                    ? "No menu items found. Add items in the Menu tab first."
                    : "No catalogue items found. Add items in the Catalogue tab first."}
                </p>
              ) : (
                <>
                  {menu.some((m) => Number(m.price) === 0) && (
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Items at {fmt(0)} still need {isFoodPos ? "a menu price" : "pricing"} (such as items imported from Business setup).
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-7 py-1 text-xs"
                        onClick={() => setTab("menu_stations")}
                      >
                        Set prices
                      </Button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {filteredMenu.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!item.is_available}
                        onClick={() => addToCart(item)}
                        className="flex flex-col items-start gap-1 rounded-xl border border-border bg-card p-3 text-left transition hover:border-primary disabled:opacity-50"
                      >
                        <span className="line-clamp-1 font-medium">{item.name}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {item.category || "General"} · {bizLocale.taxLabel} {item.tax_rate}%
                        </span>
                        <span className="mt-auto font-mono text-sm font-bold text-primary tabular-nums">
                          {fmt(item.price)}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </SectionCard>

            <SectionCard
              title="Recent POS Orders & Split Payments"
              description="Record partial/split payments, issue linked tax invoices & deduct recipes once."
            >
              <div className="space-y-2.5">
                {orders.slice(0, 12).map((o) => {
                  const orderTotal = Number(o.grand_total || o.subtotal || 0);
                  const rec = reconcilePayments(orderTotal, paymentsByOrder.get(o.id) ?? []);
                  const remaining = rec.balance > 0 ? rec.balance : orderTotal;
                  return (
                  <div
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold">
                        #{o.order_no} · {o.table_label ? `Table ${o.table_label}` : o.order_type} ·{" "}
                        {o.customer_name || "Walk-in"}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        {fmt(orderTotal)} · {bizLocale.taxLabel} {fmt(o.tax_total)}
                        {o.payment_status === "partial" && rec.paidTotal > 0
                          ? ` · Paid ${fmt(rec.paidTotal)} · Due ${fmt(remaining)}`
                          : ""}
                        {o.inventory_deducted_at ? " · Stock deducted" : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={o.payment_status === "paid" ? "default" : "outline"}
                        className="capitalize"
                      >
                        {o.payment_status}
                      </Badge>
                      {o.payment_status !== "paid" && (
                        <>
                          <select
                            aria-label={`Payment method for order #${o.order_no}`}
                            className="h-9 rounded border border-border bg-background px-2 text-xs"
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                          >
                            <option value="upi">UPI</option>
                            <option value="cash">Cash</option>
                            <option value="card">Card</option>
                            <option value="bank">Bank</option>
                            <option value="wallet">Wallet</option>
                            <option value="credit">Credit</option>
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant="hero"
                            className="h-9 text-xs"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                () =>
                                  payFn({
                                    data: {
                                      businessId,
                                      orderId: o.id,
                                      method: payMethod,
                                      amount:
                                        Number(payAmount) > 0
                                          ? Number(payAmount)
                                          : remaining,
                                      idempotencyKey: draftPayKey,
                                    },
                                  }).then(() => {
                                    setPayAmount("");
                                    setDraftPayKey(makeOpsKey("pay"));
                                  }),
                                "Payment recorded & invoice synced",
                              )
                            }
                          >
                            <CreditCard className="size-3.5" /> Collect
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 min-w-9 text-xs"
                        aria-label={`Print order #${o.order_no}`}
                        onClick={() =>
                          void printThermalOrder(businessId, {
                            orderNo: o.order_no,
                            businessName: d?.taxConfig?.legal_name || bizLocale.businessName,
                            tableLabel: o.table_label,
                            orderType: o.order_type || o.mode,
                            customerName: o.customer_name,
                            customerPhone: o.customer_phone,
                            createdAt: o.created_at,
                            status: o.status,
                            paymentStatus: o.payment_status,
                            paidAmount: rec.paidTotal,
                            items: (o.items ?? []).map((it) => ({
                              name: it.name,
                              qty: it.qty,
                              price: it.price,
                              customizations: it.customizations,
                              specialNote: it.specialNote,
                            })),
                            subtotal: o.subtotal,
                            discount: o.discount,
                            serviceCharge: o.service_charge,
                            taxTotal: o.tax_total,
                            grandTotal: orderTotal,
                            taxLabel: bizLocale.taxLabel,
                            taxId: d?.taxConfig?.gstin,
                            note: o.note,
                            currency: bizLocale.currency,
                            locale: bizLocale.locale,
                          })
                        }
                      >
                        <Printer className="size-3.5" />
                      </Button>
                      {o.status !== "cancelled" && (
                        <CopyOrderReviewLinkButton
                          businessId={businessId}
                          orderId={o.id}
                          source="customer_orders"
                          orderLabel={o.order_no}
                          compact
                        />
                      )}
                      {o.payment_status === "unpaid" &&
                        !["completed", "cancelled"].includes(o.status) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-9 px-2 text-xs text-destructive hover:text-destructive"
                            aria-label={`Cancel order #${o.order_no}`}
                            disabled={busy}
                            onClick={() =>
                              setConfirmDelete({
                                kind: "order",
                                id: o.id,
                                label: `Order #${o.order_no}`,
                              })
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Current Bill"
            description={
              isFoodPos
                ? "Auto-routes items to KOT / BOT stations on submit."
                : "Fast checkout with automatic tax calculation and receipt printing."
            }
          >
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Order type"
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as typeof orderType)}
                >
                  {(isFoodPos || tables.length > 0) && <option value="dine_in">Dine-in</option>}
                  <option value="takeaway">{isFoodPos ? "Takeaway" : "Pickup"}</option>
                  <option value="delivery">Delivery</option>
                  <option value="counter">{isFoodPos ? "Counter sale" : "Walk-in / Counter"}</option>
                </select>
                <select
                  aria-label="Table for order"
                  className="h-9 w-full min-w-0 max-w-full rounded-md border border-border bg-background px-2 text-xs"
                  value={tables.some((t) => t.id === posTableId) ? posTableId : ""}
                  onChange={(e) => setPosTableId(e.target.value)}
                >
                  <option value="">No table</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                placeholder="Customer name"
                value={posCustomerName}
                onChange={(e) => setPosCustomerName(e.target.value)}
              />
              {cart.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  {isFoodPos
                    ? "Tap menu items to build an order."
                    : "Tap catalogue items to build an order."}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {cart.map((c) => (
                    <li key={c.id} className="flex min-w-0 items-center justify-between gap-2 py-2 text-xs">
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="size-9"
                          aria-label={`Decrease quantity for ${c.name}`}
                          onClick={() =>
                            setCart((p) =>
                              p
                                .map((x) => (x.id === c.id ? { ...x, qty: x.qty - 1 } : x))
                                .filter((x) => x.qty > 0),
                            )
                          }
                        >
                          <Minus className="size-3.5" />
                        </Button>
                        <span className="w-5 text-center tabular-nums">{c.qty}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="size-9"
                          aria-label={`Increase quantity for ${c.name}`}
                          onClick={() =>
                            setCart((p) =>
                              p.map((x) => (x.id === c.id ? { ...x, qty: x.qty + 1 } : x)),
                            )
                          }
                        >
                          <Plus className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-9 text-destructive"
                          aria-label={`Remove ${c.name}`}
                          onClick={() => setCart((p) => p.filter((x) => x.id !== c.id))}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div>
                  <Label className="text-[11px]">Discount ({bizLocale.symbol})</Label>
                  <Input
                    type="number"
                    min={0}
                    value={posDiscount}
                    onChange={(e) => setPosDiscount(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Split pay amt (optional)</Label>
                  <Input
                    type="number"
                    min={0}
                    placeholder="Full bill"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
              </div>
              <Input
                placeholder={isFoodPos ? "Kitchen / special note" : "Order / special note"}
                value={posNote}
                onChange={(e) => setPosNote(e.target.value)}
              />
              <div className="space-y-1 rounded-xl border border-border bg-muted/30 p-3 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{fmt(billPreview.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tax ({bizLocale.taxLabel})</span>
                  <span>{fmt(billPreview.taxTotal)}</span>
                </div>
                {billPreview.serviceCharge > 0 && (
                  <div className="flex justify-between">
                    <span>Service charge</span>
                    <span>{fmt(billPreview.serviceCharge)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold">
                  <span>Total</span>
                  <span>{fmt(billPreview.grandTotal)}</span>
                </div>
              </div>
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="hero"
                  className="w-full"
                  disabled={busy || posCooldownSec > 0 || cart.length === 0}
                  onClick={() =>
                    void run(
                      async () => {
                        const res = await createOrderFn({
                          data: {
                            businessId,
                            tableId: posTableId || null,
                            customerName: posCustomerName || "Walk-in",
                            orderType,
                            items: cart.map((c) => ({ id: c.id, qty: c.qty })),
                            discount: Number(posDiscount) || 0,
                            note: posNote,
                            idempotencyKey: draftOrderKey,
                          },
                        });
                        setCart([]);
                        setPosNote("");
                        setPosDiscount("0");
                        setDraftOrderKey(makeOpsKey("ord"));
                        const now = Date.now();
                        setPosCooldownUntil(now + 4000);
                        setPosNowTick(now);
                        return res;
                      },
                      isFoodPos
                        ? "Order sent & KOT/BOT tickets generated!"
                        : "Order created & ready for billing!",
                    )
                  }
                >
                  <CheckCircle2 className="size-4" />{" "}
                  {posCooldownSec > 0
                    ? `Order Sent · Wait ${posCooldownSec}s`
                    : isFoodPos
                      ? "Send Order & Generate KOT"
                      : "Create Order & Bill"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={cart.length === 0}
                  onClick={() =>
                    void printThermalOrder(businessId, {
                      orderNo: "DRAFT",
                      businessName: d?.taxConfig?.legal_name || bizLocale.businessName,
                      tableLabel: tables.find((t) => t.id === posTableId)?.label || "",
                      orderType,
                      customerName: posCustomerName || "Walk-in",
                      paymentStatus: "unpaid",
                      items: cart.map((c) => ({ name: c.name, qty: c.qty, price: c.price })),
                      subtotal: billPreview.subtotal,
                      discount: Number(posDiscount) || 0,
                      serviceCharge: billPreview.serviceCharge,
                      taxTotal: billPreview.taxTotal,
                      grandTotal: billPreview.grandTotal,
                      taxLabel: bizLocale.taxLabel,
                      taxId: d?.taxConfig?.gstin,
                      note: posNote,
                      currency: bizLocale.currency,
                      locale: bizLocale.locale,
                    })
                  }
                >
                  <Printer className="size-4" /> Print Draft Bill (Thermal)
                </Button>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- STATIONS & MENU ROUTING ---------- */}
      {tab === "menu_stations" && (
        <div className="space-y-4">
          <SectionCard
            title={isFoodPos ? "Kitchen & Bar Stations" : "Preparation & Service Stations"}
            description={
              isFoodPos
                ? "Create Main Kitchen, Tandoor, Chinese, Bakery, Beverage Counter, Dessert or Bar stations."
                : "Create service bays, packing counters, or custom prep stations for ticket routing."
            }
          >
            <div className="flex flex-wrap gap-2">
              <Input
                className="min-w-[160px] flex-1"
                placeholder={
                  isFoodPos
                    ? "Station name (e.g. Tandoor)"
                    : "Station name (e.g. Express Packing)"
                }
                value={stForm.name}
                onChange={(e) => setStForm({ ...stForm, name: e.target.value })}
              />
              <select
                aria-label="Station type"
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                value={stForm.kind}
                onChange={(e) => setStForm({ ...stForm, kind: e.target.value as "kot" | "bot" })}
              >
                <option value="kot">{isFoodPos ? "Kitchen (KOT)" : "Prep Station"}</option>
                <option value="bot">{isFoodPos ? "Bar / Beverage (BOT)" : "Counter / Beverage"}</option>
              </select>
              <Input
                className="w-24"
                type="number"
                min={1}
                placeholder="Target min"
                value={stForm.targetMin}
                onChange={(e) => setStForm({ ...stForm, targetMin: e.target.value })}
              />
              <Button
                type="button"
                variant="hero"
                disabled={busy || !stForm.name.trim()}
                onClick={() =>
                  void run(
                    () =>
                      stationFn({
                        data: {
                          businessId,
                          name: stForm.name.trim(),
                          stationKind: stForm.kind,
                          targetPrepMin: Number(stForm.targetMin) || 15,
                        },
                      }).then(() => setStForm({ ...stForm, name: "" })),
                    "Station created",
                  )
                }
              >
                Add station
              </Button>
            </div>
            {stations.length > 0 && (
              <div className="mt-3 space-y-2">
                {stations.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-foreground">{s.name}</span>{" "}
                      <Badge
                        variant={s.station_kind === "bot" ? "secondary" : "outline"}
                        className="ml-1 text-[10px]"
                      >
                        {s.station_kind.toUpperCase()}
                      </Badge>
                      {!s.active && (
                        <Badge variant="secondary" className="ml-1 text-[10px]">
                          Inactive
                        </Badge>
                      )}
                      <span className="ml-2 text-muted-foreground tabular-nums">
                        {s.target_prep_min}m prep
                        {s.printer_name ? ` · ${s.printer_name}` : ""}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2"
                        disabled={busy}
                        onClick={() =>
                          setEditStation({
                            id: s.id,
                            name: s.name,
                            stationKind: s.station_kind,
                            targetPrepMin: String(s.target_prep_min),
                            printerName: s.printer_name || "",
                            active: s.active !== false,
                          })
                        }
                      >
                        <Pencil className="size-3.5" /> Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-destructive hover:text-destructive"
                        disabled={busy}
                        aria-label={`Delete station ${s.name}`}
                        onClick={() =>
                          setConfirmDelete({ kind: "station", id: s.id, label: s.name })
                        }
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Item Pricing, Routing & GST Mapping"
            description={
              isFoodPos
                ? "Set item prices and map every menu item to its kitchen/bar station and GST rate."
                : "Set item prices and map every item to its prep station and tax rate."
            }
          >
            <div className="divide-y divide-border text-xs">
              {menu.map((item) => {
                const draftPrice = priceDrafts[item.id] ?? String(item.price);
                const parsedPrice = Number(draftPrice);
                const dirtyPrice =
                  draftPrice.trim() !== "" &&
                  Number.isFinite(parsedPrice) &&
                  parsedPrice >= 0 &&
                  parsedPrice !== Number(item.price);
                return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <p className="text-sm font-medium">{item.name}</p>
                    <p className="text-muted-foreground">
                      {fmt(item.price)} · {item.category || (isFoodPos ? "Menu" : "Catalogue")} · {item.menu_window}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label={`Price for ${item.name}`}
                        className="h-8 w-24 text-xs tabular-nums"
                        type="number"
                        min={0}
                        step="0.01"
                        value={draftPrice}
                        onChange={(e) =>
                          setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant={dirtyPrice ? "hero" : "outline"}
                        className="h-8 px-2 text-xs"
                        disabled={busy || !dirtyPrice}
                        onClick={() =>
                          void run(
                            () =>
                              menuMetaFn({
                                data: {
                                  businessId,
                                  itemId: item.id,
                                  kotStationId: item.kot_station_id,
                                  price: parsedPrice,
                                  taxRate: item.tax_rate,
                                  spiceLevel: (item.spice_level as "none") || "none",
                                  prepTimeMin: item.prep_time_min,
                                  menuWindow: (item.menu_window as "all_day") || "all_day",
                                  imageUrl: item.image_url,
                                },
                              }).then(() =>
                                setPriceDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[item.id];
                                  return next;
                                }),
                              ),
                            `${item.name} price updated`,
                          )
                        }
                      >
                        Save
                      </Button>
                    </div>
                    <select
                      aria-label={`Station for ${item.name}`}
                      className="h-8 rounded border border-border bg-background px-2 text-xs"
                      value={item.kot_station_id ?? ""}
                      onChange={(e) =>
                        void run(
                          () =>
                            menuMetaFn({
                              data: {
                                businessId,
                                itemId: item.id,
                                kotStationId: e.target.value || null,
                                taxRate: item.tax_rate,
                                spiceLevel: (item.spice_level as "none") || "none",
                                prepTimeMin: item.prep_time_min,
                                menuWindow: (item.menu_window as "all_day") || "all_day",
                                imageUrl: item.image_url,
                              },
                            }),
                          `${item.name} station updated`,
                        )
                      }
                    >
                      <option value="">{isFoodPos ? "Default Kitchen" : "Default Station"}</option>
                      {stations.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.station_kind.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- RESERVATIONS & WAITLIST ---------- */}
      {tab === "reservations" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard
            title="Table Reservations"
            description="Track bookings, deposits, seated status & no-shows."
          >
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                placeholder="Guest name"
                value={resForm.customerName}
                onChange={(e) => setResForm({ ...resForm, customerName: e.target.value })}
              />
              <Input
                placeholder="Phone"
                value={resForm.phone}
                onChange={(e) => setResForm({ ...resForm, phone: e.target.value })}
              />
              <Input
                type="date"
                value={resForm.date}
                onChange={(e) => setResForm({ ...resForm, date: e.target.value })}
              />
              <Input
                type="time"
                value={resForm.time}
                onChange={(e) => setResForm({ ...resForm, time: e.target.value })}
              />
              <Input
                type="number"
                min={1}
                placeholder="Guests"
                value={resForm.partySize}
                onChange={(e) => setResForm({ ...resForm, partySize: e.target.value })}
              />
              <Button
                type="button"
                variant="hero"
                disabled={busy || !resForm.customerName.trim()}
                onClick={() =>
                  void run(
                    () =>
                      resFn({
                        data: {
                          businessId,
                          customerName: resForm.customerName.trim(),
                          customerPhone: resForm.phone,
                          reservationDate: resForm.date,
                          reservationTime: resForm.time,
                          partySize: Number(resForm.partySize) || 2,
                        },
                      }).then(() => setResForm({ ...resForm, customerName: "", phone: "" })),
                    "Reservation saved",
                  )
                }
              >
                Book table
              </Button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.reservations ?? []).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                >
                  <div>
                    <p className="font-semibold">
                      {r.customer_name} ({r.party_size} guests)
                    </p>
                    <p className="text-muted-foreground">
                      {r.reservation_date} · {r.reservation_time}{" "}
                      {r.customer_phone ? `· ${r.customer_phone}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Status for reservation ${r.customer_name}`}
                      className="h-9 rounded border border-border bg-background px-2 text-xs"
                      value={r.status}
                      onChange={(e) =>
                        void run(
                          () =>
                            resStatusFn({
                              data: {
                                businessId,
                                id: r.id,
                                status: e.target.value as
                                  | "pending"
                                  | "confirmed"
                                  | "seated"
                                  | "completed"
                                  | "cancelled"
                                  | "no_show",
                              },
                            }),
                          "Reservation updated",
                        )
                      }
                    >
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="seated">Seated</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="no_show">No-show</option>
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-9 px-2 text-destructive hover:text-destructive"
                      aria-label={`Delete reservation for ${r.customer_name}`}
                      disabled={busy}
                      onClick={() =>
                        setConfirmDelete({
                          kind: "reservation",
                          id: r.id,
                          label: r.customer_name,
                        })
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Walk-In Waitlist"
            description="Estimated wait time calculates automatically from parties ahead and party size."
          >
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                placeholder="Guest name"
                value={waitForm.customerName}
                onChange={(e) => setWaitForm({ ...waitForm, customerName: e.target.value })}
              />
              <Input
                placeholder="Phone"
                value={waitForm.phone}
                onChange={(e) => setWaitForm({ ...waitForm, phone: e.target.value })}
              />
              <Input
                type="number"
                min={1}
                placeholder="Party size"
                value={waitForm.partySize}
                onChange={(e) => setWaitForm({ ...waitForm, partySize: e.target.value })}
              />
              <Button
                type="button"
                variant="hero"
                disabled={busy || !waitForm.customerName.trim()}
                onClick={() =>
                  void run(
                    () =>
                      waitFn({
                        data: {
                          businessId,
                          customerName: waitForm.customerName.trim(),
                          customerPhone: waitForm.phone,
                          partySize: Number(waitForm.partySize) || 2,
                        },
                      }).then(() => setWaitForm({ ...waitForm, customerName: "", phone: "" })),
                    "Added to waitlist",
                  )
                }
              >
                Add to queue
              </Button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(d?.waitlist ?? []).map((w) => (
                <div
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3"
                >
                  <div>
                    <p className="font-semibold">
                      #{w.queue_no} · {w.customer_name} ({w.party_size})
                    </p>
                    <p className="text-muted-foreground">Est. wait ~{w.estimated_wait_min} min</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`Status for waitlist ${w.customer_name}`}
                      className="h-9 rounded border border-border bg-background px-2 text-xs"
                      value={w.status}
                      onChange={(e) =>
                        void run(
                          () =>
                            waitStatusFn({
                              data: {
                                businessId,
                                id: w.id,
                                status: e.target.value as
                                  | "waiting"
                                  | "notified"
                                  | "seated"
                                  | "abandoned",
                              },
                            }),
                          "Waitlist updated",
                        )
                      }
                    >
                      <option value="waiting">Waiting</option>
                      <option value="notified">Notified</option>
                      <option value="seated">Seated</option>
                      <option value="abandoned">Abandoned</option>
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-9 px-2 text-destructive hover:text-destructive"
                      aria-label={`Delete waitlist entry for ${w.customer_name}`}
                      disabled={busy}
                      onClick={() =>
                        setConfirmDelete({
                          kind: "waitlist",
                          id: w.id,
                          label: w.customer_name,
                        })
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------- EDIT FLOOR DIALOG ---------- */}
      <Dialog open={editFloor !== null} onOpenChange={(o) => !o && setEditFloor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Floor / Dining Area</DialogTitle>
            <DialogDescription>Rename this area, change its section type, or hide it.</DialogDescription>
          </DialogHeader>
          {editFloor && (
            <div className="grid gap-3 py-2">
              <div className="grid gap-1.5">
                <Label htmlFor="edit-floor-name">Floor name</Label>
                <Input
                  id="edit-floor-name"
                  value={editFloor.name}
                  onChange={(e) => setEditFloor({ ...editFloor, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-floor-kind">Area type</Label>
                <select
                  id="edit-floor-kind"
                  className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                  value={editFloor.sectionKind}
                  onChange={(e) =>
                    setEditFloor({
                      ...editFloor,
                      sectionKind: e.target.value as typeof editFloor.sectionKind,
                    })
                  }
                >
                  <option value="indoor">Indoor</option>
                  <option value="outdoor">Outdoor</option>
                  <option value="rooftop">Rooftop</option>
                  <option value="family">Family</option>
                  <option value="private">Private</option>
                  <option value="bar">Bar</option>
                  <option value="takeaway">Takeaway</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                Active / visible on floor map
                <Switch
                  checked={editFloor.active}
                  onCheckedChange={(v) => setEditFloor({ ...editFloor, active: v })}
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditFloor(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editFloor?.name.trim()}
              onClick={() => {
                if (!editFloor) return;
                void run(
                  () =>
                    floorFn({
                      data: {
                        id: editFloor.id,
                        businessId,
                        name: editFloor.name.trim(),
                        sectionKind: editFloor.sectionKind,
                        active: editFloor.active,
                      },
                    }).then(() => setEditFloor(null)),
                  "Floor updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- EDIT TABLE DIALOG ---------- */}
      <Dialog open={editTable !== null} onOpenChange={(o) => !o && setEditTable(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Table</DialogTitle>
            <DialogDescription>
              Update label, capacity, floor, service charge, or active state. Existing QR links keep working.
            </DialogDescription>
          </DialogHeader>
          {editTable && (
            <div className="grid gap-3 py-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-tbl-label">Table label</Label>
                  <Input
                    id="edit-tbl-label"
                    value={editTable.label}
                    onChange={(e) => setEditTable({ ...editTable, label: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-tbl-cap">Seats</Label>
                  <Input
                    id="edit-tbl-cap"
                    type="number"
                    min={1}
                    max={40}
                    value={editTable.capacity}
                    onChange={(e) => setEditTable({ ...editTable, capacity: e.target.value })}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-tbl-shape">Shape</Label>
                  <select
                    id="edit-tbl-shape"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={editTable.shape}
                    onChange={(e) =>
                      setEditTable({
                        ...editTable,
                        shape: e.target.value as typeof editTable.shape,
                      })
                    }
                  >
                    <option value="square">Square</option>
                    <option value="round">Round</option>
                    <option value="rect">Rectangle</option>
                    <option value="combined">Combined</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-tbl-floor">Floor</Label>
                  <select
                    id="edit-tbl-floor"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={editTable.floorId}
                    onChange={(e) => setEditTable({ ...editTable, floorId: e.target.value })}
                  >
                    <option value="">Main floor</option>
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-tbl-svc">Service charge % (optional)</Label>
                <Input
                  id="edit-tbl-svc"
                  type="number"
                  min={0}
                  max={25}
                  step="0.5"
                  value={editTable.serviceChargePct}
                  onChange={(e) =>
                    setEditTable({ ...editTable, serviceChargePct: e.target.value })
                  }
                />
              </div>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                Active (QR ordering enabled)
                <Switch
                  checked={editTable.isActive}
                  onCheckedChange={(v) => setEditTable({ ...editTable, isActive: v })}
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditTable(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editTable?.label.trim()}
              onClick={() => {
                if (!editTable) return;
                void run(
                  () =>
                    tableFn({
                      data: {
                        id: editTable.id,
                        businessId,
                        label: editTable.label.trim(),
                        capacity: Math.max(1, Math.min(40, Number(editTable.capacity) || 4)),
                        shape: editTable.shape,
                        floorId: editTable.floorId || null,
                        serviceChargePct: Math.max(
                          0,
                          Math.min(25, Number(editTable.serviceChargePct) || 0),
                        ),
                        isActive: editTable.isActive,
                      },
                    }).then(() => setEditTable(null)),
                  "Table updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- EDIT STATION DIALOG ---------- */}
      <Dialog open={editStation !== null} onOpenChange={(o) => !o && setEditStation(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {isFoodPos ? "Edit Kitchen / Bar Station" : "Edit Prep Station"}
            </DialogTitle>
            <DialogDescription>
              Update station name, routing type, target prep time, or printer mapping.
            </DialogDescription>
          </DialogHeader>
          {editStation && (
            <div className="grid gap-3 py-2">
              <div className="grid gap-1.5">
                <Label htmlFor="edit-st-name">Station name</Label>
                <Input
                  id="edit-st-name"
                  value={editStation.name}
                  onChange={(e) => setEditStation({ ...editStation, name: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-st-kind">Type</Label>
                  <select
                    id="edit-st-kind"
                    className="h-9 rounded-md border border-border bg-background px-2 text-sm"
                    value={editStation.stationKind}
                    onChange={(e) =>
                      setEditStation({
                        ...editStation,
                        stationKind: e.target.value as "kot" | "bot",
                      })
                    }
                  >
                    <option value="kot">{isFoodPos ? "Kitchen (KOT)" : "Prep Station"}</option>
                    <option value="bot">{isFoodPos ? "Bar / Beverage (BOT)" : "Counter / Beverage"}</option>
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="edit-st-min">Target prep (min)</Label>
                  <Input
                    id="edit-st-min"
                    type="number"
                    min={1}
                    max={180}
                    value={editStation.targetPrepMin}
                    onChange={(e) =>
                      setEditStation({ ...editStation, targetPrepMin: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="edit-st-printer">Printer name (optional)</Label>
                <Input
                  id="edit-st-printer"
                  value={editStation.printerName}
                  onChange={(e) =>
                    setEditStation({ ...editStation, printerName: e.target.value })
                  }
                />
              </div>
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
                Active station
                <Switch
                  checked={editStation.active}
                  onCheckedChange={(v) => setEditStation({ ...editStation, active: v })}
                />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditStation(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={busy || !editStation?.name.trim()}
              onClick={() => {
                if (!editStation) return;
                void run(
                  () =>
                    stationFn({
                      data: {
                        id: editStation.id,
                        businessId,
                        name: editStation.name.trim(),
                        stationKind: editStation.stationKind,
                        targetPrepMin: Math.max(
                          1,
                          Math.min(180, Number(editStation.targetPrepMin) || 15),
                        ),
                        printerName: editStation.printerName.trim(),
                        active: editStation.active,
                      },
                    }).then(() => setEditStation(null)),
                  "Station updated",
                );
              }}
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- DELETE / CANCEL CONFIRMATION ---------- */}
      <ConfirmActionDialog
        open={confirmDelete !== null}
        onOpenChange={(o) => !o && setConfirmDelete(null)}
        destructive
        busy={busy}
        title={
          confirmDelete?.kind === "order"
            ? `Cancel ${confirmDelete.label}?`
            : `Delete ${confirmDelete?.label ?? ""}?`
        }
        description={
          confirmDelete?.kind === "floor"
            ? confirmDelete.count > 0
              ? `${confirmDelete.count} table(s) on this floor will be moved to Main floor (their QR links will keep working).`
              : "This floor / dining area will be removed."
            : confirmDelete?.kind === "table"
              ? "Its printed QR code will stop working. Completed order history is preserved; active orders must be closed first."
              : confirmDelete?.kind === "station"
                ? isFoodPos
                  ? "Menu items assigned to this station will revert to Default Kitchen."
                  : "Items assigned to this station will revert to Default Station."
                : confirmDelete?.kind === "order"
                  ? isFoodPos
                    ? "This cancels the order, voids pending KOT/BOT tickets, and frees the table if occupied."
                    : "This cancels the order and frees any assigned booking slot or table."
                  : "This entry will be permanently removed."
        }
        confirmLabel={confirmDelete?.kind === "order" ? "Cancel order" : "Delete"}
        onConfirm={() => {
          if (!confirmDelete) return;
          const target = confirmDelete;
          if (target.kind === "floor") {
            return run(
              () =>
                deleteFloorFn({ data: { businessId, floorId: target.id } }).then(() => {
                  if (floorFilter === target.id) setFloorFilter("all");
                  setConfirmDelete(null);
                }),
              `Floor "${target.label}" deleted`,
            );
          }
          if (target.kind === "table") {
            return run(
              () =>
                deleteTableFn({ data: { businessId, tableId: target.id } }).then(() => {
                  if (posTableId === target.id) setPosTableId("");
                  setConfirmDelete(null);
                }),
              `Table "${target.label}" deleted`,
            );
          }
          if (target.kind === "station") {
            return run(
              () =>
                deleteStationFn({ data: { businessId, stationId: target.id } }).then(() =>
                  setConfirmDelete(null),
                ),
              `Station "${target.label}" deleted`,
            );
          }
          if (target.kind === "reservation") {
            return run(
              () =>
                deleteResFn({ data: { businessId, id: target.id } }).then(() =>
                  setConfirmDelete(null),
                ),
              `Reservation deleted`,
            );
          }
          if (target.kind === "waitlist") {
            return run(
              () =>
                deleteWaitFn({ data: { businessId, id: target.id } }).then(() =>
                  setConfirmDelete(null),
                ),
              `Waitlist entry deleted`,
            );
          }
          return run(
            () =>
              updateOrderStatusFn({
                data: { businessId, orderId: target.id, status: "cancelled" },
              }).then(() => setConfirmDelete(null)),
            `${target.label} cancelled`,
          );
        }}
      />
      <ThermalPrinterSettingsDialog
        businessId={businessId}
        open={printerOpen}
        onOpenChange={setPrinterOpen}
        defaultBusinessName={d?.taxConfig?.legal_name || bizLocale.businessName}
        defaultTaxId={d?.taxConfig?.gstin}
        currency={bizLocale.currency}
        locale={bizLocale.locale}
      />
    </div>
  );
}

export function PosFloorScreen(props: ModuleScreenProps) {
  return (
    <RestaurantFloorPosPanel
      businessId={props.businessId}
      initialTab="floor"
      hubManaged={props.hubManaged ?? true}
    />
  );
}

export function PosBillingScreen(props: ModuleScreenProps) {
  return (
    <RestaurantFloorPosPanel
      businessId={props.businessId}
      initialTab="pos"
      hubManaged={props.hubManaged ?? true}
    />
  );
}

export function ReservationsScreen(props: ModuleScreenProps) {
  return (
    <RestaurantFloorPosPanel
      businessId={props.businessId}
      initialTab="reservations"
      hubManaged={props.hubManaged ?? true}
    />
  );
}
