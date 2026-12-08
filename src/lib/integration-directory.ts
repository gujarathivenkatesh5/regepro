export const INTEGRATION_CATEGORIES = [
  "All categories",
  "AI providers",
  "Google",
  "Social media",
  "Messaging",
  "Payments & commerce",
  "Automation",
  "Review platforms",
] as const;

export type IntegrationCategory = Exclude<(typeof INTEGRATION_CATEGORIES)[number], "All categories">;
export type IntegrationMode = "built_in" | "ai_hub" | "google_profile" | "manual" | "business_auth" | "platform_billing" | "webhook" | "unsupported";
export type IntegrationEntry = { id: string; name: string; category: IntegrationCategory; mode: IntegrationMode; capability: string; setup: string };
export type IntegrationStatus = { label: string; tone: "success" | "neutral" | "pending" | "warning" };
export type IntegrationState = { canManageIntegrations?: boolean; googleAvailable?: boolean; googleConfigured?: boolean; googleLinked?: boolean; googleCheckFailed?: boolean; webhookCount?: number; apiKeyCount?: number };

const aiProviders = [
  ["openai", "OpenAI"], ["anthropic", "Anthropic Claude"], ["gemini", "Google Gemini"], ["google-ai-studio", "Google AI Studio"],
  ["deepseek", "DeepSeek"], ["mistral", "Mistral"], ["groq", "Groq"], ["cohere", "Cohere"], ["openrouter", "OpenRouter"],
  ["together", "Together AI"], ["fireworks", "Fireworks AI"], ["azure-openai", "Azure OpenAI"], ["aws-bedrock", "AWS Bedrock"],
  ["ollama", "Ollama"], ["custom-openai", "Custom OpenAI-compatible"],
] as const;

const reviewPlatforms = [
  ["bing-places", "Bing Places"], ["apple-business-connect", "Apple Business Connect"], ["yelp", "Yelp"], ["tripadvisor", "Tripadvisor"],
  ["trustpilot", "Trustpilot"], ["facebook-recommendations", "Facebook Recommendations"], ["foursquare", "Foursquare"],
  ["justdial", "Justdial"], ["indiamart", "IndiaMART"], ["sulekha", "Sulekha"], ["practo", "Practo"], ["zomato", "Zomato"],
  ["swiggy", "Swiggy"], ["makemytrip", "MakeMyTrip"], ["goibibo", "Goibibo"], ["magicpin", "Magicpin"],
  ["urban-company", "Urban Company"], ["g2", "G2"], ["capterra", "Capterra"], ["trustradius", "TrustRadius"],
  ["product-hunt", "Product Hunt"], ["booking-com", "Booking.com"], ["agoda", "Agoda"], ["expedia", "Expedia"],
  ["hotels-com", "Hotels.com"], ["airbnb", "Airbnb"], ["opentable", "OpenTable"], ["weddingwire", "WeddingWire"],
  ["zillow", "Zillow"], ["avvo", "Avvo"], ["healthgrades", "Healthgrades"], ["ratemds", "RateMDs"],
  ["glassdoor", "Glassdoor"], ["sitejabber", "Sitejabber"], ["amazon", "Amazon"], ["flipkart", "Flipkart"],
  ["shopify-reviews", "Shopify product reviews"], ["woocommerce-reviews", "WooCommerce product reviews"], ["etsy", "Etsy"],
] as const;

function makeEntries(category: IntegrationCategory, pairs: readonly (readonly [string, string])[], mode: IntegrationMode, capability: string, setup: string): IntegrationEntry[] {
  return pairs.map(([id, name]) => ({ id, name, category, mode, capability, setup }));
}

export const INTEGRATION_DIRECTORY: IntegrationEntry[] = [
  { id: "lovable-ai", name: "Built-in AI", category: "AI providers", mode: "built_in", capability: "AI writing and assistants", setup: "Availability and usage limits follow this business's plan." },
  ...makeEntries("AI providers", aiProviders.filter(([id]) => id !== "aws-bedrock" && id !== "ollama"), "ai_hub", "Bring-your-own AI key or compatible provider", "Configure provider keys and approved models in AI & API configuration. Compatible API formats only."),
  { id: "aws-bedrock", name: "AWS Bedrock", category: "AI providers", mode: "unsupported", capability: "No native signing adapter", setup: "This provider needs AWS request signing that the current AI adapters do not implement." },
  { id: "ollama", name: "Ollama", category: "AI providers", mode: "unsupported", capability: "Private/local endpoints are blocked", setup: "Local and private network addresses are rejected for safety." },
  { id: "google-business-profile", name: "Google Business Profile", category: "Google", mode: "google_profile", capability: "Review sync and owner-approved reply publishing", setup: "Each business connects its own Google account under Connected accounts and picks its location; shared platform accounts are never used." },
  ...makeEntries("Google", [["google-maps", "Google Maps Platform"], ["google-analytics", "Google Analytics 4"], ["google-search-console", "Google Search Console"], ["google-tag-manager", "Google Tag Manager"], ["google-ads", "Google Ads"], ["google-merchant-center", "Google Merchant Center"], ["google-oauth", "Per-business Google OAuth"]], "business_auth", "Account-specific Google API access", "A business-owned Google authorization and approved API scopes are required."),
  ...makeEntries("Social media", [["facebook-pages", "Facebook Pages"], ["instagram-business", "Instagram Business"], ["whatsapp-business", "WhatsApp Business Platform"], ["messenger", "Messenger"], ["threads", "Threads"], ["linkedin-pages", "LinkedIn Pages"], ["youtube", "YouTube"]], "business_auth", "Official account publishing or messaging", "Requires the business's own approved app authorization; no posts or messages are sent until connected."),
  ...makeEntries("Messaging", [["whatsapp-api", "WhatsApp Business API"], ["twilio", "Twilio"], ["telegram-bot-api", "Telegram Bot API"], ["gmail", "Gmail"], ["sendgrid", "SendGrid"], ["mailgun", "Mailgun"], ["resend", "Resend"], ["amazon-ses", "Amazon SES"], ["firebase-messaging", "Firebase Cloud Messaging"]], "business_auth", "Outbound messaging or notifications", "Requires business authorization, approved templates where applicable, and documented recipient consent."),
  ...makeEntries("Payments & commerce", [["stripe", "Stripe"], ["paypal", "PayPal"], ["cashfree", "Cashfree"], ["phonepe", "PhonePe"], ["payu", "PayU"], ["woocommerce", "WooCommerce"], ["shopify", "Shopify"]], "business_auth", "Business-owned checkout or commerce", "Requires a separate merchant account and the provider's approved API access."),
  { id: "razorpay", name: "Razorpay", category: "Payments & commerce", mode: "platform_billing", capability: "Platform subscription billing only", setup: "The platform uses Razorpay for Growth OS billing; this is not a connected merchant account for this business." },
  ...makeEntries("Automation", [["zapier", "Zapier"], ["make", "Make"], ["n8n", "n8n"], ["pabbly", "Pabbly Connect"]], "business_auth", "Third-party automation workflows", "Connect a business-owned automation account; no connection is currently configured."),
  { id: "custom-webhooks", name: "Custom webhooks", category: "Automation", mode: "webhook", capability: "Signed event delivery to your server", setup: "Create and test HTTPS endpoints below." },
  { id: "business-rest-api", name: "Business REST API", category: "Automation", mode: "webhook", capability: "Read business summary and add leads", setup: "Create a scoped API key below; permissions are enforced per key." },
  { id: "google-reviews", name: "Google Reviews", category: "Review platforms", mode: "google_profile", capability: "Live sync after the business connects its own Google account", setup: "Other review platforms use public links or manual CSV imports." },
  ...makeEntries("Review platforms", reviewPlatforms, "manual", "Public review link and manual CSV import", "No automated API connection is claimed for this platform."),
];

export function integrationStatus(entry: IntegrationEntry, state: IntegrationState = {}): IntegrationStatus {
  if (entry.mode === "google_profile") {
    if (state.googleCheckFailed) return { label: "Status unavailable", tone: "warning" };
    // googleAvailable/googleLinked describe this business's OWN Google connection, never a shared account.
    if (state.googleAvailable && state.googleLinked) return { label: "Connected", tone: "success" };
    if (state.googleAvailable) return { label: "Choose your Google location", tone: "pending" };
    if (state.googleConfigured === false) return { label: "Waiting for platform setup", tone: "pending" };
    return { label: "Connect your Google account", tone: "pending" };
  }
  if (entry.mode === "built_in") return { label: "Built in", tone: "success" };
  if (entry.mode === "ai_hub") return { label: "Managed in AI hub", tone: "neutral" };
  if (entry.mode === "manual") return { label: "Manual link / import", tone: "neutral" };
  if (entry.mode === "platform_billing") return { label: "Platform billing only", tone: "neutral" };
  if (entry.mode === "unsupported") return { label: "No live adapter", tone: "warning" };
  if (entry.mode === "webhook") {
    if (!state.canManageIntegrations) return { label: "Integration permission required", tone: "pending" };
    const count = entry.id === "business-rest-api" ? state.apiKeyCount ?? 0 : state.webhookCount ?? 0;
    return count > 0 ? { label: "Configured", tone: "success" } : { label: "Configure below", tone: "pending" };
  }
  return { label: "Business account & approval needed", tone: "pending" };
}

export function searchIntegrations(query: string, category: string): IntegrationEntry[] {
  const q = query.trim().toLowerCase();
  return INTEGRATION_DIRECTORY.filter((entry) =>
    (category === "All categories" || entry.category === category)
    && (!q || `${entry.name} ${entry.category} ${entry.capability} ${entry.setup}`.toLowerCase().includes(q)),
  );
}