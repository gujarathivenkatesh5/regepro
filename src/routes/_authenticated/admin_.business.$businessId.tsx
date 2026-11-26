import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, CalendarPlus, Loader2, Plus, RotateCcw, Trash2, XCircle } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { BusinessIdentifiers } from "@/components/ids/BusinessIdentifiers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { PlanEditor } from "@/components/plans/PlansAdminPanel";
import { errorMessage } from "@/lib/db";
import { formatInr } from "@/lib/billing-rules";
import { FEATURE_KEYS, LIMIT_KEYS, meter, newPlanId } from "@/lib/entitlements";
import { assignBusinessPlan, businessPlanAdmin, saveBusinessOverride } from "@/lib/plans-admin.functions";

export const Route = createFileRoute("/_authenticated/admin_/business/$businessId")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Business control — Business Growth OS Admin" },
      { name: "description", content: "Plan, custom plan, limits, features, usage, payments, staff and activity for one business." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Business control — Business Growth OS Admin" },
      { property: "og:description", content: "Plan, custom plan, limits, features, usage, payments, staff and activity for one business." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BusinessControlPage,
});

type Ent = { features: Record<string, boolean>; limits: Record<string, number | null>; usage: Record<string, number>; plan_name: string; expires_at: string | null };
const toIso = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : null);

function BusinessControlPage() {
  const { businessId } = Route.useParams();
  const qc = useQueryClient();
  const get = useServerFn(businessPlanAdmin); const assign = useServerFn(assignBusinessPlan); const saveOv = useServerFn(saveBusinessOverride);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-business", businessId], queryFn: () => get({ data: { businessId } }) });
  const [pick, setPick] = useState<{ planId: string; until: string; interval: "month" | "year" | "custom" | "none"; price: string } | null>(null);
  const [ov, setOv] = useState({ kind: "limit" as "limit" | "feature", key: "staff", value: "", unlimited: false, enabled: true, until: "", reason: "" });
  const [customOpen, setCustomOpen] = useState(false);
  const reload = () => { void qc.invalidateQueries({ queryKey: ["admin-business", businessId] }); };
  async function run(fn: () => Promise<unknown>, ok: string) { try { await fn(); toast.success(ok); reload(); } catch (e) { toast.error(errorMessage(e)); } }
  if (isLoading) return <div className="min-h-screen"><AppHeader /><main className="mx-auto max-w-6xl px-4 py-8"><Loader2 className="animate-spin" /></main></div>;
  if (error || !data) return <div className="min-h-screen"><AppHeader /><main className="mx-auto max-w-6xl px-4 py-8"><p className="text-destructive">{errorMessage(error)}</p></main></div>;
  const b = data.business; const a = data.assignment; const ent = data.entitlements as unknown as Ent | null;
  const cur = pick ?? { planId: a?.plan_id ?? "trial", until: a?.expires_at ? a.expires_at.slice(0, 10) : "", interval: (a?.billing_interval ?? "month") as "month", price: a?.custom_price == null ? "" : String(a.custom_price) };
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-8">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Admin dashboard</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="text-3xl font-bold">{b.name || "Unnamed business"}</h1>
            <BusinessIdentifiers id={b.id} bid={b.bid} compact /><p className="font-mono text-sm text-muted-foreground">{[b.city, b.state].filter(Boolean).join(", ") || "—"} · {b.phone || "no phone"} · {b.business_email || "no email"}</p></div>
          <div className="flex flex-wrap gap-2"><StatusBadge value={b.account_status === "active" ? "active" : "pending"} label={b.account_status} /><StatusBadge value="pending" label={`Subscription: ${b.subscription_status}`} /></div>
        </div>
        <p className="text-xs text-muted-foreground">Suspend or reactivate from Admin → Businesses; View-As from Admin → Directory & View-As. Suspension keeps all data.</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Plan in force" value={ent?.plan_name ?? a?.plan_id ?? "trial"} hint={a?.expires_at ? `Ends ${new Date(a.expires_at).toLocaleDateString("en-IN")}` : "No end date"} />
          <Stat label="Paid until" value={b.paid_until ? new Date(b.paid_until).toLocaleDateString("en-IN") : "—"} />
          <Stat label="Staff (active)" value={`${data.staff.filter((s) => s.status !== "revoked").length}${ent?.limits["staff"] != null ? ` / ${ent.limits["staff"]}` : ""}`} />
          <Stat label="Payments" value={formatInr(data.payments.filter((p) => p.status === "paid").reduce((s, p) => s + p.amount_paise, 0))} />
        </div>

        <SectionCard title="Plan" description="Assign a standard or custom plan, set its end date, or extend, renew or cancel it. Every change is kept in the history below."
          actions={<Button size="sm" variant="glass" onClick={() => setCustomOpen(true)}><Plus /> Custom plan for this business</Button>}>
          <div className="grid gap-3 sm:grid-cols-5 sm:items-end">
            <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="bp-plan">Plan</Label>
              <select id="bp-plan" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={cur.planId} onChange={(e) => setPick({ ...cur, planId: e.target.value })}>
                {data.plans.filter((p) => p.status !== "archived" || p.id === a?.plan_id).map((p) => <option key={p.id} value={p.id}>{p.name}{p.is_custom ? " (custom)" : ""}{p.status !== "active" ? ` — ${p.status}` : ""}</option>)}</select></div>
            <div className="grid gap-1.5"><Label htmlFor="bp-until">Ends on (optional)</Label><Input id="bp-until" type="date" value={cur.until} onChange={(e) => setPick({ ...cur, until: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="bp-int">Billing</Label>
              <select id="bp-int" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={cur.interval} onChange={(e) => setPick({ ...cur, interval: e.target.value as "month" })}>
                <option value="month">Monthly</option><option value="year">Yearly</option><option value="custom">Custom period</option><option value="none">Not billed</option></select></div>
            <div className="grid gap-1.5"><Label htmlFor="bp-price">Agreed price (₹, optional)</Label><Input id="bp-price" inputMode="decimal" value={cur.price} onChange={(e) => setPick({ ...cur, price: e.target.value })} /></div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="hero" onClick={() => void run(() => assign({ data: { businessId, action: "assign", planId: cur.planId, expiresAt: toIso(cur.until), billingInterval: cur.interval, customPrice: cur.price.trim() ? Number(cur.price) : null } }), "Plan assigned").then(() => setPick(null))}>Save plan</Button>
            {a && <Button variant="glass" onClick={() => void run(() => assign({ data: { businessId, action: "extend", months: 1 } }), "Extended by 1 month")}><CalendarPlus /> +1 month</Button>}
            {a && <Button variant="glass" onClick={() => void run(() => assign({ data: { businessId, action: "extend", months: 12 } }), "Extended by 12 months")}><CalendarPlus /> +12 months</Button>}
            {a && <Button variant="glass" onClick={() => void run(() => assign({ data: { businessId, action: "renew" } }), "Renewed from today")}><RotateCcw /> Renew from today</Button>}
            {a && <Button variant="ghost" className="text-destructive" onClick={() => { if (confirm("Cancel this plan now? The business falls back to the trial plan; nothing is deleted.")) void run(() => assign({ data: { businessId, action: "cancel" } }), "Plan cancelled"); }}><XCircle /> Cancel plan</Button>}
          </div>
        </SectionCard>

        {ent && (
          <SectionCard title="Usage & access" description="What this business can use right now, after overrides and plan.">
            <div className="grid gap-3 sm:grid-cols-2">{LIMIT_KEYS.filter((l) => l.key in ent.usage).map((l) => {
              const m = meter(ent.usage[l.key] ?? 0, ent.limits[l.key] ?? null);
              return <div key={l.key} className="grid gap-1 text-sm"><div className="flex justify-between"><span>{l.label}</span><span className="text-muted-foreground">{m.label}</span></div>{m.limit !== null && <Progress value={m.percent} />}</div>;
            })}</div>
            <div className="mt-3 flex flex-wrap gap-2">{FEATURE_KEYS.map((f) => <StatusBadge key={f.key} value={ent.features[f.key] ? "active" : "inactive"} label={f.label} />)}</div>
          </SectionCard>
        )}

        <SectionCard title="Limits for this business" description="Raise or lower one limit, optionally until a date. Lowering a limit never removes existing staff or data. Feature, AI and integration switches are changed in Access Control."
          actions={<Button size="sm" variant="glass" asChild><Link to="/admin" search={{ tab: "access", business: businessId }}>Open in Access Control</Link></Button>}>
          <div className="grid gap-2 sm:grid-cols-6 sm:items-end">
            <select aria-label="Override type" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={ov.kind} onChange={(e) => setOv({ ...ov, kind: e.target.value as "limit", key: e.target.value === "limit" ? "staff" : "ai" })}><option value="limit">Limit</option></select>
            <select aria-label="Which" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={ov.key} onChange={(e) => setOv({ ...ov, key: e.target.value })}>
              {(ov.kind === "limit" ? LIMIT_KEYS : FEATURE_KEYS).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
            {ov.kind === "limit" ? (
              <div className="flex items-center gap-2"><Input aria-label="New limit" inputMode="numeric" disabled={ov.unlimited} value={ov.value} onChange={(e) => setOv({ ...ov, value: e.target.value })} />
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={ov.unlimited} onChange={(e) => setOv({ ...ov, unlimited: e.target.checked })} />∞</label></div>
            ) : (
              <select aria-label="On or off" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={ov.enabled ? "on" : "off"} onChange={(e) => setOv({ ...ov, enabled: e.target.value === "on" })}><option value="on">On</option><option value="off">Off</option></select>
            )}
            <Input aria-label="Until (optional)" type="date" value={ov.until} onChange={(e) => setOv({ ...ov, until: e.target.value })} />
            <Input aria-label="Reason" placeholder="Reason" maxLength={300} value={ov.reason} onChange={(e) => setOv({ ...ov, reason: e.target.value })} />
            <Button variant="hero" onClick={() => void run(() => saveOv({ data: { businessId, kind: ov.kind, key: ov.key, valueInt: ov.kind === "limit" && !ov.unlimited && ov.value.trim() ? Math.max(0, Math.floor(Number(ov.value))) : null, unlimited: ov.kind === "limit" && ov.unlimited, enabled: ov.kind === "feature" ? ov.enabled : null, reason: ov.reason, expiresAt: toIso(ov.until) } }), "Override saved")}>Save</Button>
          </div>
          {data.overrides.length > 0 && <table className="mt-3 w-full text-sm"><tbody>{data.overrides.map((o) => {
            const expired = o.expires_at && Date.parse(o.expires_at) <= Date.now();
            return (
              <tr key={o.id} className="border-t border-border"><td className="py-1.5">{o.kind === "limit" ? LIMIT_KEYS.find((l) => l.key === o.key)?.label : FEATURE_KEYS.find((f) => f.key === o.key)?.label ?? o.key}</td>
                <td>{o.kind === "limit" ? (o.unlimited ? "Unlimited" : o.value_int) : o.enabled ? "On" : "Off"}</td>
                <td className="text-xs text-muted-foreground">{o.expires_at ? `${expired ? "Ended" : "Until"} ${new Date(o.expires_at).toLocaleDateString("en-IN")}` : "No end"}{o.reason ? ` · ${o.reason}` : ""}</td>
                <td className="text-right"><Button size="icon" variant="ghost" aria-label="Remove override" onClick={() => void run(() => saveOv({ data: { businessId, kind: o.kind as "limit", key: o.key, remove: true } }), "Override removed")}><Trash2 /></Button></td></tr>);
          })}</tbody></table>}
        </SectionCard>

        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard title="Subscription history">
            {data.history.length ? <ul className="grid gap-1 text-sm">{data.history.map((h) => <li key={h.id} className="flex justify-between gap-2"><span>{h.action}{h.plan_id ? ` · ${h.plan_id}` : ""}</span><span className="text-muted-foreground">{new Date(h.created_at).toLocaleString("en-IN")}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No changes yet.</p>}
          </SectionCard>
          <SectionCard title="Payments">
            {data.payments.length ? <ul className="grid gap-1 text-sm">{data.payments.map((p) => <li key={p.id} className="flex justify-between gap-2"><span>{new Date(p.created_at).toLocaleDateString("en-IN")} · {p.plan_id} · {p.months}m</span><span>{formatInr(p.amount_paise)} <StatusBadge value={p.status === "paid" ? "active" : "pending"} label={p.status} /></span></li>)}</ul> : <p className="text-sm text-muted-foreground">No payments.</p>}
          </SectionCard>
          <SectionCard title="Staff">
            {data.staff.length ? <ul className="grid gap-1 text-sm">{data.staff.map((s) => <li key={s.id} className="flex justify-between"><span>{s.full_name}</span><StatusBadge value={s.status === "active" ? "active" : "inactive"} label={s.status} /></li>)}</ul> : <p className="text-sm text-muted-foreground">No staff.</p>}
          </SectionCard>
          <SectionCard title="Recent activity">
            {data.activity.length ? <ul className="grid gap-1 text-sm">{data.activity.map((x) => <li key={x.id} className="flex justify-between gap-2"><span>{x.action}</span><span className="text-muted-foreground">{new Date(x.created_at).toLocaleString("en-IN")}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No activity.</p>}
          </SectionCard>
        </div>
        {customOpen && <PlanEditor isNew customBusinessId={businessId} onClose={() => setCustomOpen(false)} onSaved={reload}
          initial={{ id: newPlanId(`c_${businessId}`), name: `${b.name || "Business"} custom`, description: "", position: 100, monthly_price: null, annual_price: null, trial_days: 0, status: "active", features: null,
            max_staff: null, max_branches: null, max_departments: null, max_ai_drafts_month: null, max_ai_requests_month: null, max_bookings_month: null, max_quotations_month: null, max_storage_mb: null }} />}
      </main>
    </div>
  );
}
