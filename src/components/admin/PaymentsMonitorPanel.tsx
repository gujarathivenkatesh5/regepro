// Admin Razorpay monitor: connection check (real API read), test/live mode, transactions, failures, refunds, webhook events.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { errorMessage } from "@/lib/db";
import { formatInr, refundableLeft } from "@/lib/billing-rules";
import { paymentsMonitor, refundPayment } from "@/lib/payments-admin.functions";

export function PaymentsMonitorPanel() {
  const qc = useQueryClient();
  const get = useServerFn(paymentsMonitor); const refund = useServerFn(refundPayment);
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ["payments-monitor"], queryFn: () => get() });
  const [r, setR] = useState<{ id: string; left: number; amount: string; reason: string } | null>(null);
  async function doRefund() {
    if (!r) return;
    const paise = Math.round(Number(r.amount) * 100);
    if (!(paise >= 100) || paise > r.left) { toast.error(`Enter between ₹1 and ${formatInr(r.left)}`); return; }
    try { const x = await refund({ data: { paymentId: r.id, amountPaise: paise, reason: r.reason } }); toast.success(`Refund ${x.status}`); setR(null); void qc.invalidateQueries({ queryKey: ["payments-monitor"] }); void qc.invalidateQueries({ queryKey: ["finance-payments"] }); void qc.invalidateQueries({ queryKey: ["finance-renewals"] }); void qc.invalidateQueries({ queryKey: ["growth-admin"] }); void qc.invalidateQueries({ queryKey: ["billing"] }); }
    catch (e) { toast.error(errorMessage(e)); }
  }
  if (isLoading) return <Loader2 className="animate-spin" />;
  if (error || !data) return (
    <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
      <span>{errorMessage(error)}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  const c = data.connection;
  return (
    <div className="grid grid-cols-1 gap-4">
      {Array.isArray(data.warnings) && data.warnings.length > 0 && (
        <div role="status" className="alert-clear-warning rounded-xl border p-3 text-xs">
          {data.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
      )}
      <SectionCard title="Razorpay" description="Connected only after a real read from your Razorpay account succeeds." actions={<Button size="sm" variant="glass" onClick={() => void refetch()} disabled={isFetching}><RefreshCw className={isFetching ? "animate-spin" : ""} /> Check again</Button>}>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <StatusBadge value={c.verified ? "active" : "failed"} label={c.verified ? "Connected" : c.configured ? "Connection failed" : "Not connected"} />
          <StatusBadge value={c.mode === "live" ? "active" : "pending"} label={c.mode === "live" ? "Live mode" : c.mode === "test" ? "Test mode" : "Mode unknown"} />
          <StatusBadge value={data.webhook.secretSet ? "active" : "pending"} label={data.webhook.secretSet ? "Webhook signatures checked" : "Webhook secret not set"} />
          {c.verifyError && <span className="text-destructive">{c.verifyError}</span>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{data.webhook.lastEvent ? `Last webhook received ${new Date(data.webhook.lastEvent).toLocaleString("en-IN")}.` : "No webhook received yet."} Payments are only marked paid after the order is re-read from Razorpay, whatever the browser or webhook says.</p>
        <p className="mt-2 text-xs text-muted-foreground">Webhook address: https://reviewgeniepro.in/api/public/razorpay-webhook — events: payment.captured, payment.authorized, payment.failed, order.paid, refund.created, refund.processed, refund.failed. Unsigned events are rejected; configure the same signing secret in the app and Razorpay.</p>
      </SectionCard>
      <SectionCard title="Finance totals (last 90 days)" description="From the finance ledger: only payments confirmed by Razorpay and refunds Razorpay has processed. Pending or failed refunds never reduce the totals. This is cash received, not accounting revenue.">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Gross collected" value={formatInr(data.totals.gross)} hint={`${data.totals.successful} payments`} />
          <Stat label="Refunded (processed)" value={formatInr(data.totals.refunds)} />
          <Stat label="Net collected" value={formatInr(data.totals.net)} hint={data.totals.fees ? `${formatInr(data.totals.netAfterFees)} after Razorpay fees` : undefined} />
          <Stat label="Razorpay fees" value={formatInr(data.totals.fees)} />
          <Stat label="Pending orders" value={data.totals.pending} hint={formatInr(data.totals.pendingAmount)} />
          <Stat label="Failed attempts" value={data.totals.failed} />
        </div>
        {data.byDay.length > 0 && (() => { const max = Math.max(1, ...data.byDay.map((d) => Math.abs(d.net))); return (
          <div className="mt-4"><p className="mb-1 text-sm font-semibold">Net by day</p>
            <div className="overflow-x-auto pb-1"><div className="flex h-24 min-w-[540px] items-end gap-0.5" role="img" aria-label="Net collected per day">{data.byDay.map((d) => <div key={d.key} title={`${d.key}: ${formatInr(d.net)}`} className={`flex-1 rounded-t ${d.net >= 0 ? "bg-primary/70" : "bg-destructive/70"}`} style={{ height: `${Math.max(4, (Math.abs(d.net) / max) * 100)}%` }} />)}</div></div></div>); })()}
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="min-w-0"><p className="mb-1 text-sm font-semibold">By payment method</p><ul className="grid min-w-0 gap-1 text-sm tabular-nums">{data.byMethod.map((g) => <li key={g.key} className="flex min-w-0 items-baseline justify-between gap-2"><span className="min-w-0 flex-1 truncate capitalize">{g.key}</span><span className="shrink-0">{formatInr(g.net)}</span></li>)}{!data.byMethod.length && <li className="text-muted-foreground">Nothing yet.</li>}</ul></div>
          <div className="min-w-0"><p className="mb-1 text-sm font-semibold">By business</p><ul className="grid min-w-0 gap-1 text-sm tabular-nums">{data.byBusiness.map((g) => <li key={g.key} className="flex min-w-0 items-baseline justify-between gap-2"><span className="min-w-0 flex-1 truncate">#{g.key}</span><span className="shrink-0">{formatInr(g.net)}</span></li>)}{!data.byBusiness.length && <li className="text-muted-foreground">Nothing yet.</li>}</ul></div>
        </div>
      </SectionCard>
      <SectionCard title="Transactions">
        {r && (
          <div className="mb-3 grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2 lg:grid-cols-[8rem_1fr_auto_auto] lg:items-end">
            <Input aria-label="Refund amount in rupees" type="number" min={1} step="0.01" value={r.amount} onChange={(e) => setR({ ...r, amount: e.target.value })} />
            <Input aria-label="Refund reason" placeholder="Reason (required)" value={r.reason} onChange={(e) => setR({ ...r, reason: e.target.value })} />
            <Button variant="destructive" disabled={r.reason.trim().length < 3} onClick={() => void doRefund()}>Refund</Button><Button variant="ghost" onClick={() => setR(null)}>Cancel</Button>
          </div>
        )}
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[720px] text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Date</th><th>Business</th><th>Plan</th><th>Amount</th><th>Method</th><th>Refunded</th><th>Status</th><th /></tr></thead>
          <tbody>{data.payments.map((p) => {
            const left = refundableLeft(p.amount_paise, p.refunded_paise ?? 0);
            return (
              <tr key={p.id} className="border-t border-border align-top">
                <td className="py-1.5 whitespace-nowrap">{new Date(p.created_at).toLocaleDateString("en-IN")}</td><td>{p.business_name || p.business_id}</td><td>{p.plan_id} · {p.months}m</td>
                <td>{formatInr(p.amount_paise)}</td><td className="capitalize">{p.method ?? "—"}</td><td>{p.refunded_paise ? formatInr(p.refunded_paise) : "—"}</td>
                <td><StatusBadge value={p.status === "paid" ? "active" : p.status === "failed" ? "failed" : "pending"} label={p.status} />{p.failure_reason && <p className="text-xs text-muted-foreground">{p.failure_reason}</p>}</td>
                <td className="text-right">{p.status === "paid" && p.rzp_payment_id && left >= 100 && <Button size="sm" variant="glass" onClick={() => setR({ id: p.id, left, amount: String(left / 100), reason: "" })}><Undo2 className="size-4" /> Refund</Button>}</td>
              </tr>);
          })}</tbody>
        </table>{!data.payments.length && <p className="py-3 text-sm text-muted-foreground">No payments yet.</p>}</div>
      </SectionCard>
      <SectionCard title="Refunds">
        {data.refunds.length ? <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm tabular-nums"><tbody>{data.refunds.map((x) => (
          <tr key={x.id} className="border-t border-border"><td className="py-1.5">{new Date(x.created_at).toLocaleString("en-IN")}</td><td>{x.business_id}</td><td>{formatInr(x.amount_paise)}</td><td><StatusBadge value={x.status === "processed" ? "active" : x.status === "failed" ? "failed" : "pending"} label={x.status} /></td><td className="text-xs text-muted-foreground">{x.reason}</td></tr>))}</tbody></table></div>
          : <p className="text-sm text-muted-foreground">No refunds.</p>}
      </SectionCard>
      <SectionCard title="Webhook events" description="Each event is processed once; repeats are ignored. Orders are always re-checked with Razorpay.">
        {data.events.length ? <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[540px] text-sm tabular-nums"><tbody>{data.events.map((x) => (
          <tr key={x.id} className="border-t border-border"><td className="py-1.5 whitespace-nowrap">{new Date(x.received_at).toLocaleString("en-IN")}</td><td>{x.event}</td><td className="font-mono text-xs">{x.order_id ?? "—"}</td><td>{x.processed_at ? x.result : "processing"}</td></tr>))}</tbody></table></div>
          : <p className="text-sm text-muted-foreground">No webhook events received yet.</p>}
      </SectionCard>
    </div>
  );
}
