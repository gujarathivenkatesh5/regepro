// Admin payments monitor: Razorpay connection, transactions, failures, refunds and webhook events.
// Permission is checked with the caller's session (payments.view / payments.manage) before the service-role client is used.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { refundableLeft } from "./billing-rules";

type Ctx = { supabase: unknown; userId: string };
async function perm(context: Ctx, p: "payments.view" | "payments.manage") {
  if (!(await hasPlatformPermOrMaster(context, p))) throw new Error("Missing permission: Payments. The Super Admin can add it in Admin → Admin Team & Roles.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const paymentsMonitor = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const db = await perm(context, "payments.view");
  const { razorpayConfigured } = await import("./razorpay.server");
  const keyId = (process.env["RAZORPAY_KEY_ID"] ?? process.env["RAZORPAY_CONNECTION_KEY_ID"] ?? "").trim();
  const configured = razorpayConfigured();
  let verified = false; let verifyError = "";
  if (configured) {
    try { const { razorpay } = await import("./razorpay.server"); await razorpay("orders?count=1"); verified = true; }
    catch (e) { verifyError = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
  }
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const [pays, refunds, events, ledger] = await Promise.all([
    db.from("subscription_payments").select("id, business_id, business_name, plan_id, months, amount_paise, refunded_paise, status, rzp_order_id, rzp_payment_id, failure_reason, method, fee_paise, paid_at, created_at").order("created_at", { ascending: false }).limit(500),
    db.from("payment_refunds").select("id, payment_id, business_id, amount_paise, status, reason, error, rzp_refund_id, created_at").order("created_at", { ascending: false }).limit(100),
    db.from("razorpay_webhook_events").select("id, event, order_id, received_at, processed_at, result").order("received_at", { ascending: false }).limit(100),
    db.from("finance_ledger").select("business_id, kind, amount_paise, fee_paise, method, occurred_at").gte("occurred_at", since).order("occurred_at").limit(20000),
  ]);
  if (pays.error) throw new Error(`Couldn't load subscription payments: ${pays.error.message}`);
  if (refunds.error) throw new Error(`Couldn't load refunds: ${refunds.error.message}`);
  if (events.error) throw new Error(`Couldn't load webhook events: ${events.error.message}`);
  if (ledger.error) throw new Error(`Couldn't load finance ledger: ${ledger.error.message}`);
  const p = pays.data ?? [];
  const refundRows = refunds.data ?? [];
  const eventRows = events.data ?? [];
  const { financeTotals, groupNet } = await import("./finance-rules");
  const lg = (ledger.data ?? []) as import("./finance-rules").LedgerRow[];
  const warnings: string[] = [];
  if (p.length >= 500) warnings.push("Payments list is capped at the latest 500 rows.");
  if (refundRows.length >= 100) warnings.push("Refunds list is capped at the latest 100 rows.");
  if (eventRows.length >= 100) warnings.push("Webhook events list is capped at the latest 100 rows.");
  if (lg.length >= 20000) warnings.push("Finance ledger is capped at 20,000 rows; totals may be truncated.");
  return {
    connection: { configured, verified, verifyError, mode: keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : "unknown" },
    webhook: { secretSet: !!process.env["RAZORPAY_WEBHOOK_SECRET"], lastEvent: eventRows[0]?.received_at ?? null },
    totals: financeTotals(lg, p), byDay: groupNet(lg, "day"), byMethod: groupNet(lg, "method"), byBusiness: groupNet(lg, "business").slice(0, 20),
    payments: p, refunds: refundRows, events: eventRows,
    truncated: { payments: p.length >= 500, refunds: refundRows.length >= 100, events: eventRows.length >= 100, ledger: lg.length >= 20000 },
    warnings,
  };
});

/** Full or partial refund. Before any new refund call, existing refunds are re-read so the customer is never refunded twice. */
export const refundPayment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ paymentId: z.string().uuid(), amountPaise: z.number().int().min(100).max(100_000_000), reason: z.string().trim().min(3).max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await perm(context, "payments.manage");
    const { data: p, error: pErr } = await db.from("subscription_payments").select("id, business_id, amount_paise, refunded_paise, status, rzp_payment_id").eq("id", data.paymentId).maybeSingle();
    if (pErr) throw new Error(`Couldn't load payment record: ${pErr.message}`);
    if (!p || p.status !== "paid" || !p.rzp_payment_id) throw new Error("Only paid Razorpay payments can be refunded.");
    const { razorpay } = await import("./razorpay.server");
    const { recalcRefunded } = await import("./billing.server");
    // Reconcile with Razorpay first: record refunds made elsewhere (or by an earlier attempt that lost its answer).
    const existing = await razorpay<{ items: { id: string; amount: number; status: string }[] }>(`payments/${p.rzp_payment_id}/refunds`);
    for (const r of existing.items) {
      const rec = await db.from("payment_refunds").upsert({ payment_id: p.id, business_id: p.business_id, rzp_payment_id: p.rzp_payment_id, rzp_refund_id: r.id, amount_paise: r.amount, status: r.status === "processed" ? "processed" : r.status === "failed" ? "failed" : "pending" }, { onConflict: "rzp_refund_id" });
      if (rec.error) throw new Error("Couldn't sync existing Razorpay refunds. No new refund was issued.");
    }
    const already = existing.items.filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0);
    const left = refundableLeft(p.amount_paise, already);
    if (data.amountPaise > left) { await recalcRefunded(p.id); throw new Error(`Only ₹${(left / 100).toFixed(2)} can still be refunded.`); }
    const rf = await razorpay<{ id: string; status: string; amount: number }>(`payments/${p.rzp_payment_id}/refund`, { method: "POST", body: { amount: data.amountPaise, notes: { reason: data.reason.slice(0, 200) } } });
    const saved = await db.from("payment_refunds").upsert({ payment_id: p.id, business_id: p.business_id, rzp_payment_id: p.rzp_payment_id, rzp_refund_id: rf.id, amount_paise: rf.amount, status: rf.status === "processed" ? "processed" : "pending", reason: data.reason, created_by: context.userId }, { onConflict: "rzp_refund_id" });
    if (saved.error) throw new Error("The refund was issued in Razorpay, but saving the local refund record failed. Please check the payment before retrying.");
    await recalcRefunded(p.id);
    const { error: auditErr } = await db.from("audit_logs").insert({ actor_id: context.userId, business_id: p.business_id, action: "billing.refund", details: { payment_id: p.id, amount_inr: rf.amount / 100, reason: data.reason } });
    if (auditErr) console.error("[refundPayment] audit_logs insert failed:", auditErr.message);
    return { ok: true, status: rf.status };
  });
