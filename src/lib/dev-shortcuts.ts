// API & Integrations Center: categories and the official fallback shortcut list.
// Live shortcut URLs come from the admin-editable developer_shortcuts table; these defaults are used only
// if that table cannot be read. Every link must be an https URL on the provider's own domain.

export type CenterCategory = { id: string; name: string; icon: string; description: string; docs: string; console: string | null; workspaceTab: string | null; provider: string | null };

export const CENTER_CATEGORIES: CenterCategory[] = [
  { id: "google-apis", name: "Google APIs", icon: "google", description: "Enable and manage Google APIs for your project", docs: "https://developers.google.com/apis-explorer", console: "https://console.cloud.google.com/apis/library", workspaceTab: null, provider: null },
  { id: "google-business-profile", name: "Google Business Profile", icon: "store", description: "Google My Business (GBP) review sync, profile edits, and reply publishing", docs: "https://developers.google.com/my-business", console: "https://business.google.com/", workspaceTab: "platforms", provider: "google_profile" },
  { id: "google-maps", name: "Google Maps", icon: "map", description: "Maps, geocoding and location display", docs: "https://developers.google.com/maps/documentation", console: "https://console.cloud.google.com/google/maps-apis", workspaceTab: null, provider: "google_places" },
  { id: "google-places", name: "Google Places API", icon: "pin", description: "Find places and look up Place IDs", docs: "https://developers.google.com/maps/documentation/places/web-service/overview", console: "https://console.cloud.google.com/google/maps-apis/apis/places-backend.googleapis.com", workspaceTab: null, provider: "google_places" },
  { id: "google-place-ids", name: "Google Place IDs", icon: "hash", description: "Save, verify and assign Place IDs per branch", docs: "https://developers.google.com/maps/documentation/places/web-service/place-id", console: "https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder", workspaceTab: null, provider: "google_places" },
  { id: "google-reviews", name: "Google Reviews", icon: "star", description: "Review links and synced Google My Business (GBP) reviews", docs: "https://developers.google.com/my-business/content/review-data", console: "https://business.google.com/", workspaceTab: "feedback", provider: "google_profile" },
  { id: "google-search-console", name: "Google Search Console", icon: "search", description: "Search performance and indexing", docs: "https://developers.google.com/webmaster-tools", console: "https://search.google.com/search-console/", workspaceTab: null, provider: "google_search_console" },
  { id: "google-analytics", name: "Google Analytics", icon: "chart", description: "Website and app analytics", docs: "https://developers.google.com/analytics", console: "https://analytics.google.com/", workspaceTab: null, provider: "google_analytics" },
  { id: "google-oauth", name: "Google OAuth", icon: "lock", description: "OAuth clients and consent screen", docs: "https://developers.google.com/identity/protocols/oauth2", console: "https://console.cloud.google.com/auth/overview", workspaceTab: null, provider: "google_oauth" },
  { id: "google-cloud-console", name: "Google Cloud Console", icon: "cloud", description: "Projects, credentials and billing", docs: "https://cloud.google.com/docs", console: "https://console.cloud.google.com/", workspaceTab: null, provider: null },
  { id: "meta-apis", name: "Meta APIs", icon: "share", description: "Apps for Facebook, Instagram and WhatsApp", docs: "https://developers.facebook.com/docs/", console: "https://developers.facebook.com/apps/", workspaceTab: null, provider: "meta" },
  { id: "facebook", name: "Facebook", icon: "share", description: "Pages, posts and recommendations", docs: "https://developers.facebook.com/docs/pages-api", console: "https://business.facebook.com/", workspaceTab: null, provider: "meta" },
  { id: "instagram", name: "Instagram", icon: "camera", description: "Instagram business publishing", docs: "https://developers.facebook.com/docs/instagram-platform", console: "https://business.facebook.com/", workspaceTab: null, provider: "meta" },
  { id: "whatsapp-business", name: "WhatsApp Business", icon: "message", description: "WhatsApp Cloud API messaging", docs: "https://developers.facebook.com/docs/whatsapp/", console: "https://business.facebook.com/wa/manage/", workspaceTab: null, provider: "whatsapp" },
  { id: "linkedin", name: "LinkedIn", icon: "briefcase", description: "LinkedIn pages and sharing", docs: "https://learn.microsoft.com/en-us/linkedin/", console: "https://www.linkedin.com/developers/", workspaceTab: null, provider: "linkedin" },
  { id: "youtube", name: "YouTube", icon: "play", description: "YouTube Data API", docs: "https://developers.google.com/youtube/v3", console: "https://console.cloud.google.com/apis/library/youtube.googleapis.com", workspaceTab: null, provider: "youtube" },
  { id: "payment-gateways", name: "Payment gateways", icon: "card", description: "Razorpay platform billing; business merchant accounts", docs: "https://razorpay.com/docs/api/", console: "https://dashboard.razorpay.com/", workspaceTab: "plan", provider: "razorpay" },
  { id: "email-smtp", name: "Email & SMTP", icon: "mail", description: "Outgoing email providers", docs: "https://resend.com/docs", console: null, workspaceTab: null, provider: "smtp" },
  { id: "sms", name: "SMS providers", icon: "phone", description: "Text message providers", docs: "https://www.twilio.com/docs/sms", console: "https://console.twilio.com/", workspaceTab: null, provider: "sms" },
  { id: "ai-providers", name: "AI providers", icon: "sparkles", description: "Business AI keys, models and routing", docs: "https://platform.openai.com/docs", console: null, workspaceTab: "aiconfig", provider: null },
  { id: "crm", name: "CRM integrations", icon: "users", description: "Customer records and automation", docs: "https://zapier.com/developer", console: null, workspaceTab: "crm", provider: "crm" },
  { id: "webhooks", name: "Webhooks", icon: "webhook", description: "Signed event delivery to your server", docs: "https://en.wikipedia.org/wiki/Webhook", console: null, workspaceTab: "integrations", provider: null },
  { id: "custom-apis", name: "Custom APIs", icon: "code", description: "Your own HTTPS endpoints and business REST API keys", docs: "https://developer.mozilla.org/en-US/docs/Web/HTTP", console: null, workspaceTab: "integrations", provider: "custom" },
];

export const CREDENTIAL_PROVIDERS: { id: string; label: string; testable: boolean }[] = [
  { id: "google_places", label: "Google Places / Maps API key", testable: true },
  { id: "google_oauth", label: "Google OAuth client", testable: false },
  { id: "google_analytics", label: "Google Analytics", testable: false },
  { id: "google_search_console", label: "Google Search Console", testable: false },
  { id: "meta", label: "Meta (Facebook / Instagram)", testable: false },
  { id: "whatsapp", label: "WhatsApp Business", testable: false },
  { id: "linkedin", label: "LinkedIn", testable: false },
  { id: "youtube", label: "YouTube Data API", testable: false },
  { id: "stripe", label: "Stripe", testable: false },
  { id: "razorpay", label: "Razorpay (merchant)", testable: false },
  { id: "smtp", label: "Email / SMTP", testable: false },
  { id: "sms", label: "SMS provider", testable: false },
  { id: "crm", label: "CRM", testable: false },
  { id: "custom", label: "Custom HTTPS API", testable: true },
];

export const SECRET_FIELDS = ["api_key", "client_secret", "access_token", "refresh_token"] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

const OFFICIAL_HOSTS = [
  "google.com", "googleapis.com", "cloud.google.com", "facebook.com", "linkedin.com", "stripe.com", "razorpay.com",
  "microsoft.com", "twilio.com", "resend.com", "openai.com", "zapier.com", "mozilla.org", "wikipedia.org",
];

/** Shortcut links must be https on an official provider domain (blocks javascript: and look-alike hosts). */
export function isOfficialShortcutUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return OFFICIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** Masks a secret for display: only the last four characters are ever shown. */
export function maskSecret(last4: string | undefined | null): string {
  return last4 ? `•••• ${last4}` : "—";
}

export type CredentialHealth = "ok" | "failed" | "untested" | "revoked" | "expired" | "expiring";
export function credentialHealth(c: { status: string; token_expires_at: string | null; revoked_at: string | null }, now: Date = new Date()): CredentialHealth {
  if (c.revoked_at || c.status === "revoked") return "revoked";
  if (c.token_expires_at) {
    const t = new Date(c.token_expires_at).getTime();
    if (t <= now.getTime()) return "expired";
    if (t - now.getTime() < 7 * 86400000) return "expiring";
  }
  if (c.status === "ok") return "ok";
  if (c.status === "failed") return "failed";
  return "untested";
}
