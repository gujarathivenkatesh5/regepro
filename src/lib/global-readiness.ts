// Worldwide All-in-One capability readiness catalog (powers the Global Expansion tracker in Finance).
export type CapabilityStatus = "live" | "foundation" | "planned";

export type WorldwideCapability = {
  id: string;
  area: string;
  title: string;
  summary: string;
  status: CapabilityStatus;
  priority: "P0" | "P1" | "P2" | "P3";
};

export const WORLDWIDE_CAPABILITIES: readonly WorldwideCapability[] = [
  {
    id: "global_tax",
    area: "Finance & Tax",
    title: "Global Tax Engine (GST / VAT / Sales Tax)",
    summary:
      "Inclusive/exclusive math, CGST/SGST/IGST, Canada GST+PST, B2B reverse charge, 16 country presets.",
    status: "live",
    priority: "P0",
  },
  {
    id: "multi_currency",
    area: "Finance & Tax",
    title: "Multi-Currency Converter & Formatting",
    summary: "ISO 4217 native formatting for 30+ countries plus FX reference conversion previews.",
    status: "live",
    priority: "P0",
  },
  {
    id: "payment_links",
    area: "Finance & Tax",
    title: "Stripe / PayPal / UPI Payment Links",
    summary:
      "Shareable checkout links for invoices, deposits, bookings, and quotes with webhook settlement.",
    status: "foundation",
    priority: "P0",
  },
  {
    id: "recurring_invoices",
    area: "Finance & Tax",
    title: "Recurring Invoices & Automated Dunning",
    summary: "Auto-bill retainers, AMCs, and memberships with scheduled overdue payment reminders.",
    status: "foundation",
    priority: "P0",
  },
  {
    id: "unified_inbox",
    area: "Communication",
    title: "Unified Omnichannel Team Inbox",
    summary:
      "WhatsApp, SMS, Email, Instagram/Facebook DMs, Web Chat, and Reviews in one thread with AI co-pilot.",
    status: "foundation",
    priority: "P0",
  },
  {
    id: "rtl_i18n",
    area: "Global & Compliance",
    title: "Full Dashboard i18n & RTL Support",
    summary:
      "Arabic, Hebrew, Urdu RTL layouts plus Spanish, French, German, Portuguese, Hindi, and Japanese.",
    status: "foundation",
    priority: "P1",
  },
  {
    id: "consent_vault",
    area: "Global & Compliance",
    title: "GDPR / CCPA / DPDP Consent Vault",
    summary:
      "Granular opt-in timestamps, cookie preferences, ZIP data export, and right-to-be-forgotten workflow.",
    status: "foundation",
    priority: "P1",
  },
  {
    id: "e_invoicing",
    area: "Global & Compliance",
    title: "E-Invoicing (ZATCA / Peppol / IRP / MTD)",
    summary:
      "Export compliant fiscal payloads for Saudi Arabia, EU/AU/SG, India, and the United Kingdom.",
    status: "planned",
    priority: "P1",
  },
  {
    id: "client_portal",
    area: "Clients & Sales",
    title: "Client Portal & Audit-Trailed E-Signatures",
    summary:
      "Self-serve quotes, waivers, contracts with IP/timestamp/SHA-256 signature logs, and deposit payments.",
    status: "live",
    priority: "P1",
  },
  {
    id: "visual_automations",
    area: "AI & Automation",
    title: "Visual Automation Playbooks",
    summary:
      "Missed-call text-back, no-show recovery, 60-day win-back, and post-visit review + loyalty flows.",
    status: "foundation",
    priority: "P1",
  },
  {
    id: "embed_widgets",
    area: "Growth & Web",
    title: "Embeddable Website Widgets",
    summary:
      "1-line script embeds for booking, web chat, live review wall, waitlist, and loyalty join card.",
    status: "live",
    priority: "P1",
  },
  {
    id: "accounting_sync",
    area: "Ecosystem",
    title: "QuickBooks / Xero / Zoho / Tally Exports",
    summary: "Double-entry journals, CSV bank reconciliation, and accounting sync adapters.",
    status: "foundation",
    priority: "P2",
  },
  {
    id: "public_api",
    area: "Ecosystem",
    title: "Public REST API v1 & Signed Webhooks",
    summary:
      "Scoped API keys, interactive OpenAPI docs, webhook retry logs, and Zapier/Make/n8n recipes.",
    status: "foundation",
    priority: "P2",
  },
  {
    id: "receipt_ocr",
    area: "AI & Automation",
    title: "AI Expense Receipt OCR",
    summary:
      "Upload receipt photos to extract merchant, date, tax, and total directly into draft expenses.",
    status: "planned",
    priority: "P2",
  },
  {
    id: "hq_rollup",
    area: "Enterprise",
    title: "Multi-Currency HQ Franchise Roll-Up",
    summary: "Consolidated P&L across international branches converted into HQ reporting currency.",
    status: "planned",
    priority: "P2",
  },
  {
    id: "social_oauth",
    area: "Growth & Web",
    title: "Direct Social Scheduling & Short Links",
    summary:
      "OAuth publishing for Meta, GBP Posts, LinkedIn, YouTube Shorts, plus branded UTM short links.",
    status: "foundation",
    priority: "P3",
  },
];

export function capabilityProgress(items: readonly WorldwideCapability[] = WORLDWIDE_CAPABILITIES) {
  const live = items.filter((i) => i.status === "live").length;
  const foundation = items.filter((i) => i.status === "foundation").length;
  const planned = items.filter((i) => i.status === "planned").length;
  return { total: items.length, live, foundation, planned };
}
