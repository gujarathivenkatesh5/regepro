import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionCard } from "@/components/manage/shared";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { commissionRulesData, deleteCommissionRule, saveCommissionRule, saveHoldDays } from "@/lib/commission-rules.functions";

const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
type Data = Awaited<ReturnType<typeof commissionRulesData>>;
type Rule = Data["rules"][number];
const blank = { id: null as string | null, planId: "", affiliateId: "", commissionType: "percent" as "percent" | "fixed", percent: "10", fixedInr: "0",
  recurring: false, recurringPayments: "", minInr: "0", holdDays: "", startsOn: "", endsOn: "", active: true, note: "" };
const fromRule = (r: Rule) => ({ id: r.id, planId: r.plan_id ?? "", affiliateId: r.affiliate_id ?? "", commissionType: r.commission_type as "percent" | "fixed",
  percent: String(r.percent), fixedInr: String(r.fixed_paise / 100), recurring: r.recurring, recurringPayments: r.recurring_payments ? String(r.recurring_payments) : "",
  minInr: String(r.min_payment_paise / 100), holdDays: r.hold_days == null ? "" : String(r.hold_days), startsOn: r.starts_on ?? "", endsOn: r.ends_on ?? "", active: r.active, note: r.note });

export function CommissionRules() {
  const qc = useQueryClient();
  const load = useServerFn(commissionRulesData); const save = useServerFn(saveCommissionRule); const del = useServerFn(deleteCommissionRule); const saveHold = useServerFn(saveHoldDays);
  const { data, isLoading, error } = useQuery({ queryKey: ["commission-rules"], queryFn: () => load() });
  const [f, setF] = useState(blank);
  const [hold, setHold] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["commission-rules"] });
  const m = useMutation({
    mutationFn: (v: typeof blank) => save({ data: {
      id: v.id, planId: v.planId || null, affiliateId: v.affiliateId || null, commissionType: v.commissionType, percent: Number(v.percent) || 0,
      fixedPaise: Math.round((Number(v.fixedInr) || 0) * 100), recurring: v.recurring, recurringPayments: v.recurringPayments ? Number(v.recurringPayments) : null,
      minPaymentPaise: Math.round((Number(v.minInr) || 0) * 100), holdDays: v.holdDays === "" ? null : Number(v.holdDays),
      startsOn: v.startsOn || null, endsOn: v.endsOn || null, active: v.active, note: v.note } }),
    onSuccess: () => { toast.success("Commission rule saved"); setF(blank); return refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const d = useMutation({ mutationFn: (id: string) => del({ data: { id } }), onSuccess: () => { toast.success("Commission rule deleted"); return refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  const h = useMutation({ mutationFn: (days: number) => saveHold({ data: { days } }), onSuccess: () => { toast.success("Holding period saved"); return refresh(); }, onError: (e) => toast.error(errorMessage(e)) });
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error || !data) return <p className="text-destructive">{errorMessage(error)}</p>;
  const planName = (id: string | null) => (id ? data.plans.find((p) => p.id === id)?.name ?? id : "All plans");
  const affName = (id: string | null) => (id ? data.affiliates.find((a) => a.id === id)?.name ?? "Affiliate" : "All affiliates");
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return <div className="grid gap-4">
    <SectionCard title="Holding period" description="New commissions wait this many days, then are approved automatically every night if the payment is still paid and not fully refunded. A rule can set its own days.">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); h.mutate(Number(hold ?? data.holdDays)); }}>
        <div className="grid gap-1.5"><Label htmlFor="hold-d">Default holding days</Label><Input id="hold-d" type="number" min={0} max={365} className="w-32" value={hold ?? String(data.holdDays)} onChange={(e) => setHold(e.target.value)} /></div>
        <Button type="submit" variant="hero" disabled={h.isPending}>Save</Button>
      </form>
    </SectionCard>
    <SectionCard title={f.id ? "Edit commission rule" : "Add commission rule"} description="The most specific active rule wins: affiliate + plan, then affiliate, then plan, then all. Without any rule, each affiliate's own commission is used. Changes apply to future payments only.">
      <form className="grid gap-3 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate(f); }}>
        <div className="grid gap-1.5"><Label htmlFor="cr-plan">Plan</Label><select id="cr-plan" className={sel} value={f.planId} onChange={set("planId")}><option value="">All plans</option>{data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="grid gap-1.5"><Label htmlFor="cr-aff">Affiliate</Label><select id="cr-aff" className={sel} value={f.affiliateId} onChange={set("affiliateId")}><option value="">All affiliates</option>{data.affiliates.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        <div className="grid gap-1.5"><Label htmlFor="cr-type">Commission type</Label><select id="cr-type" className={sel} value={f.commissionType} onChange={set("commissionType")}><option value="percent">Percentage of payment</option><option value="fixed">Fixed amount</option></select></div>
        {f.commissionType === "percent"
          ? <div className="grid gap-1.5"><Label htmlFor="cr-pct">Percentage</Label><Input id="cr-pct" type="number" min={0} max={100} step="0.01" required value={f.percent} onChange={set("percent")} /></div>
          : <div className="grid gap-1.5"><Label htmlFor="cr-fix">Fixed amount (₹)</Label><Input id="cr-fix" type="number" min={0} step="1" required value={f.fixedInr} onChange={set("fixedInr")} /></div>}
        <div className="grid gap-1.5"><Label htmlFor="cr-min">Minimum payment (₹)</Label><Input id="cr-min" type="number" min={0} value={f.minInr} onChange={set("minInr")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="cr-hold">Holding days (blank = default)</Label><Input id="cr-hold" type="number" min={0} max={365} value={f.holdDays} onChange={set("holdDays")} /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.recurring} onChange={(e) => setF({ ...f, recurring: e.target.checked })} />Pay on every renewal</label>
        {f.recurring && <div className="grid gap-1.5"><Label htmlFor="cr-rp">Number of payments (blank = no limit)</Label><Input id="cr-rp" type="number" min={1} max={120} value={f.recurringPayments} onChange={set("recurringPayments")} /></div>}
        <div className="grid gap-1.5"><Label htmlFor="cr-s">Starts on</Label><Input id="cr-s" type="date" value={f.startsOn} onChange={set("startsOn")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="cr-e">Ends on</Label><Input id="cr-e" type="date" value={f.endsOn} onChange={set("endsOn")} /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label>
        <div className="grid gap-1.5 md:col-span-3"><Label htmlFor="cr-n">Note</Label><Input id="cr-n" maxLength={300} value={f.note} onChange={set("note")} /></div>
        <div className="flex gap-2 md:col-span-3"><Button type="submit" variant="hero" disabled={m.isPending}>{m.isPending && <Loader2 className="animate-spin" />}{f.id ? "Save changes" : "Add rule"}</Button>
          {f.id && <Button type="button" variant="ghost" onClick={() => setF(blank)}>Cancel</Button>}</div>
      </form>
    </SectionCard>
    <SectionCard title="Commission rules">
      {data.rules.length === 0 ? <p className="text-sm text-muted-foreground">No rules yet — each affiliate's own commission is used.</p>
        : <ul className="grid gap-1 text-sm">{data.rules.map((r) => <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border py-1.5">
          <span className="min-w-0">{planName(r.plan_id)} · {affName(r.affiliate_id)} · <span className="font-medium">{r.commission_type === "percent" ? `${r.percent}%` : formatInr(r.fixed_paise)}</span>
            {r.recurring ? ` · every renewal${r.recurring_payments ? ` (${r.recurring_payments} payments)` : ""}` : " · first payment"}
            {r.min_payment_paise ? ` · min ${formatInr(r.min_payment_paise)}` : ""}{r.hold_days != null ? ` · hold ${r.hold_days} days` : ""}
            {r.starts_on || r.ends_on ? ` · ${r.starts_on ?? "…"} to ${r.ends_on ?? "…"}` : ""}{r.active ? "" : " · off"}</span>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => setF(fromRule(r))}>Edit</Button>
            <Button size="sm" variant="ghost" disabled={m.isPending} onClick={() => m.mutate({ ...fromRule(r), active: !r.active })}>{r.active ? "Pause" : "Activate"}</Button>
            <Button size="sm" variant="ghost" className="text-destructive" disabled={d.isPending} onClick={() => { if (window.confirm("Delete this commission rule? Past commissions are preserved.")) d.mutate(r.id); }}>Delete</Button>
          </div></li>)}</ul>}
    </SectionCard>
  </div>;
}
