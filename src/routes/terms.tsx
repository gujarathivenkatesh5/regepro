import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/brand/LegalPage";
import { COMPANY } from "@/lib/company";

export const Route = createFileRoute("/terms")({
  staticData: { sitemap: true },
  head: () => legalHead("/terms", "Terms and Conditions", `The terms for using ${COMPANY.brand}, including accounts, acceptable use, honest reviews, plans and liability.`),
  component: () => (
    <LegalPage title="Terms and Conditions">
      <p>These terms apply to your use of {COMPANY.brand}, operated by {COMPANY.proprietor} from {COMPANY.city}, {COMPANY.region}, {COMPANY.country}. By creating an account or using the service you agree to them.</p>
      <section><h2>Accounts</h2><ul>
        <li>You must give accurate information and keep your login details safe.</li>
        <li>Business owners are responsible for the staff logins they create and the permissions they give.</li>
      </ul></section>
      <section><h2>Honest reviews</h2><ul>
        <li>The service helps real customers write reviews about real visits. Customers decide what to post and post it themselves.</li>
        <li>You must not use the service to create fake reviews, offer rewards in exchange for positive reviews, or block customers from leaving honest reviews.</li>
        <li>You must follow Google's and other platforms' review policies.</li>
      </ul></section>
      <section><h2>Acceptable use</h2><ul>
        <li>No unlawful, misleading, abusive or spam content.</li>
        <li>Only contact customers who have agreed to be contacted.</li>
        <li>No attempts to access other businesses' data or to disrupt the service.</li>
      </ul></section>
      <section><h2>Plans and trial</h2><ul>
        <li>New businesses get a 7-day free trial. Paid plans are billed monthly at the prices on our Pricing page.</li>
        <li>We may suspend accounts that are unpaid or that break these terms.</li>
      </ul></section>
      <section><h2>Your content</h2><p>You own the business content you add. You allow us to store and display it to provide the service. Our platform branding may appear on public business pages and QR prints.</p></section>
      <section><h2>AI features</h2><p>AI drafts are suggestions. Please check them before using them. We do not guarantee any particular number of reviews, rankings or sales.</p></section>
      <section><h2>Liability</h2><p>The service is provided "as is". To the extent allowed by law, we are not liable for indirect losses, and our total liability is limited to the fees you paid in the previous three months.</p></section>
      <section><h2>Governing law</h2><p>These terms are governed by the laws of India. Courts in {COMPANY.city}, {COMPANY.region} have jurisdiction.</p></section>
    </LegalPage>
  ),
});
