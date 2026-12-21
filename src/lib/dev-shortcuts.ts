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
  { id: "custom", label: "Custom HTTPS API", testable: false },
];

export const SECRET_FIELDS = ["api_key", "client_secret", "access_token", "refresh_token"] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

export const META_FIELDS = [
  "client_id",
  "project_id",
  "account_id",
  "redirect_uri",
  "endpoint",
  "webhook_url",
  "scopes",
  "token_expires_at",
  "quota_limit",
] as const;
export type MetaField = (typeof META_FIELDS)[number];

export type FieldSpec<K extends string = string> = {
  key: K;
  label: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  fullWidth?: boolean;
};

export type ProviderFormSpec = {
  note: string;
  secrets: FieldSpec<SecretField>[];
  fields: FieldSpec<MetaField>[];
};

/**
 * Approved per-provider input fields so every provider shows only the real credentials
 * and settings it actually uses (never one generic form for every provider).
 */
export const PROVIDER_FORM_SPECS: Record<string, ProviderFormSpec> = {
  google_places: {
    note: "Requires a Google Cloud API key with Places API (New) enabled. Used for Place ID lookup and connection testing.",
    secrets: [
      { key: "api_key", label: "Places / Maps API Key", placeholder: "AIzaSy...", required: true, fullWidth: true },
    ],
    fields: [
      { key: "project_id", label: "Google Cloud Project ID", placeholder: "my-gcp-project" },
      { key: "quota_limit", label: "Usage quota (optional)", placeholder: "No limit" },
    ],
  },
  google_oauth: {
    note: "OAuth 2.0 Web Application credentials from Google Cloud Console. Use Developer applications for platform GBP/YouTube consent.",
    secrets: [
      { key: "client_secret", label: "Client Secret", placeholder: "GOCSPX-...", required: true, fullWidth: true },
    ],
    fields: [
      { key: "client_id", label: "Client ID", placeholder: "123456.apps.googleusercontent.com", required: true, fullWidth: true },
      { key: "project_id", label: "Google Cloud Project ID", placeholder: "my-gcp-project" },
      { key: "redirect_uri", label: "Authorized Redirect URI", placeholder: "https://yourdomain.com/api/public/oauth/..." },
      { key: "scopes", label: "OAuth Scopes (comma separated)", placeholder: "openid, email, profile", fullWidth: true },
    ],
  },
  google_analytics: {
    note: "Configure your GA4 Measurement ID / Property ID and Measurement Protocol secret or OAuth tokens.",
    secrets: [
      { key: "api_key", label: "Measurement Protocol API Secret", placeholder: "Optional for server events" },
      { key: "access_token", label: "OAuth Access Token", placeholder: "Optional" },
      { key: "refresh_token", label: "OAuth Refresh Token", placeholder: "Optional" },
    ],
    fields: [
      { key: "account_id", label: "GA4 Measurement / Property ID", placeholder: "G-XXXXXXXXXX or 123456789", required: true },
      { key: "client_id", label: "OAuth Client ID (optional)", placeholder: "...apps.googleusercontent.com" },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  google_search_console: {
    note: "Provide the verified Search Console property URL and OAuth credentials.",
    secrets: [
      { key: "client_secret", label: "OAuth Client Secret", placeholder: "GOCSPX-..." },
      { key: "access_token", label: "Access Token", placeholder: "Optional" },
      { key: "refresh_token", label: "Refresh Token", placeholder: "Optional" },
    ],
    fields: [
      { key: "account_id", label: "Verified Site Property", placeholder: "sc-domain:example.com", required: true, fullWidth: true },
      { key: "client_id", label: "OAuth Client ID", placeholder: "...apps.googleusercontent.com" },
      { key: "redirect_uri", label: "Authorized Redirect URI", placeholder: "https://" },
      { key: "scopes", label: "Scopes (comma separated)", placeholder: "https://www.googleapis.com/auth/webmasters.readonly", fullWidth: true },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  meta: {
    note: "Meta App credentials for Facebook Pages & Instagram. For owner OAuth sign-in, prefer Developer applications.",
    secrets: [
      { key: "client_secret", label: "App Secret", required: true },
      { key: "access_token", label: "System User / Page Access Token", placeholder: "Optional" },
    ],
    fields: [
      { key: "client_id", label: "App ID", placeholder: "Numeric Meta App ID", required: true },
      { key: "account_id", label: "Business Manager / Page ID", placeholder: "Optional" },
      { key: "redirect_uri", label: "Valid OAuth Redirect URI", placeholder: "https://" },
      { key: "webhook_url", label: "Webhook Callback URL", placeholder: "https://" },
      { key: "scopes", label: "Permissions (comma separated)", placeholder: "pages_show_list, pages_read_engagement", fullWidth: true },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  whatsapp: {
    note: "Meta WhatsApp Business Cloud API settings. Enter your permanent System User token, Phone Number ID, and WABA ID.",
    secrets: [
      { key: "access_token", label: "Permanent System User Access Token", placeholder: "EAAG...", required: true, fullWidth: true },
      { key: "client_secret", label: "App Secret (for webhook HMAC verification)", placeholder: "Optional" },
    ],
    fields: [
      { key: "account_id", label: "Phone Number ID", placeholder: "e.g. 105954558954427", required: true },
      { key: "project_id", label: "WhatsApp Business Account ID (WABA)", placeholder: "e.g. 102290129340398", required: true },
      { key: "client_id", label: "Meta App ID (optional)" },
      { key: "webhook_url", label: "Webhook Callback URL", placeholder: "https://" },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  linkedin: {
    note: "LinkedIn Developer App credentials. For owner OAuth sign-in, use Developer applications.",
    secrets: [
      { key: "client_secret", label: "Primary Client Secret", required: true },
      { key: "access_token", label: "Access Token (optional)" },
      { key: "refresh_token", label: "Refresh Token (optional)" },
    ],
    fields: [
      { key: "client_id", label: "Client ID", required: true },
      { key: "account_id", label: "Organization ID / URN", placeholder: "urn:li:organization:..." },
      { key: "redirect_uri", label: "Authorized Redirect URL", placeholder: "https://" },
      { key: "scopes", label: "OAuth Scopes (comma separated)", placeholder: "openid, profile", fullWidth: true },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  youtube: {
    note: "Use an API key for public YouTube Data API v3 reads, or OAuth credentials for channel-scoped access.",
    secrets: [
      { key: "api_key", label: "YouTube API Key", placeholder: "AIzaSy..." },
      { key: "client_secret", label: "OAuth Client Secret (optional)", placeholder: "GOCSPX-..." },
      { key: "refresh_token", label: "OAuth Refresh Token (optional)" },
    ],
    fields: [
      { key: "client_id", label: "OAuth Client ID (optional)", placeholder: "...apps.googleusercontent.com" },
      { key: "account_id", label: "Channel ID (optional)", placeholder: "UC..." },
      { key: "redirect_uri", label: "Authorized Redirect URI", placeholder: "https://" },
      { key: "scopes", label: "OAuth Scopes (comma separated)", placeholder: "https://www.googleapis.com/auth/youtube.readonly", fullWidth: true },
      { key: "quota_limit", label: "Daily quota limit (optional)", placeholder: "10000" },
    ],
  },
  stripe: {
    note: "Enter your Stripe Secret Key and Publishable Key. Add the Webhook Signing Secret if receiving Stripe events.",
    secrets: [
      { key: "api_key", label: "Secret Key", placeholder: "sk_live_... or sk_test_...", required: true },
      { key: "client_secret", label: "Webhook Signing Secret", placeholder: "whsec_..." },
    ],
    fields: [
      { key: "client_id", label: "Publishable Key", placeholder: "pk_live_... or pk_test_...", required: true },
      { key: "account_id", label: "Connected Account ID (optional)", placeholder: "acct_..." },
      { key: "webhook_url", label: "Webhook Endpoint URL", placeholder: "https://", fullWidth: true },
    ],
  },
  razorpay: {
    note: "Merchant Razorpay API keys. Platform-wide Razorpay billing stays managed via server environment variables.",
    secrets: [
      { key: "api_key", label: "Key Secret", required: true },
      { key: "client_secret", label: "Webhook Secret (optional)" },
    ],
    fields: [
      { key: "client_id", label: "Key ID", placeholder: "rzp_live_... or rzp_test_...", required: true },
      { key: "account_id", label: "Merchant ID (optional)" },
      { key: "webhook_url", label: "Webhook URL (optional)", placeholder: "https://", fullWidth: true },
    ],
  },
  smtp: {
    note: "Outgoing email API key or SMTP password, plus sender email address and optional API/host endpoint.",
    secrets: [
      { key: "api_key", label: "API Key / SMTP Password", placeholder: "re_... or app password", required: true, fullWidth: true },
    ],
    fields: [
      { key: "account_id", label: "From Email Address", placeholder: "noreply@yourdomain.com", required: true },
      { key: "client_id", label: "SMTP Username / Sender Name", placeholder: "Optional" },
      { key: "endpoint", label: "API Endpoint (HTTPS, optional)", placeholder: "https://api.resend.com" },
      { key: "quota_limit", label: "Daily send limit (optional)" },
    ],
  },
  sms: {
    note: "SMS gateway credentials (e.g. Twilio, MSG91, or compatible HTTPS gateway).",
    secrets: [
      { key: "api_key", label: "Auth Token / API Key", required: true, fullWidth: true },
    ],
    fields: [
      { key: "account_id", label: "Account SID / Sender ID", required: true },
      { key: "client_id", label: "From Number / DLT Template ID", placeholder: "Optional" },
      { key: "endpoint", label: "SMS API Endpoint (HTTPS)", placeholder: "https://api.twilio.com/..." },
      { key: "webhook_url", label: "Delivery Status Webhook", placeholder: "https://" },
      { key: "quota_limit", label: "Monthly SMS limit (optional)" },
    ],
  },
  crm: {
    note: "Connect an external CRM using its HTTPS base URL and API key or OAuth token.",
    secrets: [
      { key: "api_key", label: "API Key (optional)" },
      { key: "access_token", label: "OAuth Access Token (optional)" },
      { key: "refresh_token", label: "OAuth Refresh Token (optional)" },
    ],
    fields: [
      { key: "endpoint", label: "CRM API Base URL (HTTPS)", placeholder: "https://api.yourcrm.com/v1", required: true, fullWidth: true },
      { key: "account_id", label: "Account / Portal ID (optional)" },
      { key: "webhook_url", label: "Webhook URL (optional)", placeholder: "https://" },
      { key: "scopes", label: "Scopes (comma separated)", fullWidth: true },
      { key: "token_expires_at", label: "Token expires (optional)" },
    ],
  },
  custom: {
    note: "Custom HTTPS REST integration. Automatic server requests are disabled for custom addresses.",
    secrets: [
      { key: "api_key", label: "API Key (optional)" },
      { key: "access_token", label: "Bearer Access Token (optional)" },
      { key: "client_secret", label: "Signing / Client Secret (optional)" },
    ],
    fields: [
      { key: "endpoint", label: "HTTPS Base Endpoint", placeholder: "https://api.example.com/v1", required: true, fullWidth: true },
      { key: "webhook_url", label: "Webhook URL (optional)", placeholder: "https://" },
      { key: "scopes", label: "Permission Scopes (comma separated)", fullWidth: true },
      { key: "quota_limit", label: "Usage quota (optional)" },
    ],
  },
};

export function providerFormSpec(provider: string): ProviderFormSpec {
  return (
    PROVIDER_FORM_SPECS[provider] ?? {
      note: "Configure the approved credentials for this provider.",
      secrets: [
        { key: "api_key", label: "API key" },
        { key: "client_secret", label: "Client secret" },
      ],
      fields: [
        { key: "endpoint", label: "API endpoint", placeholder: "https://" },
        { key: "quota_limit", label: "Usage quota (optional)" },
      ],
    }
  );
}

const OFFICIAL_HOSTS = [
  "google.com", "googleapis.com", "cloud.google.com", "facebook.com", "linkedin.com", "stripe.com", "razorpay.com",
  "microsoft.com", "twilio.com", "resend.com", "openai.com", "zapier.com", "mozilla.org", "wikipedia.org",
  "anthropic.com", "groq.com", "deepseek.com", "mistral.ai", "openrouter.ai", "cohere.com", "together.ai",
  "perplexity.ai", "sendgrid.com", "brevo.com", "cloudflare.com",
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
