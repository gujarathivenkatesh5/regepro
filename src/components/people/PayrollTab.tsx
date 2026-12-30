import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Plus, Printer, RefreshCw, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { formatMoney } from "@/lib/crm-rules";
import { PAY_TYPES, parsePayLines, periodLabel, periodStart, sumLines, type PayLine, type PayType } from "@/lib/payroll-rules";
import { errorText } from "./usePeopleRefs";

type Item = Tables<"payroll_items">;
type Profile = Tables<"staff_pay_profiles">;
const money = (n: number | string) => formatMoney(Number(n));

function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export function printPayslip(item: Item, businessName: string) {
  const row = (l: string, v: number | string) => `<tr><td>${esc(l)}</td><td style="text-align:right">${esc(money(v))}</td></tr>`;
  const earn = [row("Basic", item.basic), ...parsePayLines(item.allowances).map((a) => row(a.label, a.amount)),
    Number(item.incentives) ? row("Incentives", item.incentives) : "", Number(item.commission) ? row("Commission", item.commission) : "",
    Number(item.overtime_pay) ? row(`Overtime (${item.overtime_hours} h)`, item.overtime_pay) : "",
    Number(item.reimbursements) ? row("Reimbursements", item.reimbursements) : ""].join("");
  const ded = parsePayLines(item.deductions).map((d) => row(d.label, d.amount)).join("") || `<tr><td colspan="2">None</td></tr>`;
  const html = `<!doctype html><html><head><title>Payslip ${esc(item.staff_name)} ${esc(periodLabel(item.period))}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;color:#111}table{width:100%;border-collapse:collapse;margin:8px 0 20px}td,th{border-bottom:1px solid #ddd;padding:6px;font-size:14px}h1{margin:0}small{color:#555}</style></head>
<body><h1>${esc(businessName)}</h1><p>Payslip for <b>${esc(periodLabel(item.period))}</b></p>
<p><b>${esc(item.staff_name)}</b>${item.job_title ? ` · ${esc(item.job_title)}` : ""}${item.employee_code ? ` · ${esc(item.employee_code)}` : ""}<br/>
<small>Days present: ${item.days_present} · Hours worked: ${item.hours_worked} · Overtime: ${item.overtime_hours} h</small></p>
<h3>Earnings</h3><table>${earn}<tr><th style="text-align:left">Gross</th><th style="text-align:right">${esc(money(item.gross))}</th></tr></table>
<h3>Deductions</h3><table>${ded}<tr><th style="text-align:left">Total deductions</th><th style="text-align:right">${esc(money(item.total_deductions))}</th></tr></table>
<h2>Net pay: ${esc(money(item.net))}</h2>${item.note ? `<p><small>${esc(item.note)}</small></p>` : ""}
<p><small>Prepared for records. This payslip does not transfer money.</small></p><script>window.onload=()=>window.print()</script></body></html>`;
  const w = window.open("", "_blank");
  if (!w) { toast.error("Allow pop-ups to print the payslip"); return; }
  w.opener = null;
  w.document.write(html);
  w.document.close();
}

function LinesEditor({ title, lines, onChange }: { title: string; lines: PayLine[]; onChange: (l: PayLine[]) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{title}</Label>
        <Button type="button" size="sm" variant="ghost" disabled={lines.length >= 20} onClick={() => onChange([...lines, { label: "", amount: 0 }])}><Plus className="h-4 w-4" /> Add</Button>
      </div>
      {lines.length === 0 && <p className="text-xs text-muted-foreground">None</p>}
      {lines.map((l, i) => (
        <div key={i} className="flex gap-2">
          <Input aria-label={`${title} name ${i + 1}`} placeholder="Name (e.g. Travel, PF)" maxLength={60} value={l.label}
            onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <Input aria-label={`${title} amount ${i + 1}`} type="number" min={0} step="0.01" className="w-32" value={l.amount}
            onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x)))} />
          <Button type="button" size="icon" variant="ghost" aria-label="Remove" onClick={() => onChange(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
    </div>
  );
}

function PayDetailsDialog({ businessId, staff, profile, onClose }: {
  businessId: string; staff: { id: string; full_name: string }; profile: Profile | undefined; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [payType, setPayType] = useState<PayType>((profile?.pay_type as PayType) ?? "monthly");
  const [base, setBase] = useState(String(profile?.base_amount ?? 0));
  const [allow, setAllow] = useState<PayLine[]>(parsePayLines(profile?.allowances));
  const [ded, setDed] = useState<PayLine[]>(parsePayLines(profile?.deductions));
  const [otRate, setOtRate] = useState(String(profile?.overtime_rate ?? 0));
  const [std, setStd] = useState(String(profile?.standard_hours ?? 8));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPayType((profile?.pay_type as PayType) ?? "monthly");
    setBase(String(profile?.base_amount ?? 0));
    setAllow(parsePayLines(profile?.allowances));
    setDed(parsePayLines(profile?.deductions));
    setOtRate(String(profile?.overtime_rate ?? 0));
    setStd(String(profile?.standard_hours ?? 8));
  }, [staff.id, profile]);

  async function save() {
    setSaving(true);
    const clean = (l: PayLine[]) => l.filter((x) => x.label.trim()).map((x) => ({ label: x.label.trim(), amount: x.amount }));
    const { error } = await supabase.from("staff_pay_profiles").upsert({
      staff_id: staff.id, business_id: businessId, pay_type: payType, base_amount: Math.max(0, Number(base) || 0),
      allowances: clean(allow) as unknown as NonNullable<Json>, deductions: clean(ded) as unknown as NonNullable<Json>,
      overtime_rate: Math.max(0, Number(otRate) || 0), standard_hours: Math.min(24, Math.max(0.5, Number(std) || 8)),
    });
    setSaving(false);
    if (error) { toast.error(errorText(error)); return; }
    toast.success("Pay details saved");
    qc.invalidateQueries({ queryKey: ["pay-profiles", businessId] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pay details — {staff.full_name}</DialogTitle>
          <DialogDescription>Used each month to prepare this person's payslip. Only payroll managers can see this.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SimpleSelect id="pay-type" label="How they are paid" value={payType} onChange={(v) => setPayType(v as PayType)} options={PAY_TYPES} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label htmlFor="pay-base">{payType === "monthly" ? "Monthly salary" : payType === "daily" ? "Pay per day" : "Pay per hour"}</Label>
              <Input id="pay-base" type="number" min={0} step="0.01" value={base} onChange={(e) => setBase(e.target.value)} /></div>
            <div><Label htmlFor="pay-ot">Overtime pay per hour</Label>
              <Input id="pay-ot" type="number" min={0} step="0.01" value={otRate} onChange={(e) => setOtRate(e.target.value)} /></div>
            <div><Label htmlFor="pay-std">Normal hours per day</Label>
              <Input id="pay-std" type="number" min={0.5} max={24} step="0.5" value={std} onChange={(e) => setStd(e.target.value)} /></div>
          </div>
          <LinesEditor title="Monthly allowances" lines={allow} onChange={setAllow} />
          <LinesEditor title="Monthly deductions" lines={ded} onChange={setDed} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItemRow({ item, locked, onSaved, businessName }: { item: Item; locked: boolean; onSaved: () => void; businessName: string }) {
  const [v, setV] = useState({ incentives: String(item.incentives), commission: String(item.commission), reimbursements: String(item.reimbursements), note: item.note });
  useEffect(() => setV({ incentives: String(item.incentives), commission: String(item.commission), reimbursements: String(item.reimbursements), note: item.note }), [item]);
  const dirty = v.incentives !== String(item.incentives) || v.commission !== String(item.commission) || v.reimbursements !== String(item.reimbursements) || v.note !== item.note;
  async function save() {
    const { error } = await supabase.from("payroll_items").update({
      incentives: Math.max(0, Number(v.incentives) || 0), commission: Math.max(0, Number(v.commission) || 0),
      reimbursements: Math.max(0, Number(v.reimbursements) || 0), note: v.note.slice(0, 300),
    }).eq("id", item.id);
    if (error) { toast.error(errorText(error)); return; }
    toast.success(`Saved ${item.staff_name}`);
    onSaved();
  }
  const num = (k: "incentives" | "commission" | "reimbursements") => (
    <Input aria-label={`${k} for ${item.staff_name}`} type="number" min={0} step="0.01" className="h-8 w-24" disabled={locked}
      value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
  );
  return (
    <tr className="border-b border-border/50 align-top">
      <td className="py-2 pr-2"><p className="font-medium">{item.staff_name}</p><p className="text-xs text-muted-foreground">{item.days_present} days · {item.hours_worked} h · OT {item.overtime_hours} h</p></td>
      <td className="py-2 pr-2">{money(Number(item.basic) + sumLines(parsePayLines(item.allowances)))}<p className="text-xs text-muted-foreground">OT {money(item.overtime_pay)}</p></td>
      <td className="py-2 pr-2">{num("incentives")}</td>
      <td className="py-2 pr-2">{num("commission")}</td>
      <td className="py-2 pr-2">{num("reimbursements")}</td>
      <td className="py-2 pr-2">{money(item.total_deductions)}</td>
      <td className="py-2 pr-2 font-semibold">{money(item.net)}</td>
      <td className="py-2">
        <div className="flex gap-1">
          {!locked && dirty && <Button size="sm" onClick={save}>Save</Button>}
          <Button size="icon" variant="ghost" aria-label={`Print payslip for ${item.staff_name}`} onClick={() => printPayslip(item, businessName)}><Printer className="h-4 w-4" /></Button>
        </div>
        {!locked && <Input aria-label={`Note for ${item.staff_name}`} placeholder="Note" className="mt-1 h-8 w-40" maxLength={300} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />}
      </td>
    </tr>
  );
}

/** Owner / payroll-manager screen: pay details per person, then monthly payroll preparation. */
export function PayrollTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; full_name: string } | null>(null);
  const period = periodStart(month);

  const staffQ = useQuery({
    queryKey: ["pay-staff", businessId],
    queryFn: async () => {
      const [b, s] = await Promise.all([
        supabase.from("businesses").select("name").eq("id", businessId).maybeSingle(),
        supabase.from("staff_members").select("id, full_name, job_title, status").eq("business_id", businessId).in("status", ["active", "invited"]).is("deleted_at", null).order("full_name"),
      ]);
      if (b.error) throw b.error;
      if (s.error) throw s.error;
      return { businessName: b.data?.name ?? "", staff: s.data ?? [] };
    },
  });
  const profilesQ = useQuery({
    queryKey: ["pay-profiles", businessId],
    queryFn: async () => {
      const { data, error } = await supabase.from("staff_pay_profiles").select("*").eq("business_id", businessId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const runQ = useQuery({
    queryKey: ["payroll-run", businessId, period],
    enabled: !!period,
    queryFn: async () => {
      const { data: run, error } = await supabase.from("payroll_runs").select("*").eq("business_id", businessId).eq("period", period!).maybeSingle();
      if (error) throw error;
      if (!run) return { run: null, items: [] as Item[] };
      const { data: items, error: e2 } = await supabase.from("payroll_items").select("*").eq("run_id", run.id).order("staff_name");
      if (e2) throw e2;
      return { run, items: items ?? [] };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["payroll-run", businessId, period] });

  async function prepare() {
    if (!period) return;
    setBusy(true);
    const { error } = await supabase.rpc("prepare_payroll_run", { _business_id: businessId, _period: period });
    setBusy(false);
    if (error) { toast.error(errorText(error)); return; }
    toast.success("Payroll prepared from pay details and attendance");
    refresh();
  }
  async function setStatus(status: "draft" | "approved") {
    const run = runQ.data?.run;
    if (!run) return;
    const { error } = await supabase.from("payroll_runs").update({ status }).eq("id", run.id);
    if (error) { toast.error(errorText(error)); return; }
    toast.success(status === "approved" ? "Payroll approved — staff can now see their payslips" : "Payroll reopened for changes");
    refresh();
  }

  const staff = staffQ.data?.staff ?? [];
  const profiles = profilesQ.data ?? [];
  const missing = staff.filter((s) => !profiles.some((p) => p.staff_id === s.id));
  const run = runQ.data?.run ?? null;
  const items = runQ.data?.items ?? [];
  const locked = run?.status === "approved";
  const total = (k: "gross" | "total_deductions" | "net") => items.reduce((s, i) => s + Number(i[k]), 0);

  return (
    <div className="space-y-6">
      <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        Payroll here is preparation only: it works out payslips from pay details and attendance. No money is sent from the app.
      </p>
      <SectionCard title="Monthly payroll" description="Prepare the month, add incentives, commission and reimbursements, then approve."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <div><Label htmlFor="pay-month" className="text-xs">Month</Label><Input id="pay-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 w-40" /></div>
            {!locked && <Button onClick={prepare} disabled={busy || !period}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {run ? "Recalculate" : "Prepare payroll"}</Button>}
            {run && !locked && items.length > 0 && <Button variant="secondary" onClick={() => setStatus("approved")}><CheckCircle2 className="h-4 w-4" /> Approve</Button>}
            {locked && <Button variant="outline" onClick={() => setStatus("draft")}><Undo2 className="h-4 w-4" /> Reopen</Button>}
            {items.length > 0 && <Button variant="ghost" onClick={() => downloadCsv(`payroll-${month}.csv`,
              ["Name", "Code", "Days", "Hours", "Overtime h", "Basic", "Allowances", "Incentives", "Commission", "Overtime pay", "Reimbursements", "Gross", "Deductions", "Net", "Note"],
              items.map((i) => [i.staff_name, i.employee_code, i.days_present, i.hours_worked, i.overtime_hours, i.basic, sumLines(parsePayLines(i.allowances)), i.incentives, i.commission, i.overtime_pay, i.reimbursements, i.gross, i.total_deductions, i.net, i.note]))}>CSV</Button>}
          </div>
        }>
        {staffQ.error || profilesQ.error || runQ.error ? (
          <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
            <span>{errorText(staffQ.error ?? profilesQ.error ?? runQ.error)}</span>
            <Button size="sm" variant="outline" onClick={() => { void staffQ.refetch(); void profilesQ.refetch(); void runQ.refetch(); }}>Retry</Button>
          </div>
        ) : runQ.isLoading ? <div className="h-24 animate-pulse rounded-xl bg-muted" /> : !run ? (
          <p className="text-sm text-muted-foreground">No payroll for {period ? periodLabel(period) : "this month"} yet. Set pay details below, then press “Prepare payroll”.</p>
        ) : (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Stat label="Status" value={<Badge variant={locked ? "default" : "secondary"}>{locked ? "Approved" : "Draft"}</Badge>} />
              <Stat label="Gross" value={money(total("gross"))} />
              <Stat label="Deductions" value={money(total("total_deductions"))} />
              <Stat label="Net to pay" value={money(total("net"))} hint={`${items.length} payslips`} />
            </div>
            {items.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has pay details yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm tabular-nums">
                  <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2">Person</th><th>Basic + allowances</th><th>Incentives</th><th>Commission</th><th>Reimbursements</th><th>Deductions</th><th>Net</th><th />
                  </tr></thead>
                  <tbody>{items.map((i) => <ItemRow key={i.id} item={i} locked={locked} onSaved={refresh} businessName={staffQ.data?.businessName ?? ""} />)}</tbody>
                </table>
              </div>
            )}
          </>
        )}
      </SectionCard>

      <SectionCard title="Pay details" description="Salary, allowances, deductions and overtime rate for each person.">
        {missing.length > 0 && <p className="mb-3 text-sm text-muted-foreground">{missing.length} {missing.length === 1 ? "person has" : "people have"} no pay details and will be left out of payroll.</p>}
        {staff.length === 0 ? <p className="text-sm text-muted-foreground">Add staff first.</p> : (
          <ul className="divide-y divide-border/50">
            {staff.map((s) => {
              const p = profiles.find((x) => x.staff_id === s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div><p className="font-medium">{s.full_name}</p><p className="text-xs text-muted-foreground">
                    {p ? `${PAY_TYPES.find((t) => t.value === p.pay_type)?.label}: ${money(p.base_amount)} · allowances ${money(sumLines(parsePayLines(p.allowances)))} · deductions ${money(sumLines(parsePayLines(p.deductions)))}` : "No pay details yet"}
                  </p></div>
                  <Button size="sm" variant="outline" onClick={() => setEditing(s)}>{p ? "Edit" : "Set pay"}</Button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {editing && <PayDetailsDialog businessId={businessId} staff={editing} profile={profiles.find((p) => p.staff_id === editing.id)} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Staff "My payslips": only approved months, read through the database rule. */
export function MyPayslipsTab({ staffId, businessName }: { staffId: string; businessName: string }) {
  const q = useQuery({
    queryKey: ["my-payslips", staffId],
    queryFn: async () => {
      const { data, error } = await supabase.from("payroll_items").select("*").eq("staff_id", staffId).order("period", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <SectionCard title="My payslips" description="Payslips appear here once your manager approves the month.">
      {q.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>{errorText(q.error)}</span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      ) : q.isLoading ? <div className="h-20 animate-pulse rounded-xl bg-muted" /> : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No payslips yet.</p>
      ) : (
        <ul className="divide-y divide-border/50">
          {(q.data ?? []).map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 py-2">
              <div><p className="font-medium">{periodLabel(i.period)}</p><p className="text-xs text-muted-foreground">Gross {money(i.gross)} · Deductions {money(i.total_deductions)}</p></div>
              <div className="flex items-center gap-2"><span className="font-semibold">{money(i.net)}</span>
                <Button size="sm" variant="outline" onClick={() => printPayslip(i, businessName)}><Printer className="h-4 w-4" /> Payslip</Button></div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
