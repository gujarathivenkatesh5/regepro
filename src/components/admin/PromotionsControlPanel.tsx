import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  createPromotionOffer,
  listPromotionsAdmin,
  reversePromotion,
  toggleBusinessVouchersEnabled,
  updatePromotionStatus,
} from "@/lib/promotion.functions";
import {
  ALL_MODULE_KEYS,
  formatDiscountLabel,
  MODULE_PROMOTION_REGISTRY,
  promotionsToCsv,
  type DiscountType,
  type PromotionKind,
  type StackingPolicy,
} from "@/lib/promotion-engine";
import { publicOrigin } from "@/lib/public-origin";
import { PromotionShareActions } from "@/components/shared/PromotionShareActions";
import { PromotionDetailsDialog } from "@/components/shared/PromotionDetailsDialog";
import type { Tables } from "@/integrations/supabase/types";
import { useServerFn } from "@tanstack/react-start";

const rupee = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const NO_VALUE_TYPES: readonly DiscountType[] = ["free_service", "bogo"];
function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function parseExpiryIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) throw new Error("Enter a valid expiry date and time.");
  return d.toISOString();
}

export function PromotionsControlPanel() {
  const qc = useQueryClient();
  const createOffer = useServerFn(createPromotionOffer);
  const [details, setDetails] = useState<Tables<"promotion_offers"> | null>(null);
  const [businessId, setBusinessId] = useState("platform");
  const [visibility, setVisibility] = useState<"public" | "private" | "invite_only">("public");
  const [customer, setCustomer] = useState("");
  const [expires, setExpires] = useState("");
  const [search, setSearch] = useState("");
  const [visibleOffers, setVisibleOffers] = useState(100);
  const [statusFilter, setStatusFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [kind, setKind] = useState<PromotionKind>("voucher");
  const [codeMode, setCodeMode] = useState<"single" | "random" | "sequential">("single");
  const [codePrefix, setCodePrefix] = useState("WELCOME");
  const [count, setCount] = useState("1");
  const [title, setTitle] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("15");
  const [minPurchase, setMinPurchase] = useState("0");
  const [maxUses, setMaxUses] = useState("");
  const [stackingPolicy, setStackingPolicy] = useState<StackingPolicy>("no_stack");
  const [modules, setModules] = useState<string[]>(ALL_MODULE_KEYS);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-promotions"],
    queryFn: () => listPromotionsAdmin(),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-promotions"] });

  const createMut = useMutation({
    mutationFn: () =>
      createOffer({
        data: {
          scope: businessId === "platform" ? "platform" : "business",
          businessId: businessId === "platform" ? null : businessId,
          kind,
          codePrefix,
          codeMode,
          count: codeMode === "single" ? 1 : Math.max(1, Math.min(1000, Number(count) || 1)),
          title: title.trim() || `${codePrefix} Offer`,
          campaignName: campaignName.trim(),
          discountType,
          discountValue: NO_VALUE_TYPES.includes(discountType) ? 0 : discountType === "percent" ? Number(discountValue) || 0 : Math.round((Number(discountValue) || 0) * 100),
          minPurchasePaise: Math.max(0, Math.round((Number(minPurchase) || 0) * 100)),
          maxUses: maxUses ? Math.max(1, Math.floor(Number(maxUses) || 1)) : null,
          applicableModules: modules,
          stackingPolicy,
          visibility,
          assignedCustomer: customer.trim(),
          expiresAt: parseExpiryIso(expires),
        },
      }),
    onSuccess: (res) => {
      toast.success(`Created ${res.created} ${kind}(s). First code: ${res.firstCode}`);
      setTitle("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const statusMut = useMutation({
    mutationFn: (p: { offerId: string; status?: "active" | "paused" | "revoked"; softDelete?: boolean }) =>
      updatePromotionStatus({ data: { ...p, businessId: null } }),
    onSuccess: (_r, p) => { toast.success(p.softDelete ? "Promotion deleted" : "Promotion updated"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const reverseMut = useMutation({
    mutationFn: (redemptionId: string) => reversePromotion({ data: { redemptionId, reason: "Admin reversal" } }),
    onSuccess: (r) => { if (r.ok) { toast.success("Redemption reversed"); refresh(); } else toast.error(r.error ?? "Failed"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleBizMut = useMutation({
    mutationFn: (p: { businessId: string; enabled: boolean }) => toggleBusinessVouchersEnabled({ data: p }),
    onSuccess: () => { toast.success("Business voucher permission updated"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const offers = (data?.offers ?? []).filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (kindFilter !== "all" && o.kind !== kindFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return o.code.toLowerCase().includes(q) || o.title.toLowerCase().includes(q) || o.campaign_name.toLowerCase().includes(q);
    }
    return true;
  });

  const exportCsv = () => {
    const csv = promotionsToCsv(offers as Record<string, unknown>[]);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "promotions-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const s = data?.stats;
  const toggleMod = (k: string) => setModules((m) => (m.includes(k) ? m.filter((x) => x !== k) : [...m, k]));

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading promotions…</p>;
  if (isError || !data) return <div role="alert" className="space-y-2"><p className="text-sm text-destructive">{error?.message ?? "Promotions could not be loaded."}</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div>;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-semibold">Vouchers, Discounts &amp; Marketing</h2>
      {details && <PromotionDetailsDialog offer={details} canEdit={data.canWrite} onClose={() => setDetails(null)} />}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Total Offers</div><div className="text-2xl font-bold">{s?.totalOffers ?? 0}</div><div className="text-xs text-muted-foreground">{s?.totalVouchers ?? 0} vouchers · {s?.totalCoupons ?? 0} coupons</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Active / Paused</div><div className="text-2xl font-bold">{s?.activeOffers ?? 0} / {s?.pausedOffers ?? 0}</div><div className="text-xs text-muted-foreground">{s?.totalClaims ?? 0} customer claims</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Redemptions</div><div className="text-2xl font-bold">{s?.totalRedemptions ?? 0}</div><div className="text-xs text-muted-foreground">{s?.reversedRedemptions ?? 0} reversed</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Discount Redeemed</div><div className="text-2xl font-bold">{rupee(s?.totalDiscountRedeemedPaise ?? 0)}</div><div className="text-xs text-muted-foreground">Recorded sale totals: {rupee(s?.totalRevenueAfterPaise ?? 0)}</div></CardContent></Card>
      </div>

      {data?.canWrite && (
        <Card>
          <CardHeader><CardTitle className="text-base">Generate Voucher or Coupon (Single or Bulk up to 1,000)</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0"><Label>Business</Label><Select value={businessId} onValueChange={setBusinessId}><SelectTrigger aria-label="Offer business"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="platform">Platform-wide</SelectItem>{data.businesses.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="min-w-0"><Label>Visibility</Label><Select value={visibility} onValueChange={(v) => setVisibility(v as typeof visibility)}><SelectTrigger aria-label="Offer visibility"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="public">Public</SelectItem><SelectItem value="private">Private</SelectItem><SelectItem value="invite_only">Customer-specific</SelectItem></SelectContent></Select></div>
              <div className="min-w-0"><Label>Assigned customer</Label><Input aria-label="Assigned customer" value={customer} maxLength={160} onChange={(e) => setCustomer(e.target.value)} /></div>
              <div className="min-w-0"><Label>Expiry</Label><Input aria-label="Offer expiry" type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
              <div className="min-w-0"><Label>Type</Label><Select value={kind} onValueChange={(v) => setKind(v as PromotionKind)}><SelectTrigger aria-label="Promotion type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="voucher">Voucher</SelectItem><SelectItem value="coupon">Coupon</SelectItem></SelectContent></Select></div>
              <div className="min-w-0"><Label>Code Mode</Label><Select value={codeMode} onValueChange={(v) => setCodeMode(v as "single" | "random" | "sequential")}><SelectTrigger aria-label="Code mode"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="single">Single custom code</SelectItem><SelectItem value="random">Bulk random codes</SelectItem><SelectItem value="sequential">Bulk sequential codes</SelectItem></SelectContent></Select></div>
              <div className="min-w-0"><Label>{codeMode === "single" ? "Code" : "Code Prefix"}</Label><Input aria-label="Code or prefix" value={codePrefix} onChange={(e) => setCodePrefix(e.target.value)} placeholder="SAVE20" /></div>
              {codeMode !== "single" && <div className="min-w-0"><Label>Quantity (1–1000)</Label><Input aria-label="Quantity" type="number" min={1} max={1000} value={count} onChange={(e) => setCount(e.target.value)} /></div>}
              <div className="min-w-0"><Label>Offer Title</Label><Input aria-label="Offer title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Festive 15% Off" /></div>
              <div className="min-w-0"><Label>Campaign Name</Label><Input aria-label="Campaign name" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="Seasonal Launch" /></div>
              <div className="min-w-0"><Label>Discount Type</Label><Select value={discountType} onValueChange={(v) => setDiscountType(v as DiscountType)}><SelectTrigger aria-label="Discount type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="percent">Percentage (%)</SelectItem><SelectItem value="fixed">Fixed (₹)</SelectItem><SelectItem value="free_service">Free service</SelectItem><SelectItem value="bogo">Buy 1 Get 1</SelectItem><SelectItem value="cashback">Cashback (₹)</SelectItem><SelectItem value="wallet_credit">Wallet credit (₹)</SelectItem><SelectItem value="upgrade">Upgrade credit (₹)</SelectItem><SelectItem value="bundle">Bundle discount (₹)</SelectItem></SelectContent></Select></div>
              <div className="min-w-0"><Label>{NO_VALUE_TYPES.includes(discountType) ? "Discount value" : discountType === "percent" ? "Percent (0–100)" : "Amount (₹)"}</Label><Input aria-label="Discount value" type="number" min={0} max={discountType === "percent" ? 100 : undefined} disabled={NO_VALUE_TYPES.includes(discountType)} value={NO_VALUE_TYPES.includes(discountType) ? "0" : discountValue} placeholder={NO_VALUE_TYPES.includes(discountType) ? "Applied automatically" : undefined} onChange={(e) => setDiscountValue(e.target.value)} /></div>
              <div className="min-w-0"><Label>Min Purchase (₹)</Label><Input aria-label="Minimum purchase" type="number" min={0} value={minPurchase} onChange={(e) => setMinPurchase(e.target.value)} /></div>
              <div className="min-w-0"><Label>Max Uses (blank = unlimited)</Label><Input aria-label="Maximum uses" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></div>
              <div className="min-w-0"><Label>Stacking Policy</Label><Select value={stackingPolicy} onValueChange={(v) => setStackingPolicy(v as StackingPolicy)}><SelectTrigger aria-label="Stacking policy"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="no_stack">No stacking</SelectItem><SelectItem value="stack_loyalty">Stack with loyalty</SelectItem><SelectItem value="stack_platform">Stack with platform offers</SelectItem></SelectContent></Select></div>
            </div>
            <div>
              <Label className="mb-2 block">Applicable Modules</Label>
              <div className="flex flex-wrap gap-2">
                {MODULE_PROMOTION_REGISTRY.map((m) => (
                  <Button key={m.key} type="button" size="sm" variant={modules.includes(m.key) ? "default" : "outline"} onClick={() => toggleMod(m.key)}>{m.name}</Button>
                ))}
              </div>
            </div>
            <Button onClick={() => createMut.mutate()} disabled={createMut.isPending}>{createMut.isPending ? "Generating…" : "Generate Promotion"}</Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base">All Vouchers & Coupons ({offers.length})</CardTitle>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Input aria-label="Search promotions" className="w-full sm:w-44" placeholder="Search code or campaign" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select value={kindFilter} onValueChange={setKindFilter}><SelectTrigger aria-label="Promotion filter" className="w-full sm:w-28"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="voucher">Vouchers</SelectItem><SelectItem value="coupon">Coupons</SelectItem></SelectContent></Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Promotion filter" className="w-full sm:w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="paused">Paused</SelectItem><SelectItem value="draft">Draft</SelectItem><SelectItem value="scheduled">Scheduled</SelectItem><SelectItem value="expired">Expired</SelectItem><SelectItem value="revoked">Revoked</SelectItem><SelectItem value="archived">Archived</SelectItem></SelectContent></Select>
            {data.canExport && <Button variant="outline" size="sm" onClick={exportCsv}>Export CSV</Button>}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? <p className="text-sm text-muted-foreground">Loading promotions…</p> : offers.length === 0 ? <p className="text-sm text-muted-foreground">No promotions match the current filters.</p> : (
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3">Code</th><th className="py-2 pr-3">Offer</th><th className="py-2 pr-3">Discount</th><th className="py-2 pr-3">Usage</th><th className="py-2 pr-3">Status</th><th className="py-2">Actions</th></tr></thead>
                <tbody>
                  {offers.slice(0, visibleOffers).map((o) => (
                    <tr key={o.id} className="border-b">
                      <td className="py-2 pr-3 font-mono font-medium">{o.code}<div className="text-xs text-muted-foreground">{o.kind} · {o.scope}</div></td>
                      <td className="py-2 pr-3">{o.title}{o.campaign_name ? <div className="text-xs text-muted-foreground">{o.campaign_name}</div> : null}</td>
                      <td className="py-2 pr-3">{formatDiscountLabel(o.discount_type as DiscountType, o.discount_value)}</td>
                      <td className="py-2 pr-3">{o.used_count}{o.max_uses ? ` / ${o.max_uses}` : ""} ({o.claimed_count} claimed)</td>
                      <td className="py-2 pr-3 capitalize">{o.status}</td>
                      <td className="py-2 flex flex-wrap gap-1">
                        <PromotionShareActions offer={o} />
                        <Button size="sm" variant="outline" onClick={() => setDetails(o)}>Details &amp; history</Button>
                        {data.canWrite && <Button size="sm" variant="outline" onClick={() => { setKind(o.kind as PromotionKind); setVisibility(o.visibility as typeof visibility); setCustomer(o.assigned_customer); setStackingPolicy(o.stacking_policy as StackingPolicy); setModules(o.applicable_modules.length ? [...o.applicable_modules] : ALL_MODULE_KEYS); setExpires(toLocalDateTimeInput(o.expires_at)); setCodePrefix(`${o.code.slice(0, 15)}-COPY`); setTitle(`${o.title} copy`.slice(0, 120)); setDiscountType(o.discount_type as DiscountType); setDiscountValue(String(o.discount_type === "percent" ? o.discount_value : o.discount_value / 100)); setMinPurchase(String(o.min_purchase_paise / 100)); setMaxUses(o.max_uses ? String(o.max_uses) : ""); setCampaignName(o.campaign_name); setBusinessId(o.business_id ?? "platform"); setCodeMode("single"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Duplicate</Button>}
                        {data?.canWrite && o.status === "active" && <Button size="sm" variant="outline" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "paused" })}>Pause</Button>}
                        {(data.canWrite || data.canApprove) && (o.status === "paused" || o.status === "scheduled" || o.status === "draft") && <Button size="sm" variant="outline" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "active" })}>Resume</Button>}
                        {data?.canWrite && o.status !== "revoked" && <Button size="sm" variant="destructive" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ offerId: o.id, status: "revoked" })}>Revoke</Button>}
                        {data?.canWrite && <Button size="sm" variant="destructive" disabled={statusMut.isPending} onClick={() => { if (window.confirm(`Delete promotion ${o.code}? It can no longer be redeemed or shared. Past redemptions are kept.`)) statusMut.mutate({ offerId: o.id, softDelete: true }); }}>Delete</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {offers.length > visibleOffers && <Button className="mt-3" variant="outline" onClick={() => setVisibleOffers((count) => count + 100)}>Show more ({offers.length - visibleOffers} remaining)</Button>}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader><CardTitle className="text-base">Per-Business Voucher Creation Control</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-72 overflow-y-auto">
            {(data?.businesses ?? []).map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-2 border-b py-2 text-sm">
                <span className="min-w-0 flex-1 break-words">{b.name} <span className="text-xs text-muted-foreground">({b.id})</span></span>
                <Switch className="shrink-0" aria-label={`Allow voucher creation for ${b.name}`} checked={b.vouchers_enabled} disabled={!data.canWrite || toggleBizMut.isPending} onCheckedChange={(enabled) => toggleBizMut.mutate({ businessId: b.id, enabled })} />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Recent Redemptions ({data?.redemptions?.length ?? 0})</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-72 overflow-y-auto">
            {(data?.redemptions ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No redemptions recorded yet.</p> : (data?.redemptions ?? []).slice(0, 30).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 border-b py-2 text-sm">
                <div className="min-w-0 flex-1"><div className="break-words font-medium">{r.module_key} · {rupee(r.discount_paise)} off</div><div className="truncate text-xs text-muted-foreground">{r.customer_key || "Walk-in"} · {r.status}</div></div>
                {data?.canWrite && r.status === "applied" && <Button className="shrink-0" size="sm" variant="outline" disabled={reverseMut.isPending} onClick={() => reverseMut.mutate(r.id)}>Reverse</Button>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}