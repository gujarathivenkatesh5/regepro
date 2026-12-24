import { createFileRoute } from "@tanstack/react-router";

// Razorpay events (payment.captured, payment.authorized, payment.failed, order.paid, refund.*). The body is never trusted:
// for payments we take only the order id and re-read the order from Razorpay before marking anything paid;
// for refunds we re-read the refund. Each event id is stored once, so repeated deliveries are ignored.
export const Route = createFileRoute("/api/public/razorpay-webhook")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        if (raw.length > 200_000) return new Response("too large", { status: 413 });
        const secret = process.env["RAZORPAY_WEBHOOK_SECRET"];
        const { razorpayWebhookDecision, verifyRazorpaySignature } = await import("@/lib/billing-rules");
        const signatureValid = secret ? await verifyRazorpaySignature(raw, request.headers.get("x-razorpay-signature") ?? "", secret) : false;
        const decision = razorpayWebhookDecision(secret, signatureValid);
        if (decision === "missing_secret") return new Response("webhook not configured", { status: 503 });
        if (decision === "invalid_signature") return new Response("invalid signature", { status: 401 });
        type Body = { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string } }; order?: { entity?: { id?: string } }; refund?: { entity?: { id?: string; payment_id?: string } } } };
        let body: Body;
        try { body = JSON.parse(raw) as Body; } catch { return new Response("ok"); }
        const event = String(body.event ?? "").slice(0, 60);
        const orderId = body.payload?.payment?.entity?.order_id ?? body.payload?.order?.entity?.id ?? "";
        const refundId = body.payload?.refund?.entity?.id ?? "";
        const paymentId = body.payload?.payment?.entity?.id ?? body.payload?.refund?.entity?.payment_id ?? "";
        const eventId = (request.headers.get("x-razorpay-event-id") ?? "").slice(0, 100);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const hasEventId = /^[A-Za-z0-9_-]{4,100}$/.test(eventId);
        if (hasEventId) {
          const { error: insertErr } = await supabaseAdmin
            .from("razorpay_webhook_events")
            .insert({ id: eventId, event, order_id: orderId || null, payment_id: paymentId || null });
          if (insertErr) {
            if (String(insertErr.code) === "23505") {
              return new Response(JSON.stringify({ ok: true, duplicate: true }), {
                status: 200,
                headers: { "content-type": "application/json" },
              });
            }
            console.error("Razorpay webhook event insert failed", eventId, insertErr.message);
            return new Response("event log error", { status: 500 });
          }
        }
        const done = async (result: string) => {
          if (!hasEventId) return;
          const { error: doneErr } = await supabaseAdmin
            .from("razorpay_webhook_events")
            .update({ processed_at: new Date().toISOString(), result })
            .eq("id", eventId);
          if (doneErr) console.error("Razorpay webhook event update failed", eventId, doneErr.message);
        };
        try {
          if (event.startsWith("refund.") && /^rfnd_[A-Za-z0-9]{6,40}$/.test(refundId)) {
            const { syncRefund } = await import("@/lib/billing.server");
            await done(await syncRefund(refundId));
            return new Response("ok");
          }
          if (!/^order_[A-Za-z0-9]{6,40}$/.test(orderId)) { await done("ignored"); return new Response("ok"); }
          const { confirmPlanPaymentByOrder, markPaymentFailed } = await import("@/lib/billing.server");
          const r = await confirmPlanPaymentByOrder(orderId);
          if (event === "payment.failed" && r?.status === "pending") await markPaymentFailed(orderId, "Payment failed at Razorpay");
          await done(r ? r.status : "unknown order");
          return new Response("ok");
        } catch (e) {
          console.error("Razorpay webhook failed", e);
          if (hasEventId) {
            const { error: cleanupErr } = await supabaseAdmin
              .from("razorpay_webhook_events")
              .delete()
              .eq("id", eventId)
              .is("processed_at", null);
            if (cleanupErr) console.error("Razorpay webhook retry cleanup failed", eventId, cleanupErr.message);
          }
          return new Response("retry", { status: 503 });
        }
      },
    },
  },
});
