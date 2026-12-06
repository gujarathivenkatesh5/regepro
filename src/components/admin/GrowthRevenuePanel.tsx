import { BusinessIdInput } from "@/components/ids/BusinessIdInput";
import { isBusinessId, normalizeBusinessIdInput } from "@/lib/business-id";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Download, Gift, Loader2, Plus, Upload, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { formatInr } from "@/lib/billing-rules";
import { BENEFIT_LABELS, type Benefit } from "@/lib/growth-revenue";
import { adjustWallet, decideAffiliate, decideCommissions, decideReferral, generateCouponBatch, growthAdminData, importCoupons, recordPayout, resolveFraud, saveCampaign, saveCoupon, saveGrowthSettings, setCouponStatus, walletLedger } from "@/lib/growth-admin.functions";

const inr = (p: number | null | undefined) => formatInr(Number(p ?? 0));
const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const iso = (d: string) => (d ? new Date(`${d}T00:00:00+05:30`).toISOString() : null);
const isoEnd = (d: string) => (d ? new Date(`${d}T23:59:59+05:30`).toISOString() : null);
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = name; a.click();
}

/** Growth & Revenue: campaigns, coupons, referrals, wallet credits, affiliates, payouts and fraud review. Real payments only. */
export function GrowthRevenuePanel({ section }: { section?: "overview" | "campaigns" | "coupons" | "wallet" | "referrals" | "affiliates" | "fraud" } = {}) {
  const qc = useQueryClient();
  const load = useServerFn(growthAdminData);
  const [range, setRange] = useState({ from: "", to: "" });
  const { data, isLoading, error } = useQuery({ queryKey: ["growth-admin", range], queryFn: () => load({ data: { from: iso(range.from), to: isoEnd(range.to) } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["growth-admin"] });
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  const o = data.overview;
  return (
    <Tabs defaultValue={section ?? "overview"} className="grid gap-4">
      <div className={section ? "hidden" : "overflow-x-auto"}><TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="campaigns">Campaigns</TabsTrigger><TabsTrigger value="coupons">Coupons & vouchers</TabsTrigger>
        <TabsTrigger value="referrals">Referrals & loyalty</TabsTrigger><TabsTrigger value="wallet">Wallet credits</TabsTrigger><TabsTrigger value="affiliates">Affiliates & payouts</TabsTrigger>
        <TabsTrigger value="fraud">Fraud review{o.fraud_open ? ` (${o.fraud_open})` : ""}</TabsTrigger>
      </TabsList></div>

      <TabsContent value="overview" className="grid gap-4">
        <div className="flex flex-wrap items-end gap-2 text-sm"><div className="grid gap-1"><Label htmlFor="gr-from">From</Label><Input id="gr-from" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div><div className="grid gap-1"><Label htmlFor="gr-to">To</Label><Input id="gr-to" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div></div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Money collected" value={inr(o.collected_paise)} hint="Real paid payments only" /><Stat label="List price of those sales" value={inr(o.gross_sales_paise)} />
          <Stat label="Discounts given" value={inr(o.discount_paise)} hint="Coupons + referral welcome" /><Stat label="Refunded" value={inr(o.refunded_paise)} />
          <Stat label="Wallet credits issued" value={inr(o.credits_issued_paise)} hint="Not revenue" /><Stat label="Wallet credits used" value={inr(o.credits_used_paise)} />
          <Stat label="Coupon uses" value={o.redemptions} hint={`${o.coupons_active} active · ${o.coupons_expired} expired`} /><Stat label="Revenue with a coupon" value={inr(o.promo_revenue_paise)} />
          <Stat label="Referrals" value={`${o.referrals_successful} / ${o.referrals_registered}`} hint="successful / signed up" /><Stat label="Referral rewards" value={inr(o.referral_rewards_paise)} />
          <Stat label="Revenue from referred businesses" value={inr(o.referral_revenue_paise)} /><Stat label="Affiliate commissions due" value={inr(o.commissions_approved_paise)} hint={`${inr(o.commissions_pending_paise)} waiting for review`} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Top campaigns">{o.top_campaigns.length ? <ul className="grid gap-1 text-sm">{o.top_campaigns.map((c) => <li key={c.code} className="flex justify-between border-t border-border py-1"><span>{c.name}</span><span className="text-muted-foreground">{c.redemptions} uses · {inr(c.revenue_paise)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No campaign uses yet.</p>}</SectionCard>
          <SectionCard title="Referral leaderboard">{o.referral_leaders.length ? <ul className="grid gap-1 text-sm">{o.referral_leaders.map((c) => <li key={c.code} className="flex justify-between border-t border-border py-1"><span>{c.name ?? c.code}</span><span className="text-muted-foreground">{c.successful} of {c.total}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No referrals yet.</p>}</SectionCard>
        </div>
      </TabsContent>

      <TabsContent value="campaigns"><Campaigns rows={data.campaigns} onDone={refresh} /></TabsContent>
      <TabsContent value="coupons"><Coupons rows={data.coupons} campaigns={data.campaigns} onDone={refresh} /></TabsContent>
      <TabsContent value="referrals"><Referrals settings={data.settings} rows={data.referrals} onDone={refresh} /></TabsContent>
      <TabsContent value="wallet"><WalletAdmin onDone={refresh} /></TabsContent>
      <TabsContent value="affiliates"><Affiliates affiliates={data.affiliates} commissions={data.commissions} payouts={data.payouts} onDone={refresh} /></TabsContent>
      <TabsContent value="fraud"><Fraud rows={data.fraud} onDone={refresh} /></TabsContent>
    </Tabs>
  );
}

type Campaign = { id: string; code: string; name: string; description: string; purpose: string; audience: string; org_types: string[]; starts_at: string | null; ends_at: string | null; status: string; usage_limit: number | null };
function Campaigns({ rows, onDone }: { rows: Campaign[]; onDone: () => void }) {
  const save = useServerFn(saveCampaign);
  const blank = { name: "", description: "", purpose: "acquisition", audience: "all", start: "", end: "", status: "active", limit: "" };
  const [f, setF] = useState(blank); const [edit, setEdit] = useState<string | null>(null);
  async function submit() {
    try {
      await save({ data: { ...(edit ? { id: edit } : {}), name: f.name, description: f.description, purpose: f.purpose as "acquisition", audience: f.audience as "all", org_types: ["business", "agency", "enterprise"], starts_at: iso(f.start), ends_at: isoEnd(f.end), status: f.status as "active", usage_limit: f.limit ? Number(f.limit) : null } });
      toast.success("Campaign saved"); setF(blank); setEdit(null); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  return (
    <SectionCard title="Campaigns" description="Group coupons under a launch, festival, seasonal, partner or win-back campaign to see what each one brings in.">
      <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
        <Input aria-label="Campaign name" placeholder="Name, e.g. Diwali 2026" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <select aria-label="Purpose" className={sel} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{["launch", "festival", "seasonal", "acquisition", "retention", "agency", "enterprise", "partner", "event", "winback", "other"].map((p) => <option key={p}>{p}</option>)}</select>
        <select aria-label="Audience" className={sel} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="all">Everyone</option><option value="new">New customers</option><option value="existing">Existing customers</option></select>
        <select aria-label="Status" className={sel} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{["draft", "active", "paused", "ended"].map((s) => <option key={s}>{s}</option>)}</select>
        <Input aria-label="Starts" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /><Input aria-label="Ends" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
        <Input aria-label="Usage limit" placeholder="Usage limit (optional)" inputMode="numeric" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value.replace(/\D/g, "") })} />
        <Button variant="hero" disabled={f.name.trim().length < 2} onClick={() => void submit()}><Plus /> {edit ? "Update" : "Add"} campaign</Button>
      </div>
      <table className="mt-4 w-full text-sm"><tbody>{rows.map((c) => (
        <tr key={c.id} className="border-t border-border"><td className="py-1.5 font-medium">{c.name}</td><td className="font-mono text-xs">{c.code}</td><td className="capitalize">{c.purpose}</td><td><StatusBadge value={c.status === "active" ? "active" : "inactive"} label={c.status} /></td>
          <td className="text-xs text-muted-foreground">{c.starts_at ? new Date(c.starts_at).toLocaleDateString("en-IN") : "—"} → {c.ends_at ? new Date(c.ends_at).toLocaleDateString("en-IN") : "—"}</td>
          <td className="text-right"><Button size="sm" variant="ghost" onClick={() => { setEdit(c.id); setF({ name: c.name, description: c.description, purpose: c.purpose, audience: c.audience, start: c.starts_at?.slice(0, 10) ?? "", end: c.ends_at?.slice(0, 10) ?? "", status: c.status, limit: c.usage_limit ? String(c.usage_limit) : "" }); }}>Edit</Button></td></tr>))}</tbody></table>
    </SectionCard>
  );
}

type CouponRow = { id: string; code: string; kind: string; benefit: string; value: number; status: string; used_count: number; total_limit: number | null; expires_at: string | null; campaign_id: string | null; batch_id: string | null; plan_ids: string[]; intervals: number[]; customer_scope: string };
function Coupons({ rows, campaigns, onDone }: { rows: CouponRow[]; campaigns: Campaign[]; onDone: () => void }) {
  const save = useServerFn(saveCoupon); const status = useServerFn(setCouponStatus); const batch = useServerFn(generateCouponBatch); const imp = useServerFn(importCoupons);
  const blank = { code: "", kind: "coupon", benefit: "percent" as Benefit, value: "10", cap: "", min: "", plans: "", interval: "", scope: "any", orgTypes: "business", businesses: "", countries: "", start: "", end: "", total: "", per: "1", recurring: false, stackable: false, campaign: "", rules: "", description: "" };
  const [f, setF] = useState(blank); const [picked, setPicked] = useState<string[]>([]); const [csv, setCsv] = useState(""); const [filter, setFilter] = useState("");
  const [gen, setGen] = useState({ template: "", count: "100", prefix: "" });
  async function submit() {
    try {
      await save({ data: {
        code: f.code, campaign_id: f.campaign || null, kind: f.kind as "coupon", description: f.description, benefit: f.benefit, value: Number(f.value),
        max_discount_paise: f.cap ? Math.round(Number(f.cap) * 100) : null, min_purchase_paise: f.min ? Math.round(Number(f.min) * 100) : 0,
        plan_ids: f.plans.split(",").map((s) => s.trim()).filter(Boolean), intervals: f.interval ? [Number(f.interval) as 1 | 12] : [],
        org_types: f.orgTypes.split(",").map((s) => s.trim()).filter(Boolean) as ("business" | "agency" | "enterprise")[],
        business_ids: f.businesses.split(/[\s,]+/).filter(Boolean), group_ids: [], countries: f.countries.split(",").map((s) => s.trim()).filter(Boolean),
        starts_at: iso(f.start), expires_at: isoEnd(f.end), total_limit: f.total ? Number(f.total) : null, per_business_limit: Math.max(1, Number(f.per) || 1),
        customer_scope: f.scope as "any", recurring: f.recurring, stackable: f.stackable, rules: f.rules.trim() ? f.rules : null, status: "active",
      } });
      toast.success("Code saved"); setF(blank); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }
  const shown = rows.filter((r) => !filter || r.code.includes(filter.toUpperCase()) || r.status === filter);
  return (
    <div className="grid gap-4">
      <SectionCard title="New coupon, voucher or gift code" description="Price discounts (% or ₹) are used at checkout; trial days, free months, wallet credit and AI requests are redeemed from the owner's Plan page. Every rule is checked on the server.">
        <div className="grid gap-2 sm:grid-cols-4">
          <Input aria-label="Code" placeholder="CODE (4–40 letters/numbers)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
          <select aria-label="Type" className={sel} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["coupon", "voucher", "gift", "corporate", "partner", "event"].map((k) => <option key={k}>{k}</option>)}</select>
          <select aria-label="Benefit" className={sel} value={f.benefit} onChange={(e) => setF({ ...f, benefit: e.target.value as Benefit })}>{(Object.keys(BENEFIT_LABELS) as Benefit[]).map((b) => <option key={b} value={b}>{BENEFIT_LABELS[b]}</option>)}</select>
          <Input aria-label="Value" placeholder="Value" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
          {f.benefit === "percent" && <Input aria-label="Maximum discount ₹" placeholder="Max discount ₹ (optional)" inputMode="decimal" value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} />}
          <Input aria-label="Minimum purchase ₹" placeholder="Minimum purchase ₹" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
          <Input aria-label="Plans" placeholder="Plan IDs, comma separated (blank = all)" value={f.plans} onChange={(e) => setF({ ...f, plans: e.target.value })} />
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
        <Button className="mt-3" variant="hero" onClick={() => void submit()}><Gift /> Save code</Button>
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

      <SectionCard title={`All codes (${rows.length})`} actions={<div className="flex flex-wrap gap-2">
        <Input aria-label="Filter" placeholder="Filter" className="h-8 w-36" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button size="sm" variant="glass" disabled={!picked.length} onClick={() => void status({ data: { ids: picked, status: "suspended" } }).then(() => { setPicked([]); onDone(); })}>Suspend</Button>
        <Button size="sm" variant="glass" disabled={!picked.length} onClick={() => void status({ data: { ids: picked, status: "active" } }).then(() => { setPicked([]); onDone(); })}>Activate</Button>
        <Button size="sm" variant="ghost" className="text-destructive" disabled={!picked.length} onClick={() => { if (confirm("Revoke these codes? They can't be used again.")) void status({ data: { ids: picked, status: "revoked" } }).then(() => { setPicked([]); onDone(); }); }}>Revoke</Button>
        <Button size="sm" variant="ghost" onClick={() => downloadCsv("coupons.csv", [["code", "type", "benefit", "value", "status", "used", "limit", "expires"], ...rows.map((r) => [r.code, r.kind, r.benefit, r.value, r.status, r.used_count, r.total_limit ?? "", r.expires_at ?? ""])])}><Download /> Export</Button></div>}>
        <div className="max-h-[480px] overflow-auto"><table className="w-full min-w-[640px] text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th /><th className="py-1">Code</th><th>Benefit</th><th>Used</th><th>Expires</th><th>Status</th></tr></thead>
          <tbody>{shown.slice(0, 500).map((r) => (
            <tr key={r.id} className="border-t border-border"><td><input type="checkbox" aria-label={`Select ${r.code}`} checked={picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} /></td>
              <td className="py-1 font-mono">{r.code}</td><td>{r.benefit === "percent" ? `${r.value}% off` : r.benefit === "fixed" ? `₹${r.value} off` : `${r.value} · ${BENEFIT_LABELS[r.benefit as Benefit]}`}</td>
              <td>{r.used_count}{r.total_limit ? ` / ${r.total_limit}` : ""}</td><td className="text-xs">{r.expires_at ? new Date(r.expires_at).toLocaleDateString("en-IN") : "—"}</td><td><StatusBadge value={r.status === "active" ? "active" : "inactive"} label={r.status} /></td></tr>))}</tbody></table></div>
      </SectionCard>
    </div>
  );
}

type Settings = { referral_enabled: boolean; referrer_reward_paise: number; referee_discount_paise: number; referral_min_payment_paise: number; referral_min_months: number; referral_requires_approval: boolean; referral_credit_days: number; affiliate_default_percent: number; tiers: unknown } | null;
type ReferralRow = { id: string; status: string; reason: string; reward_paise: number; created_at: string; referred_business_id: string; referral_codes: unknown };
function Referrals({ settings, rows, onDone }: { settings: Settings; rows: ReferralRow[]; onDone: () => void }) {
  const save = useServerFn(saveGrowthSettings); const decide = useServerFn(decideReferral);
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
    <div className="grid gap-4">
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
        <table className="w-full text-sm"><tbody>{rows.map((r) => {
          const code = (r.referral_codes as { code?: string } | null)?.code ?? "";
          return (
            <tr key={r.id} className="border-t border-border"><td className="py-1.5 font-mono text-xs">{code}</td><td>Business #{r.referred_business_id}</td><td><StatusBadge value={r.status === "rewarded" ? "active" : r.status === "rejected" || r.status === "reversed" ? "inactive" : "pending"} label={r.status} /></td>
              <td>{r.reward_paise ? inr(r.reward_paise) : ""}</td><td className="text-xs text-muted-foreground">{r.reason}</td>
              <td className="text-right">{r.status === "qualified" && <Button size="sm" variant="glass" onClick={() => void decide({ data: { id: r.id, approve: true, reason: "" } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Approve reward</Button>}
                {(r.status === "registered" || r.status === "qualified") && <Button size="sm" variant="ghost" onClick={() => { const why = prompt("Reason for rejecting?") ?? ""; if (why) void decide({ data: { id: r.id, approve: false, reason: why } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Reject</Button>}</td></tr>);
        })}</tbody></table>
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
        <table className="w-full text-sm"><tbody>{q.data.rows.map((r) => <tr key={r.id} className="border-t border-border"><td className="py-1 text-xs">{new Date(r.created_at).toLocaleString("en-IN")}</td><td className="capitalize">{r.entry_type} · {r.credit_type}</td><td className={r.amount_paise < 0 ? "text-destructive" : ""}>{r.credit_type === "ai" ? `${r.amount_paise} AI requests` : inr(r.amount_paise)}</td><td className="text-xs text-muted-foreground">{r.note}{r.expires_at ? ` · expires ${new Date(r.expires_at).toLocaleDateString("en-IN")}` : ""}</td></tr>)}</tbody></table>
      </div>}
    </SectionCard>
  );
}

type Aff = { id: string; name: string; email: string; code: string; status: string; commission_type: string; commission_value: number; recurring: boolean; payout_note: string };
type Comm = { id: string; affiliate_id: string; amount_paise: number; status: string; created_at: string };
type Payout = { id: string; affiliate_id: string; amount_paise: number; method: string; reference: string; paid_on: string };
function Affiliates({ affiliates, commissions, payouts, onDone }: { affiliates: Aff[]; commissions: Comm[]; payouts: Payout[]; onDone: () => void }) {
  const decide = useServerFn(decideAffiliate); const decideC = useServerFn(decideCommissions); const pay = useServerFn(recordPayout);
  return (
    <div className="grid gap-4">
      {affiliates.map((a) => {
        const mine = commissions.filter((c) => c.affiliate_id === a.id);
        const pending = mine.filter((c) => c.status === "pending"); const approved = mine.filter((c) => c.status === "approved");
        return (
          <SectionCard key={a.id} title={`${a.name} · ${a.code}`} description={`${a.email} · payout details: ${a.payout_note || "not given"}`} actions={<StatusBadge value={a.status === "approved" ? "active" : a.status === "pending" ? "pending" : "inactive"} label={a.status} />}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>Commission: {a.commission_type === "percent" ? `${a.commission_value}%` : `₹${a.commission_value}`}{a.recurring ? " on every payment" : " on the first payment"}</span>
              {a.status !== "approved" && <Button size="sm" variant="glass" onClick={() => void decide({ data: { id: a.id, status: "approved", commissionType: a.commission_type as "percent", commissionValue: a.commission_value, recurring: a.recurring } }).then(onDone).catch((e) => toast.error(errorMessage(e)))}>Approve</Button>}
              {a.status === "approved" && <Button size="sm" variant="ghost" onClick={() => void decide({ data: { id: a.id, status: "suspended", commissionType: a.commission_type as "percent", commissionValue: a.commission_value, recurring: a.recurring } }).then(onDone)}>Suspend</Button>}
              {a.status === "pending" && <Button size="sm" variant="ghost" onClick={() => void decide({ data: { id: a.id, status: "rejected", commissionType: a.commission_type as "percent", commissionValue: a.commission_value, recurring: a.recurring } }).then(onDone)}>Reject</Button>}
              <Button size="sm" variant="ghost" onClick={() => { const v = prompt("Commission (number). Add % for percent, e.g. 15% or 500", a.commission_type === "percent" ? `${a.commission_value}%` : String(a.commission_value)); if (!v) return; const pct = v.trim().endsWith("%"); void decide({ data: { id: a.id, status: a.status as "approved", commissionType: pct ? "percent" : "fixed", commissionValue: Number(v.replace("%", "")), recurring: confirm("Pay commission on every renewal too? (Cancel = first payment only)") } }).then(onDone).catch((e) => toast.error(errorMessage(e))); }}>Change commission</Button>
            </div>
            <p className="mt-2 text-sm">Waiting review: {inr(pending.reduce((s, c) => s + c.amount_paise, 0))} · Approved, unpaid: {inr(approved.reduce((s, c) => s + c.amount_paise, 0))} · Paid: {inr(payouts.filter((p) => p.affiliate_id === a.id).reduce((s, p) => s + p.amount_paise, 0))}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {pending.length > 0 && <Button size="sm" variant="glass" onClick={() => void decideC({ data: { ids: pending.map((c) => c.id), approve: true, note: "" } }).then(onDone)}>Approve {pending.length} commission(s)</Button>}
              {approved.length > 0 && <Button size="sm" variant="hero" onClick={() => { const ref = prompt("Bank/UPI transfer reference for this payout (the money is sent outside the app):"); if (ref) void pay({ data: { affiliateId: a.id, commissionIds: approved.map((c) => c.id), method: "bank_transfer", reference: ref } }).then(() => { toast.success("Payout recorded"); onDone(); }).catch((e) => toast.error(errorMessage(e))); }}>Record payout of {inr(approved.reduce((s, c) => s + c.amount_paise, 0))}</Button>}
            </div>
          </SectionCard>);
      })}
      {!affiliates.length && <p className="text-sm text-muted-foreground">No affiliate applications yet. Partners apply from their account under “Affiliate programme”.</p>}
    </div>
  );
}

type FraudRow = { id: string; kind: string; severity: string; business_id: string | null; details: unknown; resolved: boolean; created_at: string };
function Fraud({ rows, onDone }: { rows: FraudRow[]; onDone: () => void }) {
  const resolve = useServerFn(resolveFraud);
  const LABELS: Record<string, string> = { self_referral: "Tried to refer themselves", coupon_over_limit: "Coupon used beyond its limit", wallet_overspent: "Wallet spent twice at the same time", commission_paid_then_refunded: "Commission already paid, payment then refunded" };
  return (
    <SectionCard title="Fraud & abuse review" description="Automatic checks: self-referral, coupon over-use, double wallet spending and refunded payments after a commission payout.">
      {rows.length ? <ul className="grid gap-1 text-sm">{rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 border-t border-border py-1.5"><AlertTriangle className={`size-4 ${r.severity === "high" ? "text-destructive" : "text-warning"}`} /><span className="font-medium">{LABELS[r.kind] ?? r.kind}</span>
          {r.business_id && <span className="font-mono text-xs text-muted-foreground">#{r.business_id}</span>}<span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString("en-IN")}</span>
          {r.resolved ? <StatusBadge value="active" label="Reviewed" /> : <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void resolve({ data: { id: r.id } }).then(onDone)}>Mark reviewed</Button>}</li>))}</ul>
        : <p className="text-sm text-muted-foreground">Nothing flagged.</p>}
    </SectionCard>
  );
}
