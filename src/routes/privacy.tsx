import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, legalHead } from "@/components/brand/LegalPage";
import { COMPANY } from "@/lib/company";

export const Route = createFileRoute("/privacy")({
  staticData: { sitemap: true },
  head: () => legalHead("/privacy", "Privacy Policy", `How ${COMPANY.brand} collects, uses and protects personal data of business owners, staff and their customers.`),
  component: () => (
    <LegalPage title="Privacy Policy">
      <p>This policy explains how {COMPANY.brand} ("we", "us"), operated by {COMPANY.proprietor} from {COMPANY.city}, {COMPANY.country}, handles personal data when you use our website and app.</p>
      <section><h2>Who this covers</h2><ul>
        <li><b>Business owners and staff</b> who create accounts to manage a business.</li>
        <li><b>Customers of those businesses</b> who use a review page, feedback form, landing page or enquiry form.</li>
        <li><b>Visitors</b> to our own website and people who contact our team.</li>
      </ul></section>
      <section><h2>What we collect</h2><ul>
        <li>Account details: name, email or mobile number, and login information.</li>
        <li>Business details entered by owners: business name, address, services, staff names, logos and links.</li>
        <li>Customer submissions: star ratings, chosen services, review drafts, private feedback, and contact details only when the customer chooses to share them and agrees to be contacted.</li>
        <li>Staff attendance data entered by businesses, including check-in time and approximate location when a staff member checks in.</li>
        <li>Basic technical data such as page visits, QR scans and button clicks, used for counts and security (for example rate limits).</li>
      </ul></section>
      <section><h2>How we use it</h2><ul>
        <li>To provide the service: show review pages, create review drafts, deliver feedback and enquiries to the right business, and run CRM and attendance features.</li>
        <li>To keep the service safe: preventing abuse, spam and repeated submissions.</li>
        <li>To respond to enquiries sent to our team.</li>
      </ul>
      <p>AI features only use the information shown on screen and the business's own details. We do not sell personal data.</p></section>
      <section><h2>Who can see data</h2><p>Each business can only see its own data. Customer feedback, leads and customer records are visible only to that business and the staff it permits. Reviews are posted on Google by the customer themselves; we do not post on their behalf.</p></section>
      <section><h2>Service providers</h2><p>We use trusted cloud hosting, database and AI providers to run the service. They process data only to provide their services to us.</p></section>
      <section><h2>Retention</h2><p>Business data is kept while the account is active. Owners can delete feedback, leads and customers at any time, and can ask us to delete their account and data.</p></section>
      <section><h2>Your rights</h2><p>You can ask to access, correct or delete your personal data, or withdraw consent for being contacted, by emailing {COMPANY.email}. Customers of a business can also contact that business directly.</p></section>
      <section><h2>Changes</h2><p>We may update this policy. The date at the top shows the latest version.</p></section>
    </LegalPage>
  ),
});
