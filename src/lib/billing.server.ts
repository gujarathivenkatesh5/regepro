// Shared payment confirmation used by the owner's browser callback and the Razorpay webhook.
// The only code path that marks a plan payment paid (through apply_subscription_payment).
import { orderIsPaid, type RzpOrder } from "./billing-rules";
import { razorpay } from "./razorpay.server";

export type ConfirmResult = { status: "paid" | "pending" | "failed" | "unknown" };

export async function confirmPlanPaymentById(paymentId: string): Promise<ConfirmResult> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: p, error } = await supabaseAdmin.from("subscription_payments").select("id, status, amount_paise, rzp_order_id").eq("id", paymentId).maybeSingle();
  if (error) throw error;
  if (!p) return { status: "unknown" };
  if (p.status === "paid") return { status: "paid" };
  if (!p.rzp_order_id) return { status: "pending" };
  const order = await razorpay<RzpOrder>(`orders/${p.rzp_order_id}`);
  let paymentRef = "";
  let paid = orderIsPaid(order, p.amount_paise);
  const payments = await razorpay<{ items: { id: string; status: string; amount: number; currency: string; method?: string; fee?: number | null; tax?: number | null }[] }>(`orders/${p.rzp_order_id}/payments`);
  if (paid) {
    paymentRef = payments.items.find((x) => x.status === "captured")?.id ?? "";
  } else if (order.status === "attempted") {
    const auth = payments.items.find((x) => x.status === "authorized" && x.amount === p.amount_paise);
    if (auth) {
      const cap = await razorpay<{ status: string; amount: number }>(`payments/${auth.id}/capture`, { method: "POST", body: { amount: p.amount_paise, currency: "INR" } });
      if (cap.status === "captured" && cap.amount === p.amount_paise) { paid = true; paymentRef = auth.id; }
    }
  }
  if (!paid) return { status: "pending" };
  // Store how it was paid and Razorpay's fee before marking paid, so the ledger entry carries them.
  const pay = payments.items.find((x) => x.id === paymentRef);
  if (pay) {
    const { error: metaErr } = await supabaseAdmin
      .from("subscription_payments")
      .update({ method: pay.method ?? null, fee_paise: pay.fee ?? null, tax_paise: pay.tax ?? null })
      .eq("id", p.id)
      .eq("status", "pending");
    if (metaErr) throw new Error(`Couldn't save payment fee details: ${metaErr.message}`);
  }
  const { error: applyError } = await supabaseAdmin.rpc("apply_subscription_payment", { _payment_id: p.id, _rzp_payment_id: paymentRef });
  if (applyError) throw applyError;
  // Verified backend conversion dispatch (non-blocking — payment settlement always wins).
  void import("./ad-conversions.server")
    .then((m) => m.recordVerifiedPaymentConversions(p.id))
    .catch(() => undefined);
  return { status: "paid" };
}

export async function confirmPlanPaymentByOrder(rzpOrderId: string): Promise<ConfirmResult | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("subscription_payments").select("id").eq("rzp_order_id", rzpOrderId).maybeSingle();
  if (error) throw new Error(`Couldn't look up payment by order: ${error.message}`);
  if (!data) return null;
  return confirmPlanPaymentById(data.id);
}

/** Records a failed attempt; the order stays payable (a later success still confirms it). Never downgrades a paid payment. */
export async function markPaymentFailed(rzpOrderId: string, reason: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("subscription_payments")
    .update({ failure_reason: reason.slice(0, 200), updated_at: new Date().toISOString() })
    .eq("rzp_order_id", rzpOrderId)
    .eq("status", "pending");
  if (error) throw new Error(`Couldn't record failed payment status: ${error.message}`);
}

/** Re-reads a refund from Razorpay and updates our record (and the refunded total on the payment). */
export async function syncRefund(rzpRefundId: string): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row, error: readErr } = await supabaseAdmin.from("payment_refunds").select("id, payment_id").eq("rzp_refund_id", rzpRefundId).maybeSingle();
  if (readErr) throw new Error(`Couldn't look up refund record: ${readErr.message}`);
  if (!row) return "unknown refund";
  const rf = await razorpay<{ id: string; status: string; amount: number }>(`refunds/${rzpRefundId}`);
  const status = rf.status === "processed" ? "processed" : rf.status === "failed" ? "failed" : "pending";
  const { error: refundErr } = await supabaseAdmin.from("payment_refunds").update({ status, updated_at: new Date().toISOString() }).eq("id", row.id);
  if (refundErr) throw new Error(`Couldn't save the refund status: ${refundErr.message}`);
  await recalcRefunded(row.payment_id);
  return `refund ${status}`;
}

export async function recalcRefunded(paymentId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error: readErr } = await supabaseAdmin.from("payment_refunds").select("amount_paise, status").eq("payment_id", paymentId);
  if (readErr) throw new Error(`Couldn't read refunds: ${readErr.message}`);
  const total = ((data ?? []) as { amount_paise: number; status: string }[]).filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount_paise, 0);
  const { error } = await supabaseAdmin.from("subscription_payments").update({ refunded_paise: total, updated_at: new Date().toISOString() }).eq("id", paymentId);
  if (error) throw new Error(`Couldn't save the refunded total: ${error.message}`);
}
