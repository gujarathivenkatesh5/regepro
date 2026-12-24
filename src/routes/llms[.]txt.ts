import { createFileRoute } from "@tanstack/react-router";
import { liveCatalog } from "@/lib/catalog";
import { BLOG_POSTS } from "@/lib/blog";
import { PUBLIC_PLANS, mergePlanPrices, planPriceLabel, type PublicPlan } from "@/lib/pricing";
import { publicPlanPrices } from "@/lib/pricing.functions";
import { COMPANY } from "@/lib/company";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

/** Plain-text guide for AI assistants: only public pages and facts already shown on the site. No private data or internal endpoints. */
export function llmsText(plans: PublicPlan[] = PUBLIC_PLANS): string {
  const lines: string[] = [
    `# ${SITE_NAME}`, "",
    `> ${SITE_NAME} is an all-in-one platform for businesses worldwide: genuine Google review collection with AI drafting (no review gating), review replies, QR codes, leads and CRM, quotations, bookings, staff attendance and payroll preparation, landing pages and marketing tools.`, "",
    `Operated by ${COMPANY.proprietor} (${COMPANY.brand}), ${COMPANY.city}, ${COMPANY.region}, ${COMPANY.country}. Contact: ${COMPANY.email}, ${COMPANY.phone}.`, "",
    "## Main pages",
    `- [Home](${SITE_URL}/): overview of the platform`,
    `- [Features](${SITE_URL}/features): what the platform does`,
    `- [Pricing](${SITE_URL}/pricing): plans and prices in Indian rupees`,
    `- [Industries](${SITE_URL}/industries): how it fits different business types`,
    `- [Products](${SITE_URL}/products): every product and service`,
    `- [FAQ](${SITE_URL}/faq): common questions`,
    `- [Email, SMS & WhatsApp Marketing Guide](${SITE_URL}/marketing-guide): complete public handbook for businesses, agencies, affiliates, student ambassadors, and marketing teams`,
    `- [Partners](${SITE_URL}/partners) · [Affiliate Programme](${SITE_URL}/affiliate-program)`,
    `- [About](${SITE_URL}/about) · [Contact](${SITE_URL}/contact)`,
    `- [Privacy](${SITE_URL}/privacy) · [Terms](${SITE_URL}/terms) · [Refund policy](${SITE_URL}/refund-policy)`, "",
    "## Plans",
    ...plans.map((p) => `- ${p.name}: ${planPriceLabel(p)}${p.tagline ? ` — ${p.tagline}` : ""}`), "",
    "## Products",
    ...liveCatalog().map((c) => `- [${c.name}](${SITE_URL}/products/${c.slug}): ${c.tagline}`), "",
    "## Guides",
    ...BLOG_POSTS.map((b) => `- [${b.title}](${SITE_URL}/blog/${b.slug}): ${b.description}`), "",
  ];
  return lines.join("\n");
}

export const Route = createFileRoute("/llms.txt")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const live = await publicPlanPrices();
        const plans = live.length
          ? mergePlanPrices(PUBLIC_PLANS, live).filter((p) => p.active && p.isPublic !== false)
          : PUBLIC_PLANS;
        return new Response(llmsText(plans), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
      },
    },
  },
});
