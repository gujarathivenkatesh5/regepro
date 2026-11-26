export interface ConfigHelpItem {
  key: string;
  providerSlug: string;
  label: string;
  actionLabel: string;
  url: string;
  docsUrl?: string | undefined;
  helpText: string;
  formatHint?: string | undefined;
  category: string;
}

export const DEFAULT_HELP_LINKS: ConfigHelpItem[] = [
  {
    key: "google-place-id-finder",
    providerSlug: "google_places",
    label: "Google Place ID",
    actionLabel: "Find Place ID",
    url: "https://developers.google.com/maps/documentation/places/web-service/place-id",
    docsUrl: "https://www.google.com/maps",
    helpText: "Search your business name on the Google Place ID Finder map, click your pin, and copy the Place ID (starts with ChIJ).",
    formatHint: "ChIJ...",
    category: "google",
  },
  {
    key: "google-maps-api-key",
    providerSlug: "google_maps",
    label: "Google Maps API Key",
    actionLabel: "Get API Key",
    url: "https://console.cloud.google.com/google/maps-apis/credentials",
    docsUrl: "https://developers.google.com/maps/documentation/places/web-service/get-api-key",
    helpText: "Open Google Cloud Console -> Google Maps Platform -> Credentials -> Create Credentials -> API key.",
    formatHint: "AIza...",
    category: "google",
  },
  {
    key: "google-business-profile",
    providerSlug: "google_gbp",
    label: "Google Business Profile",
    actionLabel: "Open Business Profile",
    url: "https://business.google.com/",
    docsUrl: "https://support.google.com/business/answer/7035772",
    helpText: "Open your Google Business Profile, click Ask for reviews, and copy your direct review link.",
    formatHint: "https://g.page/r/.../review",
    category: "google",
  },
  {
    key: "google-oauth-settings",
    providerSlug: "google_oauth",
    label: "Google OAuth",
    actionLabel: "Get Credentials",
    url: "https://console.cloud.google.com/apis/credentials",
    docsUrl: "https://developers.google.com/identity/protocols/oauth2",
    helpText: "Open Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth 2.0 Client ID.",
    formatHint: "xxxx.apps.googleusercontent.com",
    category: "google",
  },
  {
    key: "google-search-console",
    providerSlug: "google_search_console",
    label: "Google Search Console",
    actionLabel: "Open Search Console",
    url: "https://search.google.com/search-console/",
    helpText: "Add your domain property in Google Search Console to verify ownership and monitor indexing.",
    category: "google",
  },
  {
    key: "google-analytics",
    providerSlug: "google_analytics",
    label: "Google Analytics",
    actionLabel: "Open Analytics",
    url: "https://analytics.google.com/",
    helpText: "Open Google Analytics -> Admin -> Data Streams to copy your Measurement ID.",
    formatHint: "G-XXXXXXXXXX",
    category: "google",
  },
  {
    key: "ai-openai",
    providerSlug: "openai",
    label: "OpenAI",
    actionLabel: "Get API Key",
    url: "https://platform.openai.com/api-keys",
    docsUrl: "https://platform.openai.com/docs/quickstart",
    helpText: "Sign in to OpenAI Platform -> API keys -> Create new secret key and paste it here.",
    formatHint: "sk-...",
    category: "ai",
  },
  {
    key: "ai-gemini",
    providerSlug: "gemini",
    label: "Google Gemini",
    actionLabel: "Get API Key",
    url: "https://aistudio.google.com/apikey",
    docsUrl: "https://ai.google.dev/gemini-api/docs/api-key",
    helpText: "Open Google AI Studio -> Get API key -> Create API key.",
    formatHint: "AIza...",
    category: "ai",
  },
  {
    key: "ai-anthropic",
    providerSlug: "anthropic",
    label: "Anthropic Claude",
    actionLabel: "Get API Key",
    url: "https://console.anthropic.com/settings/keys",
    docsUrl: "https://docs.anthropic.com/en/api/getting-started",
    helpText: "Open Anthropic Console -> Settings -> API Keys -> Create Key.",
    formatHint: "sk-ant-...",
    category: "ai",
  },
  {
    key: "ai-groq",
    providerSlug: "groq",
    label: "Groq",
    actionLabel: "Get API Key",
    url: "https://console.groq.com/keys",
    docsUrl: "https://console.groq.com/docs/quickstart",
    helpText: "Open Groq Console -> API Keys -> Create API Key.",
    formatHint: "gsk_...",
    category: "ai",
  },
  {
    key: "ai-deepseek",
    providerSlug: "deepseek",
    label: "DeepSeek",
    actionLabel: "Get API Key",
    url: "https://platform.deepseek.com/api_keys",
    docsUrl: "https://api-docs.deepseek.com/",
    helpText: "Open DeepSeek Platform -> API Keys -> Create new API key.",
    formatHint: "sk-...",
    category: "ai",
  },
  {
    key: "ai-mistral",
    providerSlug: "mistral",
    label: "Mistral AI",
    actionLabel: "Get API Key",
    url: "https://console.mistral.ai/api-keys/",
    docsUrl: "https://docs.mistral.ai/getting-started/quickstart/",
    helpText: "Open Mistral Console -> API Keys -> Create new key.",
    category: "ai",
  },
  {
    key: "ai-openrouter",
    providerSlug: "openrouter",
    label: "OpenRouter",
    actionLabel: "Get API Key",
    url: "https://openrouter.ai/settings/keys",
    docsUrl: "https://openrouter.ai/docs/quickstart",
    helpText: "Open OpenRouter -> Keys -> Create Key.",
    formatHint: "sk-or-...",
    category: "ai",
  },
  {
    key: "ai-cohere",
    providerSlug: "cohere",
    label: "Cohere",
    actionLabel: "Get API Key",
    url: "https://dashboard.cohere.com/api-keys",
    docsUrl: "https://docs.cohere.com/docs/the-cohere-platform",
    helpText: "Open Cohere Dashboard -> API Keys -> New Key.",
    category: "ai",
  },
  {
    key: "ai-together",
    providerSlug: "together",
    label: "Together AI",
    actionLabel: "Get API Key",
    url: "https://api.together.ai/settings/api-keys",
    docsUrl: "https://docs.together.ai/docs/quickstart",
    helpText: "Open Together AI -> Settings -> API Keys.",
    category: "ai",
  },
  {
    key: "ai-perplexity",
    providerSlug: "perplexity",
    label: "Perplexity",
    actionLabel: "Get API Key",
    url: "https://www.perplexity.ai/settings/api",
    docsUrl: "https://docs.perplexity.ai/home",
    helpText: "Open Perplexity Settings -> API -> Generate API Key.",
    formatHint: "pplx-...",
    category: "ai",
  },
  {
    key: "whatsapp-business-api",
    providerSlug: "whatsapp",
    label: "WhatsApp Business Cloud API",
    actionLabel: "Open Developer Console",
    url: "https://developers.facebook.com/docs/whatsapp/cloud-api/",
    docsUrl: "https://developers.facebook.com/apps/",
    helpText: "Open Meta for Developers -> Your App -> WhatsApp -> API Setup to copy your token and Phone Number ID.",
    formatHint: "EAAG...",
    category: "meta",
  },
  {
    key: "meta-developers",
    providerSlug: "meta",
    label: "Meta Developers",
    actionLabel: "Open Developer Console",
    url: "https://developers.facebook.com/apps/",
    docsUrl: "https://developers.facebook.com/",
    helpText: "Open Meta for Developers -> My Apps -> select your app -> App settings -> Basic for App ID & Secret.",
    category: "meta",
  },
  {
    key: "meta-instagram-api",
    providerSlug: "instagram",
    label: "Instagram Platform API",
    actionLabel: "Setup Guide",
    url: "https://developers.facebook.com/docs/instagram-platform/",
    docsUrl: "https://developers.facebook.com/apps/",
    helpText: "Open Meta for Developers -> Your App -> Instagram to configure your app credentials and access token.",
    category: "meta",
  },
  {
    key: "razorpay-api-keys",
    providerSlug: "razorpay",
    label: "Razorpay API Keys",
    actionLabel: "Get API Keys",
    url: "https://dashboard.razorpay.com/app/website-app-settings/api-keys",
    docsUrl: "https://dashboard.razorpay.com/",
    helpText: "Open Razorpay Dashboard -> Account & Settings -> API Keys -> Generate Key.",
    formatHint: "rzp_live_... / rzp_test_...",
    category: "payments",
  },
  {
    key: "stripe-api-keys",
    providerSlug: "stripe",
    label: "Stripe API Keys",
    actionLabel: "Get API Keys",
    url: "https://dashboard.stripe.com/apikeys",
    docsUrl: "https://docs.stripe.com/keys",
    helpText: "Open Stripe Dashboard -> Developers -> API keys.",
    formatHint: "sk_live_... / pk_live_...",
    category: "payments",
  },
  {
    key: "comm-twilio",
    providerSlug: "twilio",
    label: "Twilio",
    actionLabel: "Open Twilio Console",
    url: "https://console.twilio.com/",
    docsUrl: "https://www.twilio.com/docs/usage/api",
    helpText: "Open Twilio Console dashboard and copy your Account SID and Auth Token.",
    formatHint: "AC...",
    category: "communication",
  },
  {
    key: "comm-sendgrid",
    providerSlug: "sendgrid",
    label: "SendGrid",
    actionLabel: "Get API Key",
    url: "https://app.sendgrid.com/settings/api_keys",
    docsUrl: "https://docs.sendgrid.com/ui/account-and-settings/api-keys",
    helpText: "Open SendGrid -> Settings -> API Keys -> Create API Key.",
    formatHint: "SG....",
    category: "communication",
  },
  {
    key: "comm-brevo",
    providerSlug: "brevo",
    label: "Brevo",
    actionLabel: "Get API Key",
    url: "https://app.brevo.com/",
    docsUrl: "https://developers.brevo.com/docs/getting-started",
    helpText: "Open Brevo -> SMTP & API -> API Keys -> Generate a new API key.",
    formatHint: "xkeysib-...",
    category: "communication",
  },
  {
    key: "infra-cloudflare",
    providerSlug: "cloudflare",
    label: "Cloudflare DNS",
    actionLabel: "Open Cloudflare",
    url: "https://dash.cloudflare.com/",
    docsUrl: "https://developers.cloudflare.com/dns/",
    helpText: "Open Cloudflare Dashboard -> select your domain -> DNS -> Records.",
    formatHint: "https://yourdomain.com",
    category: "infrastructure",
  },
];

const ALIASES: Record<string, string> = {
  google: "google_maps",
  google_gemini: "gemini",
  "google-gemini": "gemini",
  claude: "anthropic",
  meta_whatsapp: "whatsapp",
  sms: "twilio",
  smtp: "brevo",
  email: "sendgrid",
  razorpay_merchant: "razorpay",
  payments: "razorpay",
  domain: "cloudflare",
  website: "cloudflare",
};

export interface ShortcutOverride {
  key: string;
  provider_slug?: string | null;
  label: string;
  url: string;
  setup_docs_url?: string | null;
  help_text?: string | null;
  format_hint?: string | null;
  active?: boolean;
}

export function resolveHelpLink(providerOrKey: string, overrides?: ShortcutOverride[]): ConfigHelpItem | null {
  const raw = providerOrKey.trim().toLowerCase();
  if (!raw) return null;
  const normalized = ALIASES[raw] ?? raw;

  if (overrides?.length) {
    const dbMatch = overrides.find(
      (o) =>
        o.active !== false &&
        ((o.provider_slug && o.provider_slug.toLowerCase() === normalized) ||
          o.key.toLowerCase() === raw ||
          o.key.toLowerCase() === `ai-${normalized}`),
    );
    if (dbMatch && dbMatch.url.startsWith("https://")) {
      const fallback = DEFAULT_HELP_LINKS.find((d) => d.providerSlug === normalized || d.key === dbMatch.key);
      return {
        key: dbMatch.key,
        providerSlug: dbMatch.provider_slug || normalized,
        label: dbMatch.label,
        actionLabel: dbMatch.label,
        url: dbMatch.url,
        docsUrl: dbMatch.setup_docs_url || fallback?.docsUrl,
        helpText: dbMatch.help_text || fallback?.helpText || "Open the official provider dashboard to create or copy this credential.",
        formatHint: dbMatch.format_hint || fallback?.formatHint,
        category: fallback?.category || "other",
      };
    }
  }

  return (
    DEFAULT_HELP_LINKS.find(
      (d) =>
        d.providerSlug === normalized ||
        d.key === raw ||
        normalized.includes(d.providerSlug),
    ) ?? null
  );
}