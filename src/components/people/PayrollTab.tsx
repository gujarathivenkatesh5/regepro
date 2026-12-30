import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Eye, Loader2, Plus, Printer, RefreshCw, Save, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { useBusinessLocale, type BusinessLocaleInfo } from "@/components/ops/common";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import { MAX_PAY_LINES, PAY_TYPES, parsePayLines, payslipTotals, periodLabel, periodStart, sumLines, type PayLine, type PayType } from "@/lib/payroll-rules";
import { errorText } from "./usePeopleRefs";

type Item = Tables<"payroll_items">;
type Profile = Tables<"staff_pay_profiles">;
type AdvanceRow = Pick<Tables<"staff_advances">, "id" | "staff_id" | "kind" | "amount" | "recovered" | "monthly_deduction" | "status" | "note">;
type ExpenseRow = Pick<Tables<"expenses">, "id" | "staff_id" | "amount" | "paid_by" | "status" | "expense_date" | "category" | "description">;
type RowDraft = { incentives: string; commission: string; reimbursements: string; note: string };
type AdvanceHint = { suggestedDeduction: number; remainingBalance: number; count: number };
type ExpenseHint = { totalAmount: number; count: number };
type MoneyFmt = (n: number | string) => string;

function resolveMoneyFormatter(
  localeOrFormat?: Pick<BusinessLocaleInfo, "format"> | ((n: number | string) => string),
): MoneyFmt {
  if (typeof localeOrFormat === "function") return localeOrFormat;
  if (localeOrFormat?.format) return (n) => localeOrFormat.format(Number(n) || 0);
  return (n) => formatMoney(Number(n) || 0);
}

function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

function renderPayslipBodyHtml(item: Item, businessName: string, fmt: MoneyFmt): string {
  const row = (l: string, v: number | string) => `<tr><td>${esc(l)}</td><td style="text-align:right">${esc(fmt(v))}</td></tr>`;
  const earn = [row("Basic", item.basic), ...parsePayLines(item.allowances).map((a) => row(a.label, a.amount)),
    Number(item.incentives) ? row("Incentives", item.incentives) : "", Number(item.commission) ? row("Commission", item.commission) : "",
    Number(item.overtime_pay) ? row(`Overtime (${item.overtime_hours} h)`, item.overtime_pay) : "",
    Number(item.reimbursements) ? row("Reimbursements", item.reimbursements) : ""].join("");
  const ded = parsePayLines(item.deductions).map((d) => row(d.label, d.amount)).join("") || `<tr><td colspan="2">None</td></tr>`;
  return `<section class="payslip">
<h1>${esc(businessName)}</h1><p>Payslip for <b>${esc(periodLabel(item.period))}</b></p>
<p><b>${esc(item.staff_name)}</b>${item.job_title ? ` · ${esc(item.job_title)}` : ""}${item.employee_code ? ` · ${esc(item.employee_code)}` : ""}<br/>
<small>Days present: ${item.days_present} · Hours worked: ${item.hours_worked} · Overtime: ${item.overtime_hours} h</small></p>
<h3>Earnings</h3><table>${earn}<tr><th style="text-align:left">Gross</th><th style="text-align:right">${esc(fmt(item.gross))}</th></tr></table>
<h3>Deductions</h3><table>${ded}<tr><th style="text-align:left">Total deductions</th><th style="text-align:right">${esc(fmt(item.total_deductions))}</th></tr></table>
<h2>Net pay: ${esc(fmt(item.net))}</h2>${item.note ? `<p><small>${esc(item.note)}</small></p>` : ""}
<p><small>Prepared for records. This payslip does not transfer money.</small></p>
</section>`;
}

function openPrintDocument(title: string, bodyHtml: string) {
  const html = `<!doctype html><html><head><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:32px auto;color:#111}table{width:100%;border-collapse:collapse;margin:8px 0 20px}td,th{border-bottom:1px solid #ddd;padding:6px;font-size:14px}h1{margin:0}small{color:#555}.payslip{page-break-after:always;padding-bottom:24px}.payslip:last-child{page-break-after:auto}@media print{.payslip{margin-bottom:0}}</style></head>
<body>${bodyHtml}<script>window.onload=()=>window.print()</script></body></html>`;
  const w = window.open("", "_blank");
  if (!w) { toast.error("Allow pop-ups to print the payslip"); return; }
  w.opener = null;
  w.document.write(html);
  w.document.close();
}

export function printPayslip(
  item: Item,
  businessName: string,
  localeOrFormat?: Pick<BusinessLocaleInfo, "format"> | ((n: number | string) => string),
) {
  const fmt = resolveMoneyFormatter(localeOrFormat);
  openPrintDocument(`Payslip ${item.staff_name} ${periodLabel(item.period)}`, renderPayslipBodyHtml(item, businessName, fmt));
}

export function printAllPayslips(
  items: Item[],
  businessName: string,
  localeOrFormat?: Pick<BusinessLocaleInfo, "format"> | ((n: number | string) => string),
) {
  if (items.length === 0) return;
  const fmt = resolveMoneyFormatter(localeOrFormat);
  const firstPeriod = items[0]?.period ?? "";
  const title = firstPeriod ? `Payslips ${periodLabel(firstPeriod)}` : "Payslips";
  openPrintDocument(title, items.map((item) => renderPayslipBodyHtml(item, businessName, fmt)).join(""));
}

function PayslipPreviewDialog({
  item,
  businessName,
  fmt,
  unsaved = false,
  onClose,
}: {
  item: Item | null;
  businessName: string;
  fmt: MoneyFmt;
  unsaved?: boolean;
  onClose: () => void;
}) {
  if (!item) return null;
  const allowances = parsePayLines(item.allowances);
  const deductions = parsePayLines(item.deductions);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Payslip preview — {item.staff_name}
            {unsaved && <Badge variant="warning">Unsaved preview</Badge>}
          </DialogTitle>
          <DialogDescription>
            {businessName || "Business"} · {periodLabel(item.period)}
            {item.job_title ? ` · ${item.job_title}` : ""}
            {item.employee_code ? ` · ${item.employee_code}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm tabular-nums">
          <div className="flex flex-wrap gap-3 rounded-xl border border-border bg-surface-alt/50 px-3 py-2 text-xs text-muted-foreground">
            <span>Days present: <strong className="text-foreground">{item.days_present}</strong></span>
            <span>Hours worked: <strong className="text-foreground">{item.hours_worked}</strong></span>
            <span>Overtime: <strong className="text-foreground">{item.overtime_hours} h</strong></span>
          </div>

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Earnings</h4>
            <div className="divide-y divide-border/60 rounded-xl border border-border">
              <div className="flex justify-between px-3 py-2"><span>Basic</span><span>{fmt(item.basic)}</span></div>
              {allowances.map((a, idx) => (
                <div key={`${a.label}-${idx}`} className="flex justify-between px-3 py-2"><span>{a.label}</span><span>{fmt(a.amount)}</span></div>
              ))}
              {Number(item.incentives) > 0 && <div className="flex justify-between px-3 py-2"><span>Incentives</span><span>{fmt(item.incentives)}</span></div>}
              {Number(item.commission) > 0 && <div className="flex justify-between px-3 py-2"><span>Commission</span><span>{fmt(item.commission)}</span></div>}
              {Number(item.overtime_pay) > 0 && <div className="flex justify-between px-3 py-2"><span>Overtime ({item.overtime_hours} h)</span><span>{fmt(item.overtime_pay)}</span></div>}
              {Number(item.reimbursements) > 0 && <div className="flex justify-between px-3 py-2"><span>Reimbursements</span><span>{fmt(item.reimbursements)}</span></div>}
              <div className="flex justify-between bg-surface-alt/40 px-3 py-2 font-semibold"><span>Gross earnings</span><span>{fmt(item.gross)}</span></div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Deductions</h4>
            <div className="divide-y divide-border/60 rounded-xl border border-border">
              {deductions.length === 0 ? (
                <div className="px-3 py-2 text-muted-foreground">None</div>
              ) : deductions.map((d, idx) => (
                <div key={`${d.label}-${idx}`} className="flex justify-between px-3 py-2"><span>{d.label}</span><span>{fmt(d.amount)}</span></div>
              ))}
              <div className="flex justify-between bg-surface-alt/40 px-3 py-2 font-semibold"><span>Total deductions</span><span>{fmt(item.total_deductions)}</span></div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/10 px-4 py-3">
            <span className="font-semibold">Net pay</span>
            <span className="text-lg font-bold">{fmt(item.net)}</span>
          </div>

          {item.note && <p className="text-xs text-muted-foreground">Note: {item.note}</p>}
          <p className="text-xs text-muted-foreground">Prepared for records. This payslip does not transfer money.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="button" variant="hero" onClick={() => printPayslip(item, businessName, fmt)}>
            <Printer className="h-4 w-4" /> Print payslip
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LinesEditor({ title, lines, onChange }: { title: string; lines: PayLine[]; onChange: (l: PayLine[]) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{title}</Label>
        <Button type="button" size="sm" variant="ghost" disabled={lines.length >= MAX_PAY_LINES} onClick={() => onChange([...lines, { label: "", amount: 0 }])}><Plus className="h-4 w-4" /> Add</Button>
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

function PayDetailsDialog({
  businessId,
  staff,
  profile,
  currencyCode,
  fmt,
  advanceHint,
  expenseHint,
  onClose,
}: {
  businessId: string;
  staff: { id: string; full_name: string };
  profile: Profile | undefined;
  currencyCode: string;
  fmt: MoneyFmt;
  advanceHint?: AdvanceHint | undefined;
  expenseHint?: ExpenseHint | undefined;
  onClose: () => void;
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

  function applyAdvanceDeduction() {
    if (!advanceHint || advanceHint.suggestedDeduction <= 0) return;
    const idx = ded.findIndex((d) => /advance/i.test(d.label));
    if (idx >= 0) {
      setDed(ded.map((d, j) => (j === idx ? { ...d, amount: advanceHint.suggestedDeduction } : d)));
    } else if (ded.length < MAX_PAY_LINES) {
      setDed([...ded, { label: "Advance recovery", amount: advanceHint.suggestedDeduction }]);
    } else {
      toast.error(`You can add at most ${MAX_PAY_LINES} deduction lines.`);
      return;
    }
    toast.success(`Applied ${fmt(advanceHint.suggestedDeduction)} advance deduction`);
  }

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
          <DialogDescription>Used each month to prepare this person&apos;s payslip ({currencyCode}). Only payroll managers can see this.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SimpleSelect id="pay-type" label="How they are paid" value={payType} onChange={(v) => setPayType(v as PayType)} options={PAY_TYPES} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label htmlFor="pay-base">{payType === "monthly" ? `Monthly salary (${currencyCode})` : payType === "daily" ? `Pay per day (${currencyCode})` : `Pay per hour (${currencyCode})`}</Label>
              <Input id="pay-base" type="number" min={0} step="0.01" value={base} onChange={(e) => setBase(e.target.value)} /></div>
            <div><Label htmlFor="pay-ot">Overtime pay / hr ({currencyCode})</Label>
              <Input id="pay-ot" type="number" min={0} step="0.01" value={otRate} onChange={(e) => setOtRate(e.target.value)} /></div>
            <div><Label htmlFor="pay-std">Normal hours per day</Label>
              <Input id="pay-std" type="number" min={0.5} max={24} step="0.5" value={std} onChange={(e) => setStd(e.target.value)} /></div>
          </div>
          <LinesEditor title="Monthly allowances" lines={allow} onChange={setAllow} />
          <LinesEditor title="Monthly deductions" lines={ded} onChange={setDed} />
          {advanceHint && advanceHint.suggestedDeduction > 0 && (
            <div className="alert-clear-info flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
              <span>
                Open advance/loan ({advanceHint.count}): suggested monthly deduction{" "}
                <strong>{fmt(advanceHint.suggestedDeduction)}</strong> ({fmt(advanceHint.remainingBalance)} remaining)
              </span>
              <Button type="button" size="sm" variant="outline" onClick={applyAdvanceDeduction}>
                <Sparkles className="h-3.5 w-3.5" /> Apply {fmt(advanceHint.suggestedDeduction)}
              </Button>
            </div>
          )}
          {expenseHint && expenseHint.totalAmount > 0 && (
            <p className="rounded-xl border border-border bg-surface-alt/50 p-3 text-xs text-muted-foreground">
              Approved employee expenses awaiting reimbursement: <strong className="text-foreground">{fmt(expenseHint.totalAmount)}</strong> ({expenseHint.count} claim{expenseHint.count === 1 ? "" : "s"}). Autofill directly in the monthly payroll Reimbursements column.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={save} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function rowDraftFromItem(item: Item): RowDraft {
  return {
    incentives: String(item.incentives),
    commission: String(item.commission),
    reimbursements: String(item.reimbursements),
    note: item.note,
  };
}

function isRowDirty(item: Item, draft: RowDraft | undefined): boolean {
  if (!draft) return false;
  return (
    draft.incentives !== String(item.incentives) ||
    draft.commission !== String(item.commission) ||
    draft.reimbursements !== String(item.reimbursements) ||
    draft.note !== item.note
  );
}

function liveItemValues(item: Item, v: RowDraft) {
  const incentives = Math.max(0, Number(v.incentives) || 0);
  const commission = Math.max(0, Number(v.commission) || 0);
  const reimbursements = Math.max(0, Number(v.reimbursements) || 0);
  const totals = payslipTotals({
    basic: Number(item.basic) || 0,
    allowances: parsePayLines(item.allowances),
    incentives,
    commission,
    overtimePay: Number(item.overtime_pay) || 0,
    reimbursements,
    deductions: parsePayLines(item.deductions),
  });
  return { incentives, commission, reimbursements, note: v.note.slice(0, 300), totals };
}

function ItemRow({
  item,
  draft,
  locked,
  fmt,
  advanceHint,
  expenseHint,
  onDraftChange,
  onSaved,
  onPreview,
  businessName,
}: {
  item: Item;
  draft: RowDraft | undefined;
  locked: boolean;
  fmt: MoneyFmt;
  advanceHint?: AdvanceHint | undefined;
  expenseHint?: ExpenseHint | undefined;
  onDraftChange: (next: RowDraft) => void;
  onSaved: (itemId: string) => void;
  onPreview: (previewItem: Item, dirty: boolean) => void;
  businessName: string;
}) {
  const [saving, setSaving] = useState(false);
  const v = draft ?? rowDraftFromItem(item);
  const dirty = isRowDirty(item, draft);
  const live = liveItemValues(item, v);

  async function save() {
    setSaving(true);
    const { error } = await supabase.from("payroll_items").update({
      incentives: live.incentives,
      commission: live.commission,
      reimbursements: live.reimbursements,
      note: live.note,
    }).eq("id", item.id);
    setSaving(false);
    if (error) { toast.error(errorText(error)); return; }
    toast.success(`Saved ${item.staff_name}`);
    onSaved(item.id);
  }

  const num = (k: "incentives" | "commission" | "reimbursements") => (
    <Input aria-label={`${k} for ${item.staff_name}`} type="number" min={0} step="0.01" className="h-8 w-24" disabled={locked}
      value={v[k]} onChange={(e) => onDraftChange({ ...v, [k]: e.target.value })} />
  );

  const mergedForPreview: Item = dirty
    ? {
        ...item,
        incentives: live.incentives,
        commission: live.commission,
        reimbursements: live.reimbursements,
        note: live.note,
        gross: live.totals.gross,
        total_deductions: live.totals.totalDeductions,
        net: live.totals.net,
      }
    : item;

  const expenseMatches = expenseHint && Math.abs((Number(v.reimbursements) || 0) - expenseHint.totalAmount) <= 0.009;

  return (
    <tr className="border-b border-border/50 align-top">
      <td className="py-2 pr-2"><p className="font-medium">{item.staff_name}</p><p className="text-xs text-muted-foreground">{item.days_present} days · {item.hours_worked} h · OT {item.overtime_hours} h</p></td>
      <td className="py-2 pr-2">{fmt(Number(item.basic) + sumLines(parsePayLines(item.allowances)))}<p className="text-xs text-muted-foreground">OT {fmt(item.overtime_pay)}</p></td>
      <td className="py-2 pr-2">{num("incentives")}</td>
      <td className="py-2 pr-2">{num("commission")}</td>
      <td className="py-2 pr-2">
        {num("reimbursements")}
        {!locked && expenseHint && expenseHint.totalAmount > 0 && (
          expenseMatches ? (
            <p className="mt-1 text-[11px] text-success">Matches {expenseHint.count} approved exp.</p>
          ) : (
            <button
              type="button"
              onClick={() => onDraftChange({ ...v, reimbursements: String(expenseHint.totalAmount) })}
              className="mt-1 inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/20"
            >
              <Sparkles className="size-2.5" aria-hidden="true" />
              Fill {fmt(expenseHint.totalAmount)} ({expenseHint.count})
            </button>
          )
        )}
      </td>
      <td className="py-2 pr-2">
        {fmt(item.total_deductions)}
        {advanceHint && advanceHint.suggestedDeduction > 0 && (
          <p className={`mt-0.5 text-[11px] ${Number(item.total_deductions) === 0 ? "text-warning" : "text-muted-foreground"}`}>
            Advance due: {fmt(advanceHint.suggestedDeduction)}/mo
          </p>
        )}
      </td>
      <td className="py-2 pr-2 font-semibold">
        {dirty ? (
          <div>
            <span className="text-primary">{fmt(live.totals.net)}</span>
            <p className="text-[11px] font-normal text-muted-foreground">Live · saved {fmt(item.net)}</p>
          </div>
        ) : (
          fmt(item.net)
        )}
      </td>
      <td className="py-2">
        <div className="flex gap-1">
          {!locked && dirty && <Button type="button" size="sm" disabled={saving} onClick={save}>{saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save</Button>}
          <Button type="button" size="icon" variant="ghost" aria-label={`Preview payslip for ${item.staff_name}`} title="Preview payslip" onClick={() => onPreview(mergedForPreview, dirty)}><Eye className="h-4 w-4" /></Button>
          <Button type="button" size="icon" variant="ghost" aria-label={`Print payslip for ${item.staff_name}`} title="Print payslip" onClick={() => printPayslip(mergedForPreview, businessName, fmt)}><Printer className="h-4 w-4" /></Button>
        </div>
        {!locked && <Input aria-label={`Note for ${item.staff_name}`} placeholder="Note" className="mt-1 h-8 w-40" maxLength={300} value={v.note} onChange={(e) => onDraftChange({ ...v, note: e.target.value })} />}
      </td>
    </tr>
  );
}

/** Owner / payroll-manager screen: pay details per person, then monthly payroll preparation. */
export function PayrollTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const bizLocale = useBusinessLocale(businessId);
  const fmt: MoneyFmt = (n) => bizLocale.format(Number(n) || 0);
  const [month, setMonth] = useState(thisMonth());
  const [busy, setBusy] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [editing, setEditing] = useState<{ id: string; full_name: string } | null>(null);
  const [previewState, setPreviewState] = useState<{ item: Item; unsaved: boolean } | null>(null);
  const period = periodStart(month);

  useEffect(() => {
    setDrafts({});
  }, [businessId, period]);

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
  const advancesQ = useQuery({
    queryKey: ["payroll-advances", businessId],
    queryFn: async () => {
      try {
        return await readAllPages<AdvanceRow>((from, to) =>
          supabase
            .from("staff_advances")
            .select("id, staff_id, kind, amount, recovered, monthly_deduction, status, note")
            .eq("business_id", businessId)
            .eq("status", "open")
            .order("id")
            .range(from, to),
        );
      } catch {
        return [] as AdvanceRow[];
      }
    },
  });
  const expensesQ = useQuery({
    queryKey: ["payroll-expenses", businessId],
    queryFn: async () => {
      try {
        return await readAllPages<ExpenseRow>((from, to) =>
          supabase
            .from("expenses")
            .select("id, staff_id, amount, paid_by, status, expense_date, category, description")
            .eq("business_id", businessId)
            .eq("status", "approved")
            .eq("paid_by", "employee")
            .order("id")
            .range(from, to),
        );
      } catch {
        return [] as ExpenseRow[];
      }
    },
  });

  const advanceByStaff = useMemo(() => {
    const map = new Map<string, AdvanceHint>();
    for (const a of advancesQ.data ?? []) {
      const remaining = Math.max(0, Number(a.amount) - Number(a.recovered));
      const monthly = Math.min(Math.max(0, Number(a.monthly_deduction) || 0), remaining);
      if (remaining <= 0) continue;
      const cur = map.get(a.staff_id) ?? { suggestedDeduction: 0, remainingBalance: 0, count: 0 };
      cur.suggestedDeduction += monthly;
      cur.remainingBalance += remaining;
      cur.count += 1;
      map.set(a.staff_id, cur);
    }
    return map;
  }, [advancesQ.data]);

  const expenseByStaff = useMemo(() => {
    const map = new Map<string, ExpenseHint>();
    for (const e of expensesQ.data ?? []) {
      if (!e.staff_id) continue;
      const amt = Math.max(0, Number(e.amount) || 0);
      if (amt <= 0) continue;
      const cur = map.get(e.staff_id) ?? { totalAmount: 0, count: 0 };
      cur.totalAmount += amt;
      cur.count += 1;
      map.set(e.staff_id, cur);
    }
    return map;
  }, [expensesQ.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["payroll-run", businessId, period] });

  async function prepare() {
    if (!period) return;
    setBusy(true);
    const { error } = await supabase.rpc("prepare_payroll_run", { _business_id: businessId, _period: period });
    setBusy(false);
    if (error) { toast.error(errorText(error)); return; }
    setDrafts({});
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
  const items = useMemo(() => runQ.data?.items ?? [], [runQ.data?.items]);
  const locked = run?.status === "approved";
  const businessName = staffQ.data?.businessName || bizLocale.businessName || "";

  const dirtyItems = useMemo(
    () => (locked ? [] : items.filter((item) => isRowDirty(item, drafts[item.id]))),
    [items, drafts, locked],
  );

  const totals = useMemo(() => {
    let gross = 0;
    let totalDeductions = 0;
    let net = 0;
    for (const item of items) {
      const draft = drafts[item.id];
      if (!locked && isRowDirty(item, draft) && draft) {
        const live = liveItemValues(item, draft);
        gross += live.totals.gross;
        totalDeductions += live.totals.totalDeductions;
        net += live.totals.net;
      } else {
        gross += Number(item.gross);
        totalDeductions += Number(item.total_deductions);
        net += Number(item.net);
      }
    }
    return { gross, totalDeductions, net };
  }, [items, drafts, locked]);

  async function saveAllDirty() {
    if (dirtyItems.length === 0) return;
    setSavingAll(true);
    const results = await Promise.all(
      dirtyItems.map(async (item) => {
        const draft = drafts[item.id] ?? rowDraftFromItem(item);
        const live = liveItemValues(item, draft);
        const { error } = await supabase
          .from("payroll_items")
          .update({
            incentives: live.incentives,
            commission: live.commission,
            reimbursements: live.reimbursements,
            note: live.note,
          })
          .eq("id", item.id);
        return { id: item.id, name: item.staff_name, error };
      }),
    );
    setSavingAll(false);
    const succeeded = new Set(results.filter((r) => !r.error).map((r) => r.id));
    const failed = results.filter((r) => r.error);
    if (succeeded.size > 0) {
      setDrafts((prev) => {
        const next = { ...prev };
        for (const id of succeeded) delete next[id];
        return next;
      });
      void refresh();
    }
    if (failed.length > 0) {
      toast.error(`Saved ${succeeded.size} of ${results.length} rows; ${failed[0]?.name}: ${errorText(failed[0]?.error)}`);
    } else {
      toast.success(`Saved all ${succeeded.size} updated row${succeeded.size === 1 ? "" : "s"}`);
    }
  }

  return (
    <div className="space-y-6">
      <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        Payroll here is preparation only: it works out payslips from pay details and attendance ({bizLocale.currency}). No money is sent from the app.
      </p>
      <SectionCard title="Monthly payroll" description="Prepare the month, add incentives, commission and reimbursements, then approve."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <div><Label htmlFor="pay-month" className="text-xs">Month</Label><Input id="pay-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 w-40" /></div>
            {!locked && <Button type="button" onClick={prepare} disabled={busy || !period}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {run ? "Recalculate" : "Prepare payroll"}</Button>}
            {run && !locked && items.length > 0 && <Button type="button" variant="secondary" onClick={() => setStatus("approved")}><CheckCircle2 className="h-4 w-4" /> Approve</Button>}
            {locked && <Button type="button" variant="outline" onClick={() => setStatus("draft")}><Undo2 className="h-4 w-4" /> Reopen</Button>}
            {items.length > 0 && <Button type="button" variant="outline" onClick={() => printAllPayslips(items, businessName, fmt)}><Printer className="h-4 w-4" /> Print all payslips</Button>}
            {items.length > 0 && <Button type="button" variant="ghost" onClick={() => downloadCsv(`payroll-${month}.csv`,
              ["Name", "Code", "Currency", "Days", "Hours", "Overtime h", "Basic", "Allowances", "Incentives", "Commission", "Overtime pay", "Reimbursements", "Gross", "Deductions", "Net", "Note"],
              items.map((i) => [i.staff_name, i.employee_code, bizLocale.currency, i.days_present, i.hours_worked, i.overtime_hours, i.basic, sumLines(parsePayLines(i.allowances)), i.incentives, i.commission, i.overtime_pay, i.reimbursements, i.gross, i.total_deductions, i.net, i.note]))}>CSV</Button>}
          </div>
        }>
        {staffQ.error || profilesQ.error || runQ.error ? (
          <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
            <span>{errorText(staffQ.error ?? profilesQ.error ?? runQ.error)}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => { void staffQ.refetch(); void profilesQ.refetch(); void runQ.refetch(); }}>Retry</Button>
          </div>
        ) : runQ.isLoading ? <div className="h-24 animate-pulse rounded-xl bg-muted" /> : !run ? (
          <p className="text-sm text-muted-foreground">No payroll for {period ? periodLabel(period) : "this month"} yet. Set pay details below, then press “Prepare payroll”.</p>
        ) : (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Stat label="Status" value={<Badge variant={locked ? "default" : "secondary"}>{locked ? "Approved" : "Draft"}</Badge>} />
              <Stat label="Gross" value={fmt(totals.gross)} hint={dirtyItems.length > 0 ? "Includes unsaved edits" : undefined} />
              <Stat label="Deductions" value={fmt(totals.totalDeductions)} />
              <Stat label="Net to pay" value={fmt(totals.net)} hint={dirtyItems.length > 0 ? `${items.length} payslips · ${dirtyItems.length} unsaved` : `${items.length} payslips`} />
            </div>
            {!locked && dirtyItems.length > 0 && (
              <div role="status" className="alert-clear-warning mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm">
                <span>{dirtyItems.length} {dirtyItems.length === 1 ? "row has" : "rows have"} unsaved changes.</span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="ghost" disabled={savingAll} onClick={() => setDrafts({})}>Discard</Button>
                  <Button type="button" size="sm" variant="hero" disabled={savingAll} onClick={() => void saveAllDirty()}>
                    {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save all unsaved rows ({dirtyItems.length})
                  </Button>
                </div>
              </div>
            )}
            {items.length === 0 ? <p className="text-sm text-muted-foreground">Nobody has pay details yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm tabular-nums">
                  <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2">Person</th><th>Basic + allowances</th><th>Incentives</th><th>Commission</th><th>Reimbursements</th><th>Deductions</th><th>Net</th><th />
                  </tr></thead>
                  <tbody>
                    {items.map((i) => (
                      <ItemRow
                        key={i.id}
                        item={i}
                        draft={drafts[i.id]}
                        locked={locked}
                        fmt={fmt}
                        advanceHint={i.staff_id ? advanceByStaff.get(i.staff_id) : undefined}
                        expenseHint={i.staff_id ? expenseByStaff.get(i.staff_id) : undefined}
                        onDraftChange={(next) => setDrafts((prev) => ({ ...prev, [i.id]: next }))}
                        onSaved={(id) => {
                          setDrafts((prev) => {
                            const { [id]: _done, ...rest } = prev;
                            return rest;
                          });
                          void refresh();
                        }}
                        onPreview={(previewItem, unsaved) => setPreviewState({ item: previewItem, unsaved })}
                        businessName={businessName}
                      />
                    ))}
                  </tbody>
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
              const adv = advanceByStaff.get(s.id);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium">{s.full_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p ? `${PAY_TYPES.find((t) => t.value === p.pay_type)?.label}: ${fmt(p.base_amount)} · allowances ${fmt(sumLines(parsePayLines(p.allowances)))} · deductions ${fmt(sumLines(parsePayLines(p.deductions)))}` : "No pay details yet"}
                      {adv && adv.suggestedDeduction > 0 ? ` · open advance ${fmt(adv.suggestedDeduction)}/mo` : ""}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditing(s)}>{p ? "Edit" : "Set pay"}</Button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {editing && (
        <PayDetailsDialog
          businessId={businessId}
          staff={editing}
          profile={profiles.find((p) => p.staff_id === editing.id)}
          currencyCode={bizLocale.currency}
          fmt={fmt}
          advanceHint={advanceByStaff.get(editing.id)}
          expenseHint={expenseByStaff.get(editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
      <PayslipPreviewDialog
        item={previewState?.item ?? null}
        unsaved={previewState?.unsaved ?? false}
        businessName={businessName}
        fmt={fmt}
        onClose={() => setPreviewState(null)}
      />
    </div>
  );
}

function MyPayslipsList({ items, businessId, businessName }: { items: Item[]; businessId: string; businessName: string }) {
  const bizLocale = useBusinessLocale(businessId);
  const fmt: MoneyFmt = (n) => bizLocale.format(Number(n) || 0);
  const [previewItem, setPreviewItem] = useState<Item | null>(null);
  return (
    <>
      <ul className="divide-y divide-border/50">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div><p className="font-medium">{periodLabel(i.period)}</p><p className="text-xs text-muted-foreground">Gross {fmt(i.gross)} · Deductions {fmt(i.total_deductions)}</p></div>
            <div className="flex items-center gap-2">
              <span className="font-semibold tabular-nums">{fmt(i.net)}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPreviewItem(i)}><Eye className="h-4 w-4" /> Preview</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => printPayslip(i, businessName, fmt)}><Printer className="h-4 w-4" /> Payslip</Button>
            </div>
          </li>
        ))}
      </ul>
      <PayslipPreviewDialog item={previewItem} businessName={businessName} fmt={fmt} onClose={() => setPreviewItem(null)} />
    </>
  );
}

/** Staff "My payslips": only approved months, read through the database rule. */
export function MyPayslipsTab({ staffId, businessName, businessId }: { staffId: string; businessName: string; businessId?: string }) {
  const q = useQuery({
    queryKey: ["my-payslips", staffId],
    queryFn: async () => {
      const { data, error } = await supabase.from("payroll_items").select("*").eq("staff_id", staffId).order("period", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const resolvedBusinessId = businessId || q.data?.[0]?.business_id || "";
  return (
    <SectionCard title="My payslips" description="Payslips appear here once your manager approves the month.">
      {q.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>{errorText(q.error)}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
        </div>
      ) : q.isLoading ? <div className="h-20 animate-pulse rounded-xl bg-muted" /> : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No payslips yet.</p>
      ) : resolvedBusinessId ? (
        <MyPayslipsList items={q.data ?? []} businessId={resolvedBusinessId} businessName={businessName} />
      ) : null}
    </SectionCard>
  );
}
