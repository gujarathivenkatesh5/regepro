import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { isBusinessId, normalizeBusinessIdInput } from "@/lib/business-id";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Download, Gift, Loader2, Plus, Radio, RefreshCw, Share2, Trash2, Upload, Wallet } from "lucide-react";
import { emitLiveSync } from "@/lib/live-sync";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CommissionRules } from "@/components/affiliate/CommissionRules";
import { AdminAffiliateLeads, AttributionSettings, CouponReport } from "@/components/affiliate/AffiliateAdmin";
import { ReferralDisputes } from "@/components/affiliate/ReferralDisputes";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { LogRetentionControl } from "./LogRetentionControl";
import { errorMessage } from "@/lib/db";
import { chunkIds } from "@/lib/chunk";
import { formatInr } from "@/lib/billing-rules";
import { BENEFIT_LABELS, type Benefit } from "@/lib/growth-revenue";
import { AFFILIATE_STATUS_LABEL, affiliateTotals } from "@/lib/affiliate-rules";
import { addAffiliate, adjustWallet, assignCouponAffiliate, clearFraudEvents, decideAffiliate, decidePayoutRequest, deleteAffiliate, deleteAffiliateCommissions, deleteCampaign, deleteCoupons, deleteFraudEvent, deletePayoutRecord, deletePayoutRequest, deleteReferral, saveAffiliateMinPayout, decideCommissions, decideReferral, generateCouponBatch, growthAdminData, importCoupons, recordPayout, resolveFraud, saveCampaign, saveCoupon, saveGrowthSettings, setCouponStatus, walletLedger } from "@/lib/growth-admin.functions";
import { ShareOfferDialog } from "@/components/admin/ShareOfferDialog";
import type { OfferShareDetails } from "@/lib/offer-share";

const inr = (p: number | null | undefined) => formatInr(Number(p ?? 0));
const sel = "h-9 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 text-sm";
const iso = (d: string) => (d ? new Date(`${d}T00:00:00+05:30`).toISOString() : null);
const isoEnd = (d: string) => (d ? new Date(`${d}T23:59:59+05:30`).toISOString() : null);
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = `\uFEFF${rows.map((r) => r.map((c) => { let v = String(c); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replace(/"/g, '""')}"`; }).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Growth & Revenue: campaigns, coupons, referrals, wallet credits, affiliates, payouts and fraud review. Real payments only. */
const STANDALONE_SECTIONS = new Set(["attribution", "disputes", "commission-rules", "affiliate-leads", "coupon-report"]);
export function GrowthRevenuePanel({ section }: { section?: "overview" | "campaigns" | "coupons" | "vouchers" | "wallet" | "referrals" | "affiliates" | "fraud" | "disputes" | "attribution" | "commission-rules" | "affiliate-leads" | "coupon-report" } = {}) {
  const qc = useQueryClient();
  const load = useServerFn(growthAdminData);
  const [tab, setTab] = useState<string>(section ?? "overview");
  const [range, setRange] = useState({ from: "", to: "" });
  const [live, setLive] = useState(true);
  const isStandalone = section ? STANDALONE_SECTIONS.has(section) : false;
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["growth-admin", range],
    queryFn: () => load({ data: { from: iso(range.from), to: isoEnd(range.to) } }),
    enabled: !isStandalone,
    refetchInterval: !isStandalone && live ? 12_000 : false,
  });
  const refresh = () => {
    emitLiveSync({ domains: ["logs", "admin"] });
    void qc.invalidateQueries({ queryKey: ["commercial-hub"] });
    void qc.invalidateQueries({ queryKey: ["plan-prices"] });
    void qc.invalidateQueries({ queryKey: ["my-growth"] });
    void qc.invalidateQueries({ queryKey: ["admin-referral-analytics"] });
    void qc.invalidateQueries({ queryKey: ["log-retention-single", "fraud_events"] });
    void qc.invalidateQueries({ queryKey: ["log-retention-single", "offer_share_events"] });
    return qc.invalidateQueries({ queryKey: ["growth-admin"] });
  };
  if (section === "attribution") return <AttributionSettings />;
  if (section === "disputes") return <ReferralDisputes />;
  if (section === "commission-rules") return <CommissionRules />;
  if (section === "affiliate-leads") return <AdminAffiliateLeads />;
  if (section === "coupon-report") return <CouponReport />;
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading Growth & Revenue" />;
  if (error || !data) return (
    <div role="alert" className="alert-clear-error space-y-2 rounded-xl border p-4 text-sm">
      <p>{errorMessage(error)}</p>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  const o = data.overview;
  return (
    <Tabs value={section ?? tab} onValueChange={(v) => { if (!section) setTab(v); }} className="grid min-w-0 grid-cols-1 gap-4">
      <div className={section ? "hidden" : "flex flex-wrap items-center justify-between gap-2"}>
        <div className="min-w-0 flex-1 overflow-x-auto pb-1">
          <TabsList className="min-w-full sm:min-w-0">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
            <TabsTrigger value="coupons">Coupons</TabsTrigger>
            <TabsTrigger value="vouchers">Vouchers</TabsTrigger>
            <TabsTrigger value="referrals">Referrals &amp; loyalty</TabsTrigger>
            <TabsTrigger value="wallet">Wallet credits</TabsTrigger>
            <TabsTrigger value="affiliates">Affiliates &amp; payouts</TabsTrigger>
            <TabsTrigger value="disputes">Referral disputes</TabsTrigger>
            <TabsTrigger value="attribution">Attribution</TabsTrigger>
            <TabsTrigger value="commission-rules">Commission rules</TabsTrigger>
            <TabsTrigger value="affiliate-leads">Affiliate leads</TabsTrigger>
            <TabsTrigger value="coupon-report">Coupon report</TabsTrigger>
            <TabsTrigger value="fraud">Fraud review{o.fraud_open ? ` (${o.fraud_open})` : ""}</TabsTrigger>
          </TabsList>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 12s" : "Paused"}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      <TabsContent value="overview" className="grid min-w-0 grid-cols-1 gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-2 text-sm sm:max-w-md sm:grid-cols-2"><div className="grid min-w-0 gap-1"><Label htmlFor="gr-from">From</Label><Input id="gr-from" type="date" className="w-full min-w-0" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div><div className="grid min-w-0 gap-1"><Label htmlFor="gr-to">To</Label><Input id="gr-to" type="date" className="w-full min-w-0" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div></div>
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
          <Stat label="Money collected" value={inr(o.collected_paise)} hint="Real paid payments only" /><Stat label="List price of those sales" value={inr(o.gross_sales_paise)} />
          <Stat label="Discounts given" value={inr(o.discount_paise)} hint="Coupons + referral welcome" /><Stat label="Refunded" value={inr(o.refunded_paise)} />
          <Stat label="Wallet credits issued" value={inr(o.credits_issued_paise)} hint="Not revenue" /><Stat label="Wallet credits used" value={inr(o.credits_used_paise)} />
          <Stat label="Coupon uses" value={o.redemptions} hint={`${o.coupons_active} active · ${o.coupons_expired} expired`} /><Stat label="Revenue with a coupon" value={inr(o.promo_revenue_paise)} />
          <Stat label="Referrals" value={`${o.referrals_successful} / ${o.referrals_registered}`} hint="successful / signed up" /><Stat label="Referral rewards" value={inr(o.referral_rewards_paise)} />
          <Stat label="Revenue from referred businesses" value={inr(o.referral_revenue_paise)} /><Stat label="Affiliate commissions due" value={inr(o.commissions_approved_paise)} hint={`${inr(o.commissions_pending_paise)} waiting for review`} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Top campaigns">{o.top_campaigns.length ? <ul className="grid min-w-0 gap-1 text-sm tabular-nums">{o.top_campaigns.map((c) => <li key={c.code} className="flex min-w-0 items-baseline justify-between gap-2 border-t border-border py-1"><span className="min-w-0 flex-1 truncate" title={c.name}>{c.name}</span><span className="shrink-0 text-muted-foreground">{c.redemptions} uses · {inr(c.revenue_paise)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No campaign uses yet.</p>}</SectionCard>
          <SectionCard title="Referral leaderboard">{o.referral_leaders.length ? <ul className="grid min-w-0 gap-1 text-sm tabular-nums">{o.referral_leaders.map((c) => <li key={c.code} className="flex min-w-0 items-baseline justify-between gap-2 border-t border-border py-1"><span className="min-w-0 flex-1 truncate" title={c.name ?? c.code}>{c.name ?? c.code}</span><span className="shrink-0 text-muted-foreground">{c.successful} of {c.total}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No referrals yet.</p>}</SectionCard>
        </div>
      </TabsContent>

      <TabsContent value="campaigns"><Campaigns rows={data.campaigns} onDone={refresh} /></TabsContent>
      <TabsContent value="coupons"><Coupons mode="coupon" isMasterAdmin={Boolean(data.isMasterAdmin)} rows={data.coupons} campaigns={data.campaigns} onDone={refresh} /></TabsContent>
      <TabsContent value="vouchers"><Coupons mode="voucher" isMasterAdmin={Boolean(data.isMasterAdmin)} rows={data.coupons} campaigns={data.campaigns} onDone={refresh} /></TabsContent>
      <TabsContent value="referrals"><Referrals isMasterAdmin={Boolean(data.isMasterAdmin)} settings={data.settings} rows={data.referrals} onDone={refresh} /></TabsContent>
      <TabsContent value="wallet"><WalletAdmin onDone={refresh} /></TabsContent>
      <TabsContent value="affiliates"><Affiliates isMasterAdmin={Boolean(data.isMasterAdmin)} affiliates={data.affiliates as Aff[]} commissions={data.commissions} payouts={data.payouts} requests={data.payoutRequests as PayReq[]} clicks={data.affiliateClicks} codes={data.affiliateCodes} referrals={data.referrals} coupons={data.coupons as CouponLite[]} minPayout={Number((data.settings as { affiliate_min_payout_paise?: number } | null)?.affiliate_min_payout_paise ?? 50000)} onDone={refresh} /></TabsContent>
      <TabsContent value="attribution"><AttributionSettings /></TabsContent>
      <TabsContent value="disputes"><ReferralDisputes /></TabsContent>
      <TabsContent value="commission-rules"><CommissionRules /></TabsContent>
      <TabsContent value="affiliate-leads"><AdminAffiliateLeads /></TabsContent>
      <TabsContent value="coupon-report"><CouponReport /></TabsContent>
      <TabsContent value="fraud"><Fraud isMasterAdmin={Boolean(data.isMasterAdmin)} rows={data.fraud} onDone={refresh} /></TabsContent>
    </Tabs>
  );
}

type Campaign = { id: string; code: string; name: string; description: string; purpose: string; audience: string; org_types: string[]; starts_at: string | null; ends_at: string | null; status: string; usage_limit: number | null };
function Campaigns({ rows, onDone }: { rows: Campaign[]; onDone: () => void }) {
  const save = useServerFn(saveCampaign);
  const del = useServerFn(deleteCampaign);
  const blank = { name: "", description: "", purpose: "acquisition", audience: "all", start: "", end: "", status: "active", limit: "" };
  const [f, setF] = useState(blank); const [edit, setEdit] = useState<string | null>(null);
  async function submit() {
    try {
      await save({ data: { ...(edit ? { id: edit } : {}), name: f.name, description: f.description, purpose: f.purpose as "acquisition", audience: f.audience as "all", org_types: ["business", "agency", "enterprise"], starts_at: iso(f.start), ends_at: isoEnd(f.end), status: f.status as "active", usage_limit: f.limit ? Number(f.limit) : null } });
      toast.success("Campaign saved"); setF(blank); setEdit(null); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  async function setStatus(c: Campaign, status: "active" | "paused" | "ended") {
    try {
      await save({ data: { id: c.id, name: c.name, description: c.description, purpose: c.purpose as "acquisition", audience: c.audience as "all", org_types: (c.org_types?.length ? c.org_types : ["business"]) as ("business" | "agency" | "enterprise")[], starts_at: c.starts_at, ends_at: c.ends_at, status, usage_limit: c.usage_limit } });
      toast.success(`Campaign marked ${status}`); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <SectionCard title="Campaigns" description="Group coupons under a launch, festival, seasonal, partner or win-back campaign to see what each one brings in.">
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
        <Input aria-label="Campaign name" className="min-w-0" placeholder="Name, e.g. Seasonal Promo 2026" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <select aria-label="Purpose" className={`w-full min-w-0 ${sel}`} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{["launch", "festival", "seasonal", "acquisition", "retention", "agency", "enterprise", "partner", "event", "winback", "other"].map((p) => <option key={p}>{p}</option>)}</select>
        <select aria-label="Audience" className={`w-full min-w-0 ${sel}`} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="all">Everyone</option><option value="new">New customers</option><option value="existing">Existing customers</option></select>
        <select aria-label="Status" className={`w-full min-w-0 ${sel}`} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{["draft", "active", "paused", "ended"].map((s) => <option key={s}>{s}</option>)}</select>
        <Input aria-label="Starts" type="date" className="w-full min-w-0" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /><Input aria-label="Ends" type="date" className="w-full min-w-0" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
        <Input aria-label="Usage limit" placeholder="Usage limit (optional)" inputMode="numeric" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value.replace(/\D/g, "") })} />
        <div className="flex gap-2">
          <Button variant="hero" disabled={f.name.trim().length < 2} onClick={() => void submit()}><Plus /> {edit ? "Update" : "Add"} campaign</Button>
          {edit && <Button variant="ghost" onClick={() => { setEdit(null); setF(blank); }}>Cancel</Button>}
        </div>
      </div>
      <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm tabular-nums"><tbody>{rows.map((c) => (
        <tr key={c.id} className="border-t border-border"><td className="py-1.5 font-medium">{c.name}</td><td className="font-mono text-xs">{c.code}</td><td className="capitalize">{c.purpose}</td><td><StatusBadge value={c.status === "active" ? "active" : "inactive"} label={c.status} /></td>
          <td className="text-xs text-muted-foreground">{c.starts_at ? new Date(c.starts_at).toLocaleDateString("en-IN") : "—"} → {c.ends_at ? new Date(c.ends_at).toLocaleDateString("en-IN") : "—"}</td>
          <td className="text-right space-x-1 whitespace-nowrap">
            <Button size="sm" variant="ghost" onClick={() => { setEdit(c.id); setF({ name: c.name, description: c.description, purpose: c.purpose, audience: c.audience, start: c.starts_at?.slice(0, 10) ?? "", end: c.ends_at?.slice(0, 10) ?? "", status: c.status, limit: c.usage_limit ? String(c.usage_limit) : "" }); }}>Edit</Button>
            {c.status === "active" ? <Button size="sm" variant="ghost" onClick={() => void setStatus(c, "paused")}>Pause</Button> : <Button size="sm" variant="ghost" onClick={() => void setStatus(c, "active")}>Activate</Button>}
            {c.status !== "ended" && <Button size="sm" variant="ghost" onClick={() => void setStatus(c, "ended")}>End</Button>}
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm(`Delete campaign "${c.name}"? Linked coupons will remain and simply be unlinked.`)) void del({ data: { id: c.id } }).then(() => { toast.success("Campaign deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Delete</Button>
          </td></tr>))}</tbody></table></div>
    </SectionCard>
  );
}

type CouponRow = { id: string; code: string; kind: string; benefit: string; value: number; status: string; used_count: number; total_limit: number | null; expires_at: string | null; campaign_id: string | null; batch_id: string | null; plan_ids: string[]; intervals: number[]; customer_scope: string; description?: string; max_discount_paise?: number | null; min_purchase_paise?: number; org_types?: string[]; business_ids?: string[]; countries?: string[]; starts_at?: string | null; per_business_limit?: number; recurring?: boolean; stackable?: boolean; rules?: unknown };
const VOUCHER_KINDS = ["voucher", "gift"];
function Coupons({ mode, isMasterAdmin, rows: allRows, campaigns, onDone }: { mode: "coupon" | "voucher"; isMasterAdmin: boolean; rows: CouponRow[]; campaigns: Campaign[]; onDone: () => void }) {
  const rows = allRows.filter((r) => VOUCHER_KINDS.includes(r.kind) === (mode === "voucher"));
  const kinds = mode === "voucher" ? VOUCHER_KINDS : ["coupon", "corporate", "partner", "event"];
  const save = useServerFn(saveCoupon); const status = useServerFn(setCouponStatus); const del = useServerFn(deleteCoupons); const batch = useServerFn(generateCouponBatch); const imp = useServerFn(importCoupons);
  const blank = { code: "", kind: mode as string, benefit: "percent" as Benefit, value: "10", cap: "", min: "", plans: "", interval: "", scope: "any", orgTypes: "business", businesses: "", countries: "", start: "", end: "", total: "", per: "1", recurring: false, stackable: false, campaign: "", rules: "", description: "" };
  const [f, setF] = useState(blank); const [editId, setEditId] = useState<string | null>(null); const [editStatus, setEditStatus] = useState<"active" | "suspended" | "revoked">("active"); const [saving, setSaving] = useState(false); const [picked, setPicked] = useState<string[]>([]); const [csv, setCsv] = useState(""); const [filter, setFilter] = useState("");
  const [gen, setGen] = useState({ template: "", count: "100", prefix: "" });
  const [shareOffer, setShareOffer] = useState<OfferShareDetails | null>(null);
  const loadEdit = (r: CouponRow) => {
    setEditId(r.id);
    setEditStatus((r.status === "suspended" || r.status === "revoked" ? r.status : "active"));
    setF({
      code: r.code, kind: r.kind, benefit: r.benefit as Benefit, value: String(r.value),
      cap: r.max_discount_paise ? String(r.max_discount_paise / 100) : "", min: r.min_purchase_paise ? String(r.min_purchase_paise / 100) : "",
      plans: (r.plan_ids ?? []).join(", "), interval: r.intervals?.[0] ? String(r.intervals[0]) : "", scope: r.customer_scope || "any",
      orgTypes: (r.org_types ?? ["business"]).join(", "), businesses: (r.business_ids ?? []).join(", "), countries: (r.countries ?? []).join(", "),
      start: r.starts_at?.slice(0, 10) ?? "", end: r.expires_at?.slice(0, 10) ?? "", total: r.total_limit ? String(r.total_limit) : "",
      per: String(r.per_business_limit ?? 1), recurring: Boolean(r.recurring), stackable: Boolean(r.stackable), campaign: r.campaign_id ?? "",
      rules: r.rules ? JSON.stringify(r.rules) : "", description: r.description ?? "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  async function submit() {
    setSaving(true);
    try {
      await save({ data: {
        ...(editId ? { id: editId } : {}),
        code: f.code, campaign_id: f.campaign || null, kind: f.kind as "coupon", description: f.description, benefit: f.benefit, value: Number(f.value),
        max_discount_paise: f.cap ? Math.round(Number(f.cap) * 100) : null, min_purchase_paise: f.min ? Math.round(Number(f.min) * 100) : 0,
        plan_ids: f.plans.split(",").map((s) => s.trim()).filter(Boolean), intervals: f.interval ? [Number(f.interval) as 1 | 12] : [],
        org_types: f.orgTypes.split(",").map((s) => s.trim()).filter(Boolean) as ("business" | "agency" | "enterprise")[],
        business_ids: f.businesses.split(/[\s,]+/).filter(Boolean), group_ids: [], countries: f.countries.split(",").map((s) => s.trim()).filter(Boolean),
        starts_at: iso(f.start), expires_at: isoEnd(f.end), total_limit: f.total ? Number(f.total) : null, per_business_limit: Math.max(1, Number(f.per) || 1),
        customer_scope: f.scope as "any", recurring: f.recurring, stackable: f.stackable, rules: f.rules.trim() ? f.rules : null, status: editId ? editStatus : "active",
      } });
      toast.success(editId ? "Code updated" : "Code saved"); setF(blank); setEditId(null); setEditStatus("active"); onDone();
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  }
  const [bulkBusy, setBulkBusy] = useState(false);
  const runBulkStatus = async (ids: string[], nextStatus: "active" | "suspended" | "revoked") => {
    setBulkBusy(true);
    try {
      for (const chunk of chunkIds(ids, 40)) {
        await status({ data: { ids: chunk, status: nextStatus } });
      }
      setPicked([]);
      toast.success(`Updated ${ids.length} code(s) to ${nextStatus}`);
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBulkBusy(false);
    }
  };
  const removeIds = async (ids: string[]) => {
    const promptText = isMasterAdmin
      ? `Permanently delete ${ids.length} code(s), including any redeemed history? A snapshot is recorded in Audit Logs.`
      : `Permanently delete ${ids.length} unused code(s)? Redeemed codes are protected (revoke them instead).`;
    if (!confirm(promptText)) return;
    setBulkBusy(true);
    let totalDeleted = 0;
    const allBlocked: string[] = [];
    try {
      for (const chunk of chunkIds(ids, 40)) {
        const r = await del({ data: { ids: chunk, force: isMasterAdmin } });
        totalDeleted += r.deleted;
        allBlocked.push(...r.blocked);
      }
      toast.success(`Deleted ${totalDeleted} code(s)${allBlocked.length ? ` · ${allBlocked.length} kept (already used)` : ""}`);
      setPicked([]);
      onDone();
    } catch (e) {
      if (totalDeleted > 0) {
        toast.warning(`Deleted ${totalDeleted} of ${ids.length} code(s) before error: ${errorMessage(e)}`);
        setPicked([]);
        onDone();
      } else {
        toast.error(errorMessage(e));
      }
    } finally {
      setBulkBusy(false);
    }
  };
  const shown = rows.filter((r) => !filter || r.code.includes(filter.toUpperCase()) || r.status === filter);
  const visibleRows = shown.slice(0, 500);
  const visibleIds = visibleRows.map((r) => r.id);
  const allVisiblePicked = visibleIds.length > 0 && visibleIds.every((id) => picked.includes(id));
  const someVisiblePicked = visibleIds.some((id) => picked.includes(id));
  const toggleAllVisible = (checked: boolean | "indeterminate") => {
    if (checked === true) {
      setPicked((prev) => Array.from(new Set([...prev, ...visibleIds])));
    } else {
      const visibleSet = new Set(visibleIds);
      setPicked((prev) => prev.filter((id) => !visibleSet.has(id)));
    }
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title={editId ? `Edit ${mode} code` : mode === "voucher" ? "New voucher or gift code" : "New coupon code"} description="Price discounts (% or ₹) are used at checkout; trial days, free months, wallet credit and AI requests are redeemed from the owner's Plan page. Every rule is checked on the server.">
        <div className="grid gap-2 sm:grid-cols-4">
          <Input aria-label="Code" placeholder="CODE (4–40 letters/numbers)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
          <select aria-label="Type" className={sel} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{kinds.map((k) => <option key={k}>{k}</option>)}</select>
          <select aria-label="Benefit" className={sel} value={f.benefit} onChange={(e) => setF({ ...f, benefit: e.target.value as Benefit })}>{(Object.keys(BENEFIT_LABELS) as Benefit[]).map((b) => <option key={b} value={b}>{BENEFIT_LABELS[b]}</option>)}</select>
          <Input aria-label="Value" placeholder="Value" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
          {f.benefit === "percent" && <Input aria-label="Maximum discount ₹" placeholder="Max discount ₹ (optional)" inputMode="decimal" value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} />}
          <Input aria-label="Minimum purchase ₹" placeholder="Minimum purchase ₹" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
          <Input aria-label="Plans" placeholder="Plan IDs e.g. starter, growth, pro (blank = all)" value={f.plans} onChange={(e) => setF({ ...f, plans: e.target.value })} />
          <select aria-label="Billing period" className={sel} value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value })}><option value="">Monthly or annual</option><option value="1">Monthly only</option><option value="12">Annual only</option></select>
          <select aria-label="Customers" className={sel} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}><option value="any">Any customer</option><option value="new">New customers only</option><option value="existing">Existing customers only</option></select>
          <Input aria-label="Account types" placeholder="business, agency, enterprise" value={f.orgTypes} onChange={(e) => setF({ ...f, orgTypes: e.target.value })} />
          <Input aria-label="Selected businesses" placeholder="10-character business IDs (optional)" value={f.businesses} onChange={(e) => setF({ ...f, businesses: e.target.value })} />
          <Input aria-label="Countries" placeholder="Countries (optional)" value={f.countries} onChange={(e) => setF({ ...f, countries: e.target.value })} />
          <Input aria-label="Starts" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /><Input aria-label="Expires" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          <Input aria-label="Total uses" placeholder="Total uses (blank = no limit)" inputMode="numeric" value={f.total} onChange={(e) => setF({ ...f, total: e.target.value.replace(/\D/g, "") })} />
          <Input aria-label="Uses per business" placeholder="Uses per business" inputMode="numeric" value={f.per} onChange={(e) => setF({ ...f, per: e.target.value.replace(/\D/g, "") })} />
          <select aria-label="Campaign" className={sel} value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })}><option value="">No campaign</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.stackable} onCheckedChange={(c) => setF({ ...f, stackable: c })} /> Combines with referral discount</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={f.recurring} onCheckedChange={(c) => setF({ ...f, recurring: c })} /> Also on renewals</label>
        </div>
        <div className="mt-2 grid gap-1.5"><Label htmlFor="cp-rules">Advanced conditions (optional, AND/OR)</Label>
          <Textarea id="cp-rules" rows={2} className="font-mono text-xs" placeholder='{"op":"and","items":[{"field":"new_customer","value":true},{"field":"interval","value":12}]}' value={f.rules} onChange={(e) => setF({ ...f, rules: e.target.value })} /></div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="hero" disabled={saving || f.code.trim().length < 4} onClick={() => void submit()}>{saving ? <Loader2 className="animate-spin" /> : <Gift />} {editId ? "Update code" : "Save code"}</Button>
          {editId && <Button variant="ghost" onClick={() => { setEditId(null); setEditStatus("active"); setF(blank); }}>Cancel edit</Button>}
        </div>
      </SectionCard>

      <SectionCard title="Bulk codes" description="Generate unique single-use codes copying a template code's rules, or import a CSV: code,benefit,value,expires_at(YYYY-MM-DD),total_limit">
        <div className="grid gap-2 sm:grid-cols-4">
          <select aria-label="Template code" className={sel} value={gen.template} onChange={(e) => setGen({ ...gen, template: e.target.value })}><option value="">Template code…</option>{rows.filter((r) => !r.batch_id).map((r) => <option key={r.id} value={r.id}>{r.code}</option>)}</select>
          <Input aria-label="How many" inputMode="numeric" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value.replace(/\D/g, "") })} />
          <Input aria-label="Prefix" placeholder="Prefix (optional)" value={gen.prefix} onChange={(e) => setGen({ ...gen, prefix: e.target.value.toUpperCase() })} />
          <Button variant="glass" disabled={!gen.template} onClick={() => void batch({ data: { templateId: gen.template, count: Number(gen.count) || 1, prefix: gen.prefix } }).then((r) => { toast.success(`${r.codes.length} codes made`); downloadCsv(`codes-${r.batchId.slice(0, 8)}.csv`, [["code"], ...r.codes.map((c) => [c])]); onDone(); }).catch((e) => toast.error(errorMessage(e)))}>Generate & download</Button>
        </div>
        <Textarea aria-label="CSV" rows={3} className="mt-2 font-mono text-xs" placeholder="code,benefit,value,expires_at,total_limit" value={csv} onChange={(e) => setCsv(e.target.value)} />
        <Button className="mt-2" variant="glass" disabled={!csv.trim()} onClick={() => void imp({ data: { csv, campaignId: null } }).then((r) => { toast.success(`${r.added} imported${r.duplicates.length ? `, ${r.duplicates.length} already existed` : ""}`); if (r.errors.length) toast.error(r.errors.slice(0, 3).join("; ")); setCsv(""); onDone(); }).catch((e) => toast.error(errorMessage(e)))}><Upload /> Import</Button>
      </SectionCard>

      <SectionCard title={`${mode === "voucher" ? "All vouchers" : "All coupons"} (${rows.length})`} actions={<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <Input aria-label="Filter" placeholder="Filter code or status" className="h-8 w-full sm:w-44" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button size="sm" variant="outline" disabled={!picked.length || bulkBusy} onClick={() => void runBulkStatus(picked, "suspended")}>Suspend</Button>
        <Button size="sm" variant="outline" disabled={!picked.length || bulkBusy} onClick={() => void runBulkStatus(picked, "active")}>Activate</Button>
        <Button size="sm" variant="ghost" className="text-destructive" disabled={!picked.length || bulkBusy} onClick={() => { if (confirm("Revoke these codes? They can't be used again.")) void runBulkStatus(picked, "revoked"); }}>Revoke</Button>
        <Button size="sm" variant="destructive" disabled={!picked.length || bulkBusy} onClick={() => void removeIds(picked)}>{bulkBusy ? <Loader2 className="size-3.5 animate-spin" /> : null}Delete{picked.length ? ` (${picked.length})` : ""}</Button>
        <Button size="sm" variant="ghost" onClick={() => downloadCsv(mode === "voucher" ? "vouchers.csv" : "coupons.csv", [["code", "type", "benefit", "value", "status", "used", "limit", "expires"], ...rows.map((r) => [r.code, r.kind, r.benefit, r.value, r.status, r.used_count, r.total_limit ?? "", r.expires_at ?? ""])])}><Download /> Export</Button></div>}>
        <div className="max-h-[480px] min-w-0 max-w-full overflow-auto overscroll-x-contain rounded-lg border border-border/70"><table className="w-full min-w-[760px] text-sm tabular-nums"><thead className="sticky top-0 z-10 border-b border-border bg-surface-alt text-left text-xs font-medium text-muted-foreground"><tr><th className="w-10 px-3 py-2"><Checkbox aria-label={mode === "voucher" ? "Select all visible vouchers" : "Select all visible coupons"} disabled={visibleIds.length === 0} checked={allVisiblePicked ? true : someVisiblePicked ? "indeterminate" : false} onCheckedChange={toggleAllVisible} /></th><th className="px-2 py-2">Code</th><th className="px-2 py-2">Benefit</th><th className="px-2 py-2">Used</th><th className="px-2 py-2">Expires</th><th className="px-2 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
          <tbody>{visibleRows.map((r) => (
            <tr key={r.id} className="border-t border-border/70 transition-colors hover:bg-surface-alt/40"><td className="px-3 py-2"><Checkbox aria-label={`Select ${r.code}`} checked={picked.includes(r.id)} onCheckedChange={(c) => setPicked(c === true ? [...picked, r.id] : picked.filter((x) => x !== r.id))} /></td>
              <td className="px-2 py-2 font-mono">{r.code}</td><td className="px-2 py-2 whitespace-nowrap">{r.benefit === "percent" ? `${r.value}% off` : r.benefit === "fixed" ? `₹${r.value} off` : `${r.value} · ${BENEFIT_LABELS[r.benefit as Benefit]}`}</td>
              <td className="px-2 py-2 whitespace-nowrap">{r.used_count}{r.total_limit ? ` / ${r.total_limit}` : ""}</td><td className="px-2 py-2 whitespace-nowrap text-xs">{r.expires_at ? new Date(r.expires_at).toLocaleDateString("en-IN") : "—"}</td><td className="px-2 py-2"><Badge variant={r.status === "active" ? "success" : r.status === "suspended" ? "warning" : "outline"} className="capitalize">{r.status}</Badge></td>
              <td className="space-x-1 whitespace-nowrap px-3 py-2 text-right">
                <Button size="sm" variant="hero" onClick={() => setShareOffer({
                  code: r.code,
                  title: r.description || "",
                  valueLabel: r.benefit === "percent" ? `${r.value}% off` : r.benefit === "fixed" ? `₹${r.value} off` : `${r.value} · ${BENEFIT_LABELS[r.benefit as Benefit]}`,
                  kind: r.kind === "gift" ? "gift" : r.kind === "voucher" ? "voucher" : "coupon",
                  expiresAt: r.expires_at,
                })}><Share2 className="size-3.5" />Share</Button>
                <Button size="sm" variant="ghost" onClick={() => loadEdit(r)}>Edit</Button>
                {r.status !== "revoked" && <Button size="sm" variant="ghost" onClick={() => { if (confirm(`Revoke ${r.code}?`)) void status({ data: { ids: [r.id], status: "revoked" } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Revoke</Button>}
                <Button size="sm" variant="ghost" className="text-destructive" disabled={bulkBusy} onClick={() => void removeIds([r.id])}>{isMasterAdmin && r.used_count > 0 ? "Force delete" : "Delete"}</Button>
              </td></tr>))}</tbody></table></div>
      </SectionCard>
      <ShareOfferDialog offer={shareOffer} open={!!shareOffer} onOpenChange={(v) => { if (!v) setShareOffer(null); }} />
    </div>
  );
}

type Settings = { referral_enabled: boolean; referrer_reward_paise: number; referee_discount_paise: number; referral_min_payment_paise: number; referral_min_months: number; referral_requires_approval: boolean; referral_credit_days: number; affiliate_default_percent: number; tiers: unknown } | null;
type ReferralRow = { id: string; status: string; reason: string; reward_paise: number; created_at: string; referred_business_id: string; referral_codes: unknown };
function Referrals({ isMasterAdmin, settings, rows, onDone }: { isMasterAdmin: boolean; settings: Settings; rows: ReferralRow[]; onDone: () => void }) {
  const save = useServerFn(saveGrowthSettings); const decide = useServerFn(decideReferral); const delRef = useServerFn(deleteReferral);
  const [s, setS] = useState(() => ({
    enabled: settings?.referral_enabled ?? false, reward: String((settings?.referrer_reward_paise ?? 0) / 100), discount: String((settings?.referee_discount_paise ?? 0) / 100),
    min: String((settings?.referral_min_payment_paise ?? 0) / 100), months: String(settings?.referral_min_months ?? 1), approval: settings?.referral_requires_approval ?? true,
    days: String(settings?.referral_credit_days ?? 365), aff: String(settings?.affiliate_default_percent ?? 10), tiers: JSON.stringify(settings?.tiers ?? [], null, 0),
  }));
  async function submit() {
    try {
      const tiers = JSON.parse(s.tiers) as { name: string; min_paid_paise: number; discount_percent: number }[];
      await save({ data: { referral_enabled: s.enabled, referrer_reward_paise: Math.round(Number(s.reward) * 100), referee_discount_paise: Math.round(Number(s.discount) * 100), referral_min_payment_paise: Math.round(Number(s.min) * 100), referral_min_months: Number(s.months) === 12 ? 12 : 1, referral_requires_approval: s.approval, referral_credit_days: Number(s.days), affiliate_default_percent: Number(s.aff), tiers } });
      toast.success("Saved"); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <SectionCard title="Refer & earn settings" description="Rewards are given only after the referred business makes a real, eligible payment, and are taken back automatically if that payment is fully refunded. Rewards go to the referrer's wallet as credit, not cash.">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-sm"><Switch checked={s.enabled} onCheckedChange={(c) => setS({ ...s, enabled: c })} /> Referrals on</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={s.approval} onCheckedChange={(c) => setS({ ...s, approval: c })} /> Admin approves each reward</label>
          <div />
          <div className="grid gap-1"><Label htmlFor="rf-r">Referrer reward ₹</Label><Input id="rf-r" inputMode="decimal" value={s.reward} onChange={(e) => setS({ ...s, reward: e.target.value })} /></div>
          <div className="grid gap-1"><Label htmlFor="rf-d">New business welcome discount ₹</Label><Input id="rf-d" inputMode="decimal" value={s.discount} onChange={(e) => setS({ ...s, discount: e.target.value })} /></div>
          <div className="grid gap-1"><Label htmlFor="rf-m">Minimum payment ₹</Label><Input id="rf-m" inputMode="decimal" value={s.min} onChange={(e) => setS({ ...s, min: e.target.value })} /></div>
          <div className="grid gap-1"><Label htmlFor="rf-p">Minimum period</Label><select id="rf-p" className={sel} value={s.months} onChange={(e) => setS({ ...s, months: e.target.value })}><option value="1">Monthly or annual</option><option value="12">Annual only</option></select></div>
          <div className="grid gap-1"><Label htmlFor="rf-x">Credit expires after (days)</Label><Input id="rf-x" inputMode="numeric" value={s.days} onChange={(e) => setS({ ...s, days: e.target.value })} /></div>
          <div className="grid gap-1"><Label htmlFor="rf-a">Default affiliate commission %</Label><Input id="rf-a" inputMode="decimal" value={s.aff} onChange={(e) => setS({ ...s, aff: e.target.value })} /></div>
        </div>
        <div className="mt-3 grid gap-1"><Label htmlFor="rf-t">Loyalty tiers (by total paid, in paise)</Label><Textarea id="rf-t" rows={2} className="font-mono text-xs" value={s.tiers} onChange={(e) => setS({ ...s, tiers: e.target.value })} /></div>
        <Button className="mt-3" variant="hero" onClick={() => void submit()}>Save settings</Button>
      </SectionCard>
      <SectionCard title={`Referrals (${rows.length})`}>
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm tabular-nums"><tbody>{rows.map((r) => {
          const code = (r.referral_codes as { code?: string } | null)?.code ?? "";
          return (
            <tr key={r.id} className="border-t border-border"><td className="py-1.5 font-mono text-xs">{code}</td><td>Business #{r.referred_business_id}</td><td><StatusBadge value={r.status === "rewarded" ? "active" : r.status === "rejected" || r.status === "reversed" ? "inactive" : "pending"} label={r.status} /></td>
              <td>{r.reward_paise ? inr(r.reward_paise) : ""}</td><td className="text-xs text-muted-foreground">{r.reason}</td>
              <td className="text-right space-x-1 whitespace-nowrap">{r.status === "qualified" && <Button size="sm" variant="glass" onClick={() => void decide({ data: { id: r.id, approve: true, reason: "" } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Approve reward</Button>}
                {(r.status === "registered" || r.status === "qualified") && <Button size="sm" variant="ghost" onClick={() => { const why = prompt("Reason for rejecting?") ?? ""; if (why) void decide({ data: { id: r.id, approve: false, reason: why } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Reject</Button>}
                {isMasterAdmin && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm(`Permanently delete referral for business #${r.referred_business_id}?`)) void delRef({ data: { id: r.id } }).then(() => { toast.success("Referral deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" />Delete</Button>}</td></tr>);
        })}</tbody></table></div>
        {!rows.length && <p className="text-sm text-muted-foreground">No referrals yet.</p>}
      </SectionCard>
    </div>
  );
}

function WalletAdmin({ onDone }: { onDone: () => void }) {
  const ledger = useServerFn(walletLedger); const adjust = useServerFn(adjustWallet);
  const [biz, setBiz] = useState(""); const [open, setOpen] = useState("");
  const [f, setF] = useState({ amount: "", type: "promotional", note: "", until: "", deduct: false });
  const q = useQuery({ queryKey: ["wallet-ledger", open], queryFn: () => ledger({ data: { businessId: open } }), enabled: isBusinessId(open) });
  async function submit() {
    const paise = Math.round(Number(f.amount) * 100) * (f.deduct ? -1 : 1);
    try { await adjust({ data: { businessId: open, amountPaise: paise, creditType: f.type as "promotional", note: f.note, expiresAt: f.deduct ? null : isoEnd(f.until) } }); toast.success("Wallet updated"); setF({ ...f, amount: "", note: "" }); await q.refetch(); onDone(); }
    catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <SectionCard title="Wallet credits" description="Platform credit a business can use towards plan payments. Credits are not cash and never count as revenue. Entries are permanent; mistakes are fixed with a deduction.">
      <div className="flex gap-2"><BusinessIdInput aria-label="Business ID" className="max-w-48" value={biz} onResolve={setBiz} /><Button variant="glass" disabled={!isBusinessId(biz)} onClick={() => setOpen(biz)}><Wallet /> Open</Button></div>
      {q.isLoading && <p className="mt-3 text-sm text-muted-foreground">Loading wallet ledger…</p>}
      {q.error && <p role="alert" className="mt-3 text-sm text-destructive">{errorMessage(q.error)}</p>}
      {q.data && <div className="mt-4 grid gap-3">
        <p className="text-sm"><span className="font-medium">{q.data.business?.name}</span> <span className="font-mono text-xs text-muted-foreground">{q.data.business?.bid}</span> · Balance <span className="font-semibold">{inr(q.data.balance)}</span></p>
        <div className="grid gap-2 sm:grid-cols-5 sm:items-end">
          <select aria-label="Credit or deduct" className={sel} value={f.deduct ? "d" : "c"} onChange={(e) => setF({ ...f, deduct: e.target.value === "d" })}><option value="c">Add credit</option><option value="d">Deduct</option></select>
          <Input aria-label="Amount ₹" placeholder="Amount ₹" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <select aria-label="Credit type" className={sel} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{["promotional", "compensation", "loyalty", "campaign", "admin", "subscription"].map((t) => <option key={t}>{t}</option>)}</select>
          {!f.deduct && <Input aria-label="Expires" type="date" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />}
          <Input aria-label="Reason" placeholder="Reason" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
        <Button variant="hero" className="w-fit" disabled={!f.amount || f.note.trim().length < 3} onClick={() => void submit()}>Save</Button>
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm tabular-nums"><tbody>{q.data.rows.map((r) => <tr key={r.id} className="border-t border-border"><td className="py-1 text-xs">{new Date(r.created_at).toLocaleString("en-IN")}</td><td className="capitalize">{r.entry_type} · {r.credit_type}</td><td className={r.amount_paise < 0 ? "text-destructive" : ""}>{r.credit_type === "ai" ? `${r.amount_paise} AI requests` : inr(r.amount_paise)}</td><td className="text-xs text-muted-foreground">{r.note}{r.expires_at ? ` · expires ${new Date(r.expires_at).toLocaleDateString("en-IN")}` : ""}</td></tr>)}</tbody></table></div>
      </div>}
    </SectionCard>
  );
}

type Aff = { id: string; name: string; email: string; status: string; commission_type: string; commission_value: number; recurring: boolean; payout_note: string; phone: string; city: string; country: string; website: string; channels: string; rejection_reason: string; admin_note: string; created_at: string };
type Comm = { id: string; affiliate_id: string; amount_paise: number; status: string; created_at: string };
type Payout = { id: string; affiliate_id: string; amount_paise: number; method: string; reference: string; paid_on: string };
type PayReq = { id: string; affiliate_id: string; amount_paise: number; method: string; payout_details: string; status: string; admin_note: string; created_at: string };
type CouponLite = { id: string; code: string; status: string; used_count: number; affiliate_id?: string | null };
type AffProps = { isMasterAdmin: boolean; affiliates: Aff[]; commissions: Comm[]; payouts: Payout[]; requests: PayReq[]; clicks: { affiliate_id: string; total: number; last30: number }[]; codes: { code: string; affiliate_id: string | null }[]; referrals: { status: string; referral_codes: { affiliate_id: string | null } }[]; coupons: CouponLite[]; minPayout: number; onDone: () => void };
const PAGE = 20;
function Affiliates(props: AffProps) {
  const { isMasterAdmin, affiliates, commissions, payouts, requests, clicks, codes, referrals, onDone } = props;
  const decide = useServerFn(decideAffiliate); const decideC = useServerFn(decideCommissions); const pay = useServerFn(recordPayout); const delAff = useServerFn(deleteAffiliate); const delPayout = useServerFn(deletePayoutRecord); const delComm = useServerFn(deleteAffiliateCommissions);
  const [q, setQ] = useState(""); const [status, setStatus] = useState("all"); const [sort, setSort] = useState("newest"); const [page, setPage] = useState(0);
  const codeOf = new Map(codes.map((c) => [c.affiliate_id, c.code]));
  const clickOf = new Map(clicks.map((c) => [c.affiliate_id, c]));
  const stats = (id: string) => {
    const mine = commissions.filter((c) => c.affiliate_id === id);
    return affiliateTotals(mine, referrals.filter((r) => r.referral_codes.affiliate_id === id), Number(clickOf.get(id)?.total ?? 0));
  };
  const rows = affiliates
    .filter((a) => status === "all" || a.status === status)
    .filter((a) => { const t = q.trim().toLowerCase(); return !t || [a.name, a.email, a.phone, a.city, codeOf.get(a.id) ?? ""].some((v) => (v ?? "").toLowerCase().includes(t)); })
    .map((a) => ({ a, t: stats(a.id) }))
    .sort((x, y) => sort === "earned" ? y.t.earned - x.t.earned : sort === "referrals" ? y.t.referrals - x.t.referrals : sort === "name" ? x.a.name.localeCompare(y.a.name) : y.a.created_at.localeCompare(x.a.created_at));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)); const cur = Math.min(page, pages - 1);
  const act = (a: Aff, st: "approved" | "suspended" | "rejected" | "blocked") => {
    let reason = "";
    if (st !== "approved") { reason = prompt(`Reason the affiliate will see (${AFFILIATE_STATUS_LABEL[st]}):`) ?? ""; if (reason.trim().length < 3) return; }
    void decide({ data: { id: a.id, status: st, commissionType: a.commission_type as "percent", commissionValue: Number(a.commission_value), recurring: a.recurring, reason } }).then(() => { toast.success(AFFILIATE_STATUS_LABEL[st]); onDone(); }).catch((e) => toast.error(errorMessage(e)));
  };
  const exportCsv = () => downloadCsv("affiliates.csv", [["Name", "Email", "Phone", "City", "Country", "Status", "Code", "Joined", "Commission", "Link visits", "Businesses", "Paying", "Pending ₹", "Approved ₹", "Paid ₹"],
    ...rows.map(({ a, t }) => [a.name, a.email, a.phone, a.city, a.country, a.status, codeOf.get(a.id) ?? "", a.created_at.slice(0, 10), a.commission_type === "percent" ? `${a.commission_value}%` : `₹${a.commission_value}`, t.clicks, t.referrals, t.converted, t.pending / 100, t.approved / 100, t.paid / 100])]);
  const open = requests.filter((r) => r.status === "requested");
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Affiliates" value={affiliates.length} hint={`${affiliates.filter((a) => a.status === "approved").length} approved · ${affiliates.filter((a) => a.status === "pending").length} waiting`} />
        <Stat label="Payout requests" value={open.length} hint={inr(open.reduce((s, r) => s + r.amount_paise, 0))} />
        <Stat label="Commission waiting review" value={inr(commissions.filter((c) => c.status === "pending").reduce((s, c) => s + c.amount_paise, 0))} />
        <Stat label="Paid out" value={inr(payouts.reduce((s, p) => s + p.amount_paise, 0))} />
      </div>
      <PayoutRequests isMasterAdmin={isMasterAdmin} rows={requests} affiliates={affiliates} onDone={onDone} />
      {payouts.length > 0 && (
        <SectionCard title={`Recorded payouts (${payouts.length})`} description={isMasterAdmin ? "Master Admin can delete a payout record if entered by mistake (linked commissions reopen as approved)." : "History of payouts recorded outside the app."}>
          <ul className="grid gap-1 text-sm">
            {payouts.slice(0, 50).map((p) => {
              const name = affiliates.find((x) => x.id === p.affiliate_id)?.name ?? "Affiliate";
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1.5">
                  <span>{name} · {inr(p.amount_paise)} · {p.method} · Ref {p.reference} · {p.paid_on}</span>
                  {isMasterAdmin && (
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm(`Delete payout record of ${inr(p.amount_paise)} for ${name}? Linked commissions will reopen as approved.`)) void delPayout({ data: { id: p.id } }).then(() => { toast.success("Payout deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>
                      <Trash2 className="size-3.5" />Delete
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}
      <div className="grid gap-4 lg:grid-cols-2"><AddAffiliate onDone={onDone} /><AffiliateCoupons coupons={props.coupons} affiliates={affiliates} minPayout={props.minPayout} onDone={onDone} /></div>
      <SectionCard title="Affiliate members" actions={<Button size="sm" variant="glass" onClick={exportCsv} disabled={!rows.length}><Download />Export</Button>}>
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <Input aria-label="Search affiliates" placeholder="Search name, email, phone, city or code" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <select aria-label="Status" className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}><option value="all">All statuses</option>{Object.entries(AFFILIATE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select aria-label="Sort" className={sel} value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Newest</option><option value="earned">Most earned</option><option value="referrals">Most referrals</option><option value="name">Name</option></select>
        </div>
        <div className="grid gap-3">
          {rows.slice(cur * PAGE, cur * PAGE + PAGE).map(({ a, t }) => {
            const mine = commissions.filter((c) => c.affiliate_id === a.id);
            const pending = mine.filter((c) => c.status === "pending"); const approved = mine.filter((c) => c.status === "approved");
            return (
              <div key={a.id} className="rounded-lg border border-border p-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                  <div className="min-w-0"><p className="truncate font-semibold">{a.name} <span className="font-mono text-xs text-muted-foreground">{codeOf.get(a.id)}</span></p>
                    <p className="truncate text-xs text-muted-foreground">{a.email}{a.phone ? ` · ${a.phone}` : ""}{a.city ? ` · ${a.city}` : ""}{a.country ? `, ${a.country}` : ""} · joined {new Date(a.created_at).toLocaleDateString("en-IN")}</p></div>
                  <StatusBadge value={a.status === "approved" ? "active" : a.status === "pending" ? "pending" : "inactive"} label={AFFILIATE_STATUS_LABEL[a.status] ?? a.status} />
                </div>
                {(a.channels || a.website || a.payout_note) && <p className="mt-1 text-xs text-muted-foreground">{a.channels && <>Promotes via: {a.channels}. </>}{a.website && <>Site: {a.website}. </>}Payout details: {a.payout_note || "not given"}</p>}
                {a.rejection_reason && a.status !== "approved" && <p className="mt-1 text-xs">Reason shown: {a.rejection_reason}</p>}
                <p className="mt-2 text-sm">Visits {t.clicks} (30 days: {clickOf.get(a.id)?.last30 ?? 0}) · Businesses {t.referrals} · Paying {t.converted} · Waiting {inr(t.pending)} · Approved {inr(t.approved)} · Paid {inr(t.paid)}</p>
                <p className="text-sm">Commission: {a.commission_type === "percent" ? `${a.commission_value}%` : `₹${a.commission_value}`}{a.recurring ? " on every payment" : " on the first payment"}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {a.status !== "approved" && a.status !== "blocked" && <Button size="sm" variant="glass" onClick={() => act(a, "approved")}>{a.status === "pending" ? "Approve" : "Reactivate"}</Button>}
                  {a.status === "blocked" && <Button size="sm" variant="ghost" onClick={() => act(a, "approved")}>Unblock</Button>}
                  {a.status === "pending" && <Button size="sm" variant="ghost" onClick={() => act(a, "rejected")}>Reject</Button>}
                  {a.status === "approved" && <Button size="sm" variant="ghost" onClick={() => act(a, "suspended")}>Suspend</Button>}
                  {a.status !== "blocked" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => act(a, "blocked")}>Block (fraud)</Button>}
                  <Button size="sm" variant="ghost" onClick={() => { const v = prompt("Commission (number). Add % for percent, e.g. 15% or 500", a.commission_type === "percent" ? `${a.commission_value}%` : String(a.commission_value)); if (!v) return; const isPct = v.trim().endsWith("%"); const val = Number(v.replace("%", "").trim()); if (!Number.isFinite(val) || val < 0 || (isPct && val > 100) || (!isPct && val > 100000)) { toast.error("Enter a valid commission (0–100% or ₹0–₹1,00,000)"); return; } if (isPct && val > 90) { toast.error("Commission can't be more than 90%"); return; } void decide({ data: { id: a.id, status: a.status as "approved", commissionType: isPct ? "percent" : "fixed", commissionValue: val, recurring: confirm("Pay commission on every renewal too? (Cancel = first payment only)"), reason: a.rejection_reason || "Commission updated" } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Change commission</Button>
                  <Button size="sm" variant="ghost" onClick={() => { const n = prompt("Private admin note:", a.admin_note); if (n === null) return; void decide({ data: { id: a.id, status: a.status as "approved", commissionType: a.commission_type as "percent", commissionValue: Number(a.commission_value), recurring: a.recurring, reason: a.rejection_reason || "Note updated", adminNote: n } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Note</Button>
                  {pending.length > 0 && <Button size="sm" variant="glass" onClick={() => void decideC({ data: { ids: pending.map((c) => c.id), approve: true, note: "" } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Approve {pending.length} commission(s)</Button>}
                  {pending.length > 0 && <Button size="sm" variant="ghost" onClick={() => { const n = prompt("Reason for rejecting these commissions:"); if (n) void decideC({ data: { ids: pending.map((c) => c.id), approve: false, note: n } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Reject commission(s)</Button>}
                  {approved.length > 0 && <Button size="sm" variant="hero" onClick={() => { const ref = prompt("Bank/UPI transfer reference for this payout (the money is sent outside the app):"); if (ref) void pay({ data: { affiliateId: a.id, commissionIds: approved.map((c) => c.id), method: "bank_transfer", reference: ref } }).then(() => { toast.success("Payout recorded"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Record payout of {inr(approved.reduce((s, c) => s + c.amount_paise, 0))}</Button>}
                  {isMasterAdmin && mine.length > 0 && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm(`Permanently delete all ${mine.length} commission record(s) for "${a.name}"? A snapshot is saved in Audit Logs.`)) void delComm({ data: { ids: mine.map((c) => c.id) } }).then((r) => { toast.success(`Deleted ${r.deleted} commission(s)`); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" />Delete {mine.length} commission(s)</Button>}
                  {isMasterAdmin && <Button size="sm" variant="destructive" onClick={() => { if (confirm(`Permanently delete affiliate "${a.name}" along with all their referral codes, referrals, commissions and payout history? A snapshot is saved in Audit Logs.`)) void delAff({ data: { id: a.id } }).then(() => { toast.success("Affiliate deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" />Delete member</Button>}
                </div>
                {a.admin_note && <p className="mt-1 text-xs text-muted-foreground">Admin note: {a.admin_note}</p>}
              </div>);
          })}
          {!rows.length && <p className="text-sm text-muted-foreground">{affiliates.length ? "No affiliates match." : "No affiliates yet. People apply from the public Affiliate programme page, or add one above."}</p>}
        </div>
        {pages > 1 && <div className="mt-3 flex items-center gap-2 text-sm"><Button size="sm" variant="ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</Button><span>Page {cur + 1} of {pages}</span><Button size="sm" variant="ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</Button></div>}
      </SectionCard>
    </div>
  );
}

function PayoutRequests({ isMasterAdmin, rows, affiliates, onDone }: { isMasterAdmin: boolean; rows: PayReq[]; affiliates: Aff[]; onDone: () => void }) {
  const decide = useServerFn(decidePayoutRequest); const delReq = useServerFn(deletePayoutRequest);
  const name = new Map(affiliates.map((a) => [a.id, a.name]));
  if (!rows.length) return null;
  return <SectionCard title="Payout requests" description="Send the money by bank transfer or UPI first, then mark it paid with the reference. Nothing is sent from the app.">
    <ul className="grid gap-1 text-sm">{rows.slice(0, 50).map((r) => <li key={r.id} className="grid gap-1 border-t border-border py-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span className="min-w-0">{name.get(r.affiliate_id) ?? "Affiliate"} · {inr(r.amount_paise)} · {r.method.replace("_", " ")} · <span className="break-all">{r.payout_details}</span> · {new Date(r.created_at).toLocaleDateString("en-IN")}{r.status !== "requested" ? ` · ${r.status}${r.admin_note ? ` (${r.admin_note})` : ""}` : ""}</span>
      <span className="flex flex-wrap gap-2">
        {r.status === "requested" && <>
          <Button size="sm" variant="hero" onClick={() => { const ref = prompt("Payment reference (UTR / UPI ref):"); if (ref) void decide({ data: { id: r.id, approve: true, note: "", reference: ref } }).then(() => { toast.success("Marked paid"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Mark paid</Button>
          <Button size="sm" variant="ghost" onClick={() => { const n = prompt("Reason the affiliate will see:"); if (n) void decide({ data: { id: r.id, approve: false, note: n, reference: "" } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Reject</Button>
        </>}
        {isMasterAdmin && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm("Permanently delete this payout request?")) void delReq({ data: { id: r.id } }).then(() => { toast.success("Payout request deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" />Delete</Button>}
      </span>
    </li>)}</ul>
  </SectionCard>;
}

function AddAffiliate({ onDone }: { onDone: () => void }) {
  const add = useServerFn(addAffiliate);
  const [f, setF] = useState({ email: "", name: "", phone: "", value: "10", type: "percent" as "percent" | "fixed", recurring: false });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await add({ data: { email: f.email, name: f.name, phone: f.phone, commissionType: f.type, commissionValue: Number(f.value), recurring: f.recurring, redirectTo: `${window.location.origin}/affiliate` } });
      toast.success(r.invited ? "Invitation email sent and affiliate approved" : "Affiliate added and approved");
      setF({ ...f, email: "", name: "", phone: "" }); onDone();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return <SectionCard title="Add or invite an affiliate" description="If the email has no account yet, we send an invitation to set a password.">
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="grid gap-1"><Label htmlFor="aa-e">Email</Label><Input id="aa-e" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      <div className="grid gap-1"><Label htmlFor="aa-n">Name</Label><Input id="aa-n" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div className="grid gap-1"><Label htmlFor="aa-p">Phone</Label><Input id="aa-p" value={f.phone} maxLength={30} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
      <div className="grid gap-1"><Label htmlFor="aa-v">Commission</Label><div className="flex gap-2"><Input id="aa-v" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /><select aria-label="Commission type" className={sel} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as "percent" })}><option value="percent">%</option><option value="fixed">₹ fixed</option></select></div></div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><Switch checked={f.recurring} onCheckedChange={(v) => setF({ ...f, recurring: v })} />Pay on every renewal, not only the first payment</label>
      <Button variant="hero" className="w-fit" disabled={busy || !f.email.includes("@") || f.name.trim().length < 2 || !(Number(f.value) >= 0)} onClick={() => void submit()}>{busy && <Loader2 className="animate-spin" />}Add affiliate</Button>
    </div>
  </SectionCard>;
}

function AffiliateCoupons({ coupons, affiliates, minPayout, onDone }: { coupons: CouponLite[]; affiliates: Aff[]; minPayout: number; onDone: () => void }) {
  const assign = useServerFn(assignCouponAffiliate); const saveMin = useServerFn(saveAffiliateMinPayout);
  const approved = affiliates.filter((a) => a.status === "approved");
  const [c, setC] = useState(""); const [a, setA] = useState(""); const [min, setMin] = useState(String(minPayout / 100));
  const linked = coupons.filter((x) => x.affiliate_id);
  const name = new Map(affiliates.map((x) => [x.id, x.name]));
  return <SectionCard title="Affiliate coupons & payout rules" description="A new business paying with an affiliate's coupon counts as that affiliate's referral and earns commission.">
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
      <div className="grid gap-1"><Label htmlFor="ac-c">Coupon</Label><select id="ac-c" className={sel} value={c} onChange={(e) => setC(e.target.value)}><option value="">Choose…</option>{coupons.filter((x) => x.status === "active").map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}</select></div>
      <div className="grid gap-1"><Label htmlFor="ac-a">Affiliate</Label><select id="ac-a" className={sel} value={a} onChange={(e) => setA(e.target.value)}><option value="">Choose…</option>{approved.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <Button variant="glass" disabled={!c || !a} onClick={() => void assign({ data: { couponId: c, affiliateId: a } }).then(() => { toast.success("Coupon linked"); setC(""); onDone(); }).catch((e) => toast.error(errorMessage(e)))}>Link</Button>
    </div>
    {linked.length > 0 && <ul className="mt-3 grid gap-1 text-sm">{linked.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1"><span><span className="font-mono">{x.code}</span> → {name.get(x.affiliate_id!) ?? "affiliate"} · {x.used_count} uses</span>
      <Button size="sm" variant="ghost" onClick={() => void assign({ data: { couponId: x.id, affiliateId: null } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Unlink</Button></li>)}</ul>}
    <div className="mt-4 flex flex-wrap items-end gap-2"><div className="grid gap-1"><Label htmlFor="ac-min">Minimum payout (₹)</Label><Input id="ac-min" inputMode="decimal" className="w-32" value={min} onChange={(e) => setMin(e.target.value)} /></div>
      <Button variant="ghost" disabled={!(Number(min) >= 0)} onClick={() => void saveMin({ data: { paise: Math.round(Number(min) * 100) } }).then(() => { toast.success("Saved"); onDone(); }).catch((e) => toast.error(errorMessage(e)))}>Save</Button></div>
  </SectionCard>;
}

type FraudRow = { id: string; kind: string; severity: string; business_id: string | null; details: unknown; resolved: boolean; created_at: string };
function Fraud({ isMasterAdmin, rows, onDone }: { isMasterAdmin: boolean; rows: FraudRow[]; onDone: () => void }) {
  const resolve = useServerFn(resolveFraud); const delFraud = useServerFn(deleteFraudEvent); const clearFraud = useServerFn(clearFraudEvents);
  const LABELS: Record<string, string> = { self_referral: "Tried to refer themselves", coupon_over_limit: "Coupon used beyond its limit", voucher_over_limit: "Voucher used beyond its limit", wallet_overspent: "Wallet spent twice at the same time", commission_paid_then_refunded: "Commission already paid, payment then refunded" };
  return (
    <SectionCard
      title="Fraud & abuse review"
      description="Automatic checks: self-referral, coupon over-use, double wallet spending and refunded payments after a commission payout."
      actions={
        <div className="flex flex-wrap gap-2">
          {rows.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `fraud-events-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    ["Time", "Kind", "Severity", "Business ID", "Reviewed"],
                    ...rows.map((r) => [r.created_at, r.kind, r.severity, r.business_id ?? "", r.resolved ? "Yes" : "No"]),
                  ],
                )
              }
            >
              <Download className="size-3.5" /> Export CSV
            </Button>
          )}
          {isMasterAdmin && rows.length > 0 && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => { if (confirm("Clear all reviewed fraud events?")) void clearFraud({ data: { mode: "resolved" } }).then((r) => { toast.success(`Cleared ${r.deleted} reviewed event(s)`); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Clear reviewed</Button>
              <Button type="button" size="sm" variant="destructive" onClick={() => { if (confirm("Permanently clear ALL fraud events?")) void clearFraud({ data: { mode: "all" } }).then((r) => { toast.success(`Cleared ${r.deleted} event(s)`); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Clear all</Button>
            </>
          )}
        </div>
      }
    >
      {isMasterAdmin && (
        <div className="mb-3 grid gap-2">
          <LogRetentionControl logKey="fraud_events" label="Fraud Review Log" onCleared={onDone} />
          <LogRetentionControl logKey="offer_share_events" label="Voucher & Coupon Share Logs" onCleared={onDone} />
        </div>
      )}
      {rows.length ? <ul className="grid gap-1 text-sm">{rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 border-t border-border py-1.5"><AlertTriangle className={`size-4 ${r.severity === "high" ? "text-destructive" : "text-warning"}`} /><span className="font-medium">{LABELS[r.kind] ?? r.kind}</span>
          {r.business_id && <span className="font-mono text-xs text-muted-foreground">#{r.business_id}</span>}<span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString("en-IN")}</span>
          <span className="ml-auto flex items-center gap-1">
            {r.resolved ? <><StatusBadge value="active" label="Reviewed" /><Button size="sm" variant="ghost" onClick={() => void resolve({ data: { id: r.id, resolved: false } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Reopen</Button></> : <Button size="sm" variant="ghost" onClick={() => void resolve({ data: { id: r.id, resolved: true } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Mark reviewed</Button>}
            {isMasterAdmin && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (confirm("Delete this fraud event?")) void delFraud({ data: { id: r.id } }).then(() => { toast.success("Event deleted"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" /></Button>}
          </span></li>))}</ul>
        : <p className="text-sm text-muted-foreground">Nothing flagged.</p>}
    </SectionCard>
  );
}
