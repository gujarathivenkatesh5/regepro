import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/brand/LegalPage";
import { COMPANY } from "@/lib/company";

export const Route = createFileRoute("/refund-policy")({
  staticData: { sitemap: true },
  head: () => legalHead("/refund-policy", "Refund & Cancellation Policy", `How cancellations and refunds work for ${COMPANY.brand} subscriptions.`),
  component: () => (
    <LegalPage title="Refund & Cancellation Policy">
      <section><h2>Free trial</h2><p>Every new business gets a 7-day free trial. You are not charged during the trial.</p></section>
      <section><h2>Cancellation</h2><p>You can cancel a paid plan at any time by contacting us at {COMPANY.email}. Your plan stays active until the end of the period already paid for, and will not renew after that.</p></section>
      <section><h2>Refunds</h2><p>Monthly fees already paid are generally not refundable. If you were charged by mistake or the service was unavailable for a long period, email us within 7 days of the charge and we will review your request fairly.</p></section>
    </LegalPage>
  ),
});
