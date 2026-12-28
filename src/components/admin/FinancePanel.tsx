import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatInr, renewalsDue } from "@/lib/billing-rules";
import { readAllPages } from "@/lib/complete-read";

/** Finance view: plan payments, failures, renewals due soon and outstanding bills. Read-only. */
export function FinancePanel() {
  const payments = useQuery({
    queryKey: ["finance-payments"],
    queryFn: () =>
      readAllPages((from, to) =>
        supabase.from("subscription_payments")
          .select("id, business_id, business_name, plan_id, months, amount_paise, refunded_paise, status, rzp_payment_id, paid_at, period_end, failure_reason, created_at")
          .order("created_at", { ascending: false }).order("id").range(from, to),
      ),
  });
  const bills = useQuery({
    queryKey: ["finance-bills-due"],
    queryFn: () =>
      readAllPages((from, to) =>
        supabase.from("billing_records")
          .select("id, business_id, period, description, amount, tax, status")
          .eq("status", "due")
          .order("created_at", { ascending: false }).order("id").range(from, to),
      ),
  });
  const renewals = useQuery({
    queryKey: ["finance-renewals"],
    queryFn: async () => {
      const all: { id: string; name: string; paid_until: string | null }[] = [];
      const seen = new Set<string>();
      const pageSize = 200;
      let offset = 0;
      for (;;) {
        const { data, error } = await supabase.rpc("platform_business_directory", { _search: "", _status: "all", _limit: pageSize, _offset: offset });
        if (error) throw error;
        const batch = data ?? [];
        if (batch.length === 0) break;
        for (const r of batch) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          all.push({ id: r.id, name: r.name, paid_until: r.paid_until });
        }
        offset += batch.length;
      }
      return renewalsDue(all, 15);
    },
  });
  const rows = useMemo(() => payments.data ?? [], [payments.data]);
  const totals = useMemo(() => ({
    paid: rows
      .filter((r) => r.status === "paid")
      .reduce((a, r) => a + r.amount_paise - Number(r.refunded_paise ?? 0), 0),
    failed: rows.filter((r) => r.status === "failed").length,
    pending: rows.filter((r) => r.status === "pending").length,
  }), [rows]);

  function exportCsv() {
    const header = ["Date", "Business", "Plan", "Months", "Amount (INR)", "Status", "Razorpay payment", "Paid until"];
    const esc = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const lines = rows.map((r) => [r.created_at, r.business_name, r.plan_id, r.months, (r.amount_paise / 100).toFixed(2), r.status, r.rzp_payment_id ?? "", r.period_end ?? ""].map(esc).join(","));
    const url = URL.createObjectURL(new Blob([`\uFEFF${[header.map(esc).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `plan-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const anyError = payments.error || bills.error || renewals.error;
  return (
    <div className="space-y-4">
      {anyError && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>{anyError instanceof Error ? anyError.message : "Some finance data could not be loaded."}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (payments.error) void payments.refetch();
              if (bills.error) void bills.refetch();
              if (renewals.error) void renewals.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[["Collected (net)", formatInr(totals.paid)], ["Waiting for payment", totals.pending], ["Failed", totals.failed],
          ["Bills outstanding", formatInr(Math.round((bills.data ?? []).reduce((a, b) => a + Number(b.amount) + Number(b.tax), 0) * 100))]].map(([l, v]) => (
          <div key={String(l)} className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border border-t-2 border-t-primary/45 bg-card p-4">
            <p className="text-[11px] font-semibold uppercase leading-snug tracking-wider text-muted-foreground">{l}</p>
            <p className="font-display text-2xl font-normal tabular-nums text-foreground sm:text-3xl">{v}</p>
          </div>
        ))}
      </div>
      <section className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Renewals due in the next 15 days</h3>
        {(renewals.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
          <ul className="mt-2 grid gap-1 text-sm tabular-nums">{(renewals.data ?? []).map((r) => <li key={r.id}>{r.name} — {r.daysLeft < 0 ? `ended ${-r.daysLeft} day(s) ago` : `${r.daysLeft} day(s) left`}</li>)}</ul>
        )}
      </section>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Plan payments</h3>
        <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!rows.length}><Download /> CSV</Button>
      </div>
      <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
        <table className="w-full min-w-[760px] text-sm tabular-nums">
          <thead className="border-b border-border bg-surface-alt/70 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"><tr><th className="p-3">Date</th><th className="p-3">Business</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Paid until</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No plan payments yet.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-surface-alt/40">
                <td className="p-3 whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</td>
                <td className="p-3">{r.business_name}</td>
                <td className="p-3">{r.plan_id} · {r.months === 12 ? "1 year" : "1 month"}</td>
                <td className="p-3">{formatInr(r.amount_paise)}</td>
                <td className="p-3"><Badge variant={r.status === "paid" ? "success" : r.status === "failed" ? "destructive" : r.status === "pending" ? "warning" : "outline"} className="capitalize">{r.status}</Badge>{r.failure_reason && <span className="block text-xs text-muted-foreground">{r.failure_reason}</span>}</td>
                <td className="p-3">{r.period_end ? new Date(r.period_end).toLocaleDateString() : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
