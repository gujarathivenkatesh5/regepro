import { useServerFn } from "@tanstack/react-start";
import { correctPoints } from "@/lib/loyalty-corrections.functions";
import { correctionReasonProblem, correctionMessage } from "@/lib/loyalty-corrections";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Award, ExternalLink, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { BusinessPromotionsPanel } from "./BusinessPromotionsPanel";
import { StampCards } from "@/components/loyalty/StampCards";
import { StampPassSuite } from "@/components/loyalty/StampPassSuite";
import { FootfallGrowthEngine } from "@/components/loyalty/FootfallGrowthEngine";
import { LoyaltyCardsHub } from "@/components/loyalty/CardWizard";
import { VisitPacks } from "@/components/loyalty/VisitPacks";
import { LoyaltyAccounts } from "@/components/loyalty/LoyaltyAccounts";
import { CustomerVouchers } from "@/components/loyalty/CustomerVouchers";
import { MediaUploader } from "@/components/media/MediaUploader";
import { has, useCurrency, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { loyaltyAccess } from "@/lib/loyalty-access";
import { limitAwareMessage } from "@/lib/loyalty-stamps";
import { formatMoney } from "@/lib/crm-rules";
import { tierFor } from "@/lib/ops-rules";
import { Textarea } from "@/components/ui/textarea";
import { IMAGE_URL_ERROR, isImageUrl } from "@/lib/digital-shop";

type Loyalty = {
  enabled: boolean;
  points_per_100: number;
  point_value: number;
  referral_points: number;
  tiers: { name: string; min: number }[];
};
const LDEFAULT: Loyalty = {
  enabled: false,
  points_per_100: 1,
  point_value: 1,
  referral_points: 100,
  tiers: [
    { name: "Silver", min: 0 },
    { name: "Gold", min: 500 },
    { name: "Platinum", min: 2000 },
  ],
};

export function LoyaltyScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const access = loyaltyAccess(perms);
  const write = access.manage;
  const currency = useCurrency(businessId);
  const { data } = useQuery({
    queryKey: ["loyalty", businessId],
    queryFn: async () => {
      const [s, pts, cust, led] = await Promise.all([
        db.from("loyalty_settings").select("*").eq("business_id", businessId).maybeSingle(),
        db.from("customer_points").select("*").eq("business_id", businessId),
        db
          .from("customers")
          .select("id, name, phone")
          .eq("business_id", businessId)
          .order("name")
          .limit(3000),
        db
          .from("loyalty_ledger")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(200),
      ]);
      for (const result of [s, pts, cust, led]) if (result.error) throw result.error;
      return {
        s: (s.data as Loyalty | null) ?? LDEFAULT,
        pts: (pts.data ?? []) as Row[],
        cust: (cust.data ?? []) as { id: string; name: string; phone: string }[],
        led: (led.data ?? []) as Row[],
      };
    },
  });
  const [edit, setEdit] = useState<Loyalty | null>(null);
  const [adjust, setAdjust] = useState(false);
  if (!data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const s = edit ?? data.s;
  const cn = new Map(data.cust.map((c) => [c.id, c.name]));
  async function save() {
    const { error } = await db.from("loyalty_settings").upsert({
      business_id: businessId,
      ...s,
      tiers: s.tiers.filter((t) => t.name.trim()).sort((a, b) => a.min - b.min),
    });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Saved");
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["loyalty", businessId] });
    }
  }
  const outstanding = data.pts.reduce((a, p) => a + Number(p["balance"]), 0);
  return (
    <div className="grid gap-4">
      <FootfallGrowthEngine businessId={businessId} canWrite={write} />
      <StampPassSuite businessId={businessId} canWrite={write} />
      <LoyaltyCardsHub businessId={businessId} canWrite={write} />
      <LoyaltyAccounts businessId={businessId} access={access} currency={currency} />
      <div id="stamp-cards" className="scroll-mt-20">
        <StampCards businessId={businessId} canWrite={write} access={access} />
      </div>
      <div id="visit-packs" className="scroll-mt-20">
        <VisitPacks businessId={businessId} canWrite={write} access={access} currency={currency} />
      </div>
      <div id="personal-vouchers" className="scroll-mt-20">
        <CustomerVouchers
          businessId={businessId}
          canWrite={write}
          canRedeemAtCounter={access.redeem}
          canCorrect={access.correct}
          currency={currency}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Members with points"
          value={data.pts.filter((p) => Number(p["balance"]) > 0).length}
        />
        <Stat
          label="Points outstanding"
          value={outstanding}
          hint={formatMoney(outstanding * s.point_value, currency)}
        />
        <Stat label="Earn rate" value={`${s.points_per_100} / ${formatMoney(100, currency)}`} />
        <Stat label="Status" value={s.enabled ? "On" : "Off"} />
      </div>
      <div id="points-programme" className="scroll-mt-20">
        <SectionCard
          title="Loyalty programme"
          description="Customers earn points automatically when an invoice linked to them is fully paid. Points never go below zero."
        >
          <div className="grid gap-3">
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Programme is on
              <Switch
                disabled={!write}
                checked={s.enabled}
                onCheckedChange={(c) => setEdit({ ...s, enabled: c })}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor="ly-earn">Points per {formatMoney(100, currency)} spent</Label>
                <Input
                  id="ly-earn"
                  disabled={!write}
                  inputMode="decimal"
                  value={s.points_per_100}
                  onChange={(e) => setEdit({ ...s, points_per_100: Number(e.target.value) || 0 })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ly-val">Value of 1 point</Label>
                <Input
                  id="ly-val"
                  disabled={!write}
                  inputMode="decimal"
                  value={s.point_value}
                  onChange={(e) => setEdit({ ...s, point_value: Number(e.target.value) || 0 })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ly-ref">Points per successful referral</Label>
                <Input
                  id="ly-ref"
                  disabled={!write}
                  inputMode="numeric"
                  value={s.referral_points}
                  onChange={(e) => setEdit({ ...s, referral_points: Number(e.target.value) || 0 })}
                />
              </div>
            </div>
            <p className="text-sm font-medium">Tiers (by lifetime points)</p>
            {s.tiers.map((t, i) => (
              <div key={i} className="grid grid-cols-[1fr_120px_40px] gap-2">
                <Input
                  aria-label="Tier name"
                  disabled={!write}
                  value={t.name}
                  onChange={(e) =>
                    setEdit({
                      ...s,
                      tiers: s.tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                    })
                  }
                />
                <Input
                  aria-label="From points"
                  disabled={!write}
                  inputMode="numeric"
                  value={t.min}
                  onChange={(e) =>
                    setEdit({
                      ...s,
                      tiers: s.tiers.map((x, j) =>
                        j === i ? { ...x, min: Number(e.target.value) || 0 } : x,
                      ),
                    })
                  }
                />
                {write && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove tier"
                    onClick={() => setEdit({ ...s, tiers: s.tiers.filter((_, j) => j !== i) })}
                  >
                    <X />
                  </Button>
                )}
              </div>
            ))}
            {write && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="glass"
                  onClick={() => setEdit({ ...s, tiers: [...s.tiers, { name: "", min: 0 }] })}
                >
                  <Plus /> Add tier
                </Button>
                <Button size="sm" variant="hero" onClick={save}>
                  Save programme
                </Button>
              </div>
            )}
          </div>
        </SectionCard>
      </div>
      <SectionCard
        title="Members"
        actions={
          write ? (
            <Button size="sm" variant="hero" onClick={() => setAdjust(true)}>
              <Award /> Add / redeem points
            </Button>
          ) : undefined
        }
      >
        {data.pts.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No points yet.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {[...data.pts]
              .sort((a, b) => Number(b["balance"]) - Number(a["balance"]))
              .slice(0, 100)
              .map((p) => (
                <li key={String(p["customer_id"])} className="flex justify-between py-2">
                  <span>
                    {cn.get(String(p["customer_id"])) ?? "Customer"}{" "}
                    <span className="text-xs text-muted-foreground">
                      · {tierFor(Number(p["lifetime"]), s.tiers)}
                    </span>
                  </span>
                  <span className="font-medium">{String(p["balance"])} pts</span>
                </li>
              ))}
          </ul>
        )}
      </SectionCard>
      <SectionCard
        title="Points history"
        description="Last 200 changes. History can't be edited — add a correcting entry instead."
      >
        <ul className="divide-y divide-border text-sm">
          {data.led.map((l) => (
            <li key={l.id} className="flex justify-between gap-2 py-2">
              <span>
                {new Date(String(l["created_at"])).toLocaleDateString()} ·{" "}
                {l["customer_id"]
                  ? (cn.get(String(l["customer_id"])) ?? "Customer")
                  : "Deleted customer"}{" "}
                · {String(l["reason"])}
                {l["reference"] ? ` · ${String(l["reference"])}` : ""}
              </span>
              <span className={Number(l["points"]) < 0 ? "text-destructive" : ""}>
                {Number(l["points"]) > 0 ? "+" : ""}
                {String(l["points"])}
              </span>
            </li>
          ))}
        </ul>
      </SectionCard>
      <RecordTable
        businessId={businessId}
        table="vouchers"
        title="Vouchers & coupons"
        canWrite={write}
        order={{ column: "created_at" }}
        currency={currency}
        fields={[
          { key: "code", label: "Code", required: true, list: true, max: 30 },
          { key: "description", label: "Description", list: true },
          {
            key: "discount_type",
            label: "Type",
            type: "select",
            options: opts([
              ["percent", "Percent off"],
              ["amount", "Amount off"],
            ]),
            required: true,
            default: "percent",
            list: true,
          },
          { key: "value", label: "Value", type: "number", required: true, list: true },
          { key: "min_order", label: "Minimum order", type: "money", default: 0 },
          { key: "valid_from", label: "Valid from", type: "date" },
          { key: "valid_until", label: "Valid until", type: "date", list: true },
          { key: "max_uses", label: "Max uses (blank = unlimited)", type: "number" },
          { key: "used_count", label: "Used", list: true, form: false },
          { key: "active", label: "Active", type: "bool", default: true, list: true },
        ]}
        transform={(v) => {
          const code = String(v["code"]).toUpperCase().replace(/\s+/g, "");
          if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return "Code: 3–30 letters/numbers";
          if (v["discount_type"] === "percent" && Number(v["value"]) > 100)
            return "Percent can't be over 100";
          return { ...v, code };
        }}
      />
      <RecordTable
        businessId={businessId}
        table="referrals"
        title="Referrals"
        description="Mark a referral as rewarded to give the referrer their points."
        canWrite={write}
        order={{ column: "created_at" }}
        fields={[
          {
            key: "referrer_customer_id",
            label: "Referred by",
            type: "ref",
            ref: { table: "customers", label: "name" },
            required: true,
            list: true,
          },
          { key: "referred_name", label: "New person", required: true, list: true },
          { key: "referred_phone", label: "Their phone", type: "phone", list: true },
          {
            key: "converted_customer_id",
            label: "Became customer",
            type: "ref",
            ref: { table: "customers", label: "name" },
          },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: opts([
              ["pending", "Pending"],
              ["converted", "Converted"],
              ["rewarded", "Rewarded"],
              ["cancelled", "Cancelled"],
            ]),
            required: true,
            default: "pending",
            list: true,
          },
          {
            key: "reward_points",
            label: "Reward points (0 = programme default)",
            type: "number",
            default: 0,
          },
        ]}
      />
      <BusinessPromotionsPanel businessId={businessId} />
      {adjust && (
        <AdjustDialog
          businessId={businessId}
          customers={data.cust}
          onClose={() => setAdjust(false)}
          onSaved={() => qc.invalidateQueries({ queryKey: ["loyalty", businessId] })}
        />
      )}
    </div>
  );
}

function AdjustDialog({
  businessId,
  customers,
  onClose,
  onSaved,
}: {
  businessId: string;
  customers: { id: string; name: string; phone: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({ customer: "", kind: "adjust", points: "", note: "" });
  const correct = useServerFn(correctPoints);
  const [requestId] = useState(() => crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: () =>
      correct({
        data: {
          businessId,
          customerId: f.customer,
          points: f.kind === "redeem" ? -Math.abs(Number(f.points)) : Number(f.points),
          reason: f.note,
          requestId,
        },
      }),
    onSuccess: () => {
      toast.success("Points updated; correction history kept");
      onSaved();
      onClose();
    },
    onError: (e) => toast.error(correctionMessage(e)),
  });
  const busy = mutation.isPending;
  function save() {
    if (!f.customer || !Number.isInteger(Number(f.points)) || !Number(f.points)) {
      toast.error("Pick a customer and whole points");
      return;
    }
    const problem = correctionReasonProblem(f.note);
    if (problem) {
      toast.error(problem);
      return;
    }
    mutation.mutate();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add or redeem points</DialogTitle>
          <DialogDescription>Redeeming more than the balance is refused.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <SimpleSelect
            id="la-c"
            label="Customer"
            value={f.customer || "__none__"}
            onChange={(v) => setF({ ...f, customer: v === "__none__" ? "" : v })}
            options={[
              { value: "__none__", label: "—" },
              ...customers.map((c) => ({
                value: c.id,
                label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}`,
              })),
            ]}
          />
          <SimpleSelect
            id="la-k"
            label="Type"
            value={f.kind}
            onChange={(v) => setF({ ...f, kind: v })}
            options={opts([
              ["adjust", "Add / correct (+ or −)"],
              ["redeem", "Redeem"],
              ["signup", "Sign-up bonus"],
            ])}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="la-p">Points</Label>
            <Input
              id="la-p"
              inputMode="numeric"
              value={f.points}
              onChange={(e) => setF({ ...f, points: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="la-n">Correction reason (required)</Label>
            <Input
              id="la-n"
              maxLength={300}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="hero" disabled={busy} onClick={save}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Shop = {
  enabled: boolean;
  accept_cod: boolean;
  allow_pickup: boolean;
  min_order: number;
  delivery_note: string;
  shop_name: string;
  description: string;
  cover_url: string;
  whatsapp_enquiry: boolean;
  allow_orders: boolean;
  seo_title: string;
  seo_description: string;
};
const SHOP_DEFAULTS: Shop = {
  enabled: false,
  accept_cod: true,
  allow_pickup: true,
  min_order: 0,
  delivery_note: "",
  shop_name: "",
  description: "",
  cover_url: "",
  whatsapp_enquiry: true,
  allow_orders: true,
  seo_title: "",
  seo_description: "",
};
const ORDER_STATUS = opts([
  ["new", "New"],
  ["confirmed", "Confirmed"],
  ["packed", "Packed"],
  ["shipped", "Out for delivery"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
]);

export function ShopScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const currency = useCurrency(businessId);
  const write = has(perms, "shop.manage");
  const { data } = useQuery({
    queryKey: ["shop-settings", businessId],
    queryFn: async () =>
      ((await db.from("shop_settings").select("*").eq("business_id", businessId).maybeSingle())
        .data as Shop | null) ?? SHOP_DEFAULTS,
  });
  const [edit, setEdit] = useState<Shop | null>(null);
  const s = edit ?? data;
  async function save() {
    if (!s) return;
    if (s.cover_url.trim() && !isImageUrl(s.cover_url)) {
      toast.error(IMAGE_URL_ERROR);
      return;
    }
    const { error } = await db.from("shop_settings").upsert({ business_id: businessId, ...s });
    if (error) toast.error(errorMessage(error));
    else {
      toast.success("Saved");
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["shop-settings", businessId] });
    }
  }
  return (
    <div className="grid gap-4">
      {s && (
        <SectionCard
          title="Digital Shop"
          description="Products, services and digital products marked “Show in online shop” appear here. Orders take stock when confirmed and put it back if cancelled. Payment is cash on delivery or at pickup. Upload images directly or paste public https:// links."
          actions={
            <Button asChild size="sm" variant="glass">
              <a href={`/shop/${businessId}`} target="_blank" rel="noreferrer">
                <ExternalLink /> Open shop
              </a>
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Shop is open
              <Switch
                disabled={!perms.all}
                checked={s.enabled}
                onCheckedChange={(c) => setEdit({ ...s, enabled: c })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Delivery (cash)
              <Switch
                disabled={!perms.all}
                checked={s.accept_cod}
                onCheckedChange={(c) => setEdit({ ...s, accept_cod: c })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Pickup
              <Switch
                disabled={!perms.all}
                checked={s.allow_pickup}
                onCheckedChange={(c) => setEdit({ ...s, allow_pickup: c })}
              />
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-min">Minimum order</Label>
              <Input
                id="sh-min"
                disabled={!perms.all}
                inputMode="decimal"
                value={s.min_order}
                onChange={(e) => setEdit({ ...s, min_order: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sh-note">Delivery note</Label>
              <Input
                id="sh-note"
                disabled={!perms.all}
                maxLength={500}
                value={s.delivery_note}
                onChange={(e) => setEdit({ ...s, delivery_note: e.target.value })}
              />
            </div>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              Take orders (cart)
              <Switch
                disabled={!perms.all}
                checked={s.allow_orders}
                onCheckedChange={(c) => setEdit({ ...s, allow_orders: c })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm">
              WhatsApp enquiries
              <Switch
                disabled={!perms.all}
                checked={s.whatsapp_enquiry}
                onCheckedChange={(c) => setEdit({ ...s, whatsapp_enquiry: c })}
              />
            </label>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-name">Shop name (optional)</Label>
              <Input
                id="sh-name"
                disabled={!perms.all}
                maxLength={120}
                placeholder="Uses your business name"
                value={s.shop_name}
                onChange={(e) => setEdit({ ...s, shop_name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-3">
              <Label htmlFor="sh-desc">Shop description</Label>
              <Textarea
                id="sh-desc"
                disabled={!perms.all}
                maxLength={2000}
                rows={2}
                value={s.description}
                onChange={(e) => setEdit({ ...s, description: e.target.value })}
              />
            </div>
            <div className="grid gap-2 sm:col-span-3">
              <Label htmlFor="sh-cover">Online store cover banner</Label>
              <MediaUploader
                businessId={businessId}
                category="branding"
                label="Upload store cover banner"
                value={s.cover_url || ""}
                disabled={!perms.all}
                onUploaded={(a) => setEdit({ ...s, cover_url: a.url })}
                onClear={() => setEdit({ ...s, cover_url: "" })}
              />
              <Input
                id="sh-cover"
                disabled={!perms.all}
                maxLength={1000}
                placeholder="Or paste https://example.com/images/cover.jpg"
                value={s.cover_url}
                onChange={(e) => setEdit({ ...s, cover_url: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sh-seo-t">Search title</Label>
              <Input
                id="sh-seo-t"
                disabled={!perms.all}
                maxLength={120}
                value={s.seo_title}
                onChange={(e) => setEdit({ ...s, seo_title: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="sh-seo-d">Search description</Label>
              <Input
                id="sh-seo-d"
                disabled={!perms.all}
                maxLength={300}
                value={s.seo_description}
                onChange={(e) => setEdit({ ...s, seo_description: e.target.value })}
              />
            </div>
            {!s.allow_orders && (
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Ordering is off: customers see your catalogue and can only send enquiries.
              </p>
            )}
          </div>
          {perms.all && (
            <Button size="sm" variant="hero" className="mt-3" onClick={save}>
              Save shop settings
            </Button>
          )}
        </SectionCard>
      )}
      <RecordTable
        businessId={businessId}
        table="shop_orders"
        title="Orders"
        currency={currency}
        canWrite={write}
        canDelete={false}
        order={{ column: "created_at" }}
        search={["number", "customer_name", "phone"]}
        filters={[{ key: "status", label: "Status", options: ORDER_STATUS }]}
        stats={(rows) => [
          { label: "New", value: rows.filter((r) => r["status"] === "new").length },
          {
            label: "To deliver",
            value: rows.filter((r) =>
              ["confirmed", "packed", "shipped"].includes(String(r["status"])),
            ).length,
          },
          {
            label: "Sales (delivered)",
            value: formatMoney(
              rows
                .filter((r) => r["status"] === "delivered")
                .reduce((a, r) => a + Number(r["total"]), 0),
              currency,
            ),
          },
        ]}
        fields={[
          { key: "number", label: "No.", list: true, form: false },
          { key: "created_at", label: "Placed", type: "datetime", list: true, form: false },
          { key: "customer_name", label: "Customer", required: true, list: true },
          { key: "phone", label: "Phone", type: "phone", list: true },
          {
            key: "items",
            label: "Items",
            list: true,
            form: false,
            render: (r) =>
              ((r["items"] as { name: string; qty: number }[]) ?? [])
                .map((i) => `${i.qty}× ${i.name}`)
                .join(", "),
          },
          { key: "total", label: "Total", type: "money", list: true, form: false },
          { key: "fulfilment", label: "Delivery", list: true, form: false },
          { key: "address", label: "Address", type: "textarea" },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: ORDER_STATUS,
            required: true,
            list: true,
          },
          {
            key: "payment_status",
            label: "Payment",
            type: "select",
            options: opts([
              ["unpaid", "Unpaid"],
              ["paid", "Paid"],
              ["refunded", "Refunded"],
            ]),
            required: true,
            list: true,
          },
          {
            key: "customer_id",
            label: "Linked customer",
            type: "ref",
            ref: { table: "customers", label: "name" },
          },
          { key: "notes", label: "Notes", type: "textarea" },
        ]}
      />
    </div>
  );
}
