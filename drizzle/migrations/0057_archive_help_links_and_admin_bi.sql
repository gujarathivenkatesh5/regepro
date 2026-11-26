-- 1. Soft-delete / archive tracking on landing_pages, review_qr_codes, feedback
ALTER TABLE public.landing_pages
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz;

ALTER TABLE public.review_qr_codes
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz;

ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz;

-- 2. Verified coordinates & district on businesses (nullable, never fabricated)
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision,
  ADD COLUMN IF NOT EXISTS district text;

-- 3. Extend developer_shortcuts for Global Smart Configuration Helper
ALTER TABLE public.developer_shortcuts
  ADD COLUMN IF NOT EXISTS provider_slug text,
  ADD COLUMN IF NOT EXISTS field_type text,
  ADD COLUMN IF NOT EXISTS setup_docs_url text,
  ADD COLUMN IF NOT EXISTS help_text text,
  ADD COLUMN IF NOT EXISTS format_hint text;

INSERT INTO public.developer_shortcuts (key, category, label, description, url, position, active, provider_slug, field_type, setup_docs_url, help_text, format_hint)
VALUES
  ('google-place-id-finder', 'google', 'Find Google Place ID', 'Look up your business Place ID on Google Maps', 'https://developers.google.com/maps/documentation/places/web-service/place-id', 10, true, 'google_places', 'place_id', 'https://developers.google.com/maps/documentation/places/web-service/place-id', 'Search your business name on the Google Place ID Finder map and copy the Place ID starting with ChIJ.', 'ChIJ...'),
  ('google-maps-api-key', 'google', 'Get Google Maps API Key', 'Create or manage Google Maps & Places API keys', 'https://console.cloud.google.com/google/maps-apis/credentials', 11, true, 'google_maps', 'api_key', 'https://developers.google.com/maps/documentation/places/web-service/get-api-key', 'Open Google Cloud Console -> Google Maps Platform -> Credentials -> Create Credentials -> API key.', 'AIza...'),
  ('google-oauth-settings', 'google', 'Get Google OAuth Credentials', 'Create OAuth 2.0 Client ID and Client Secret', 'https://console.cloud.google.com/apis/credentials', 12, true, 'google_oauth', 'oauth', 'https://developers.google.com/identity/protocols/oauth2', 'Open Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth client ID.', 'xxxx.apps.googleusercontent.com'),
  ('google-business-profile', 'google', 'Open Google Business Profile', 'Manage your business listing and review link', 'https://business.google.com/', 13, true, 'google_gbp', 'review_link', 'https://support.google.com/business/answer/7035772', 'Open your Google Business Profile, click Ask for reviews, and copy your direct review link.', 'https://g.page/r/.../review'),
  ('ai-openai', 'ai', 'Get OpenAI API Key', 'Create an OpenAI Platform API key', 'https://platform.openai.com/api-keys', 30, true, 'openai', 'api_key', 'https://platform.openai.com/docs/quickstart', 'Sign in to OpenAI Platform -> API keys -> Create new secret key and paste it here.', 'sk-...'),
  ('ai-gemini', 'ai', 'Get Google Gemini API Key', 'Create a Gemini API key in Google AI Studio', 'https://aistudio.google.com/apikey', 31, true, 'gemini', 'api_key', 'https://ai.google.dev/gemini-api/docs/api-key', 'Open Google AI Studio -> Get API key -> Create API key.', 'AIza...'),
  ('ai-anthropic', 'ai', 'Get Anthropic API Key', 'Create a Claude API key in Anthropic Console', 'https://console.anthropic.com/settings/keys', 32, true, 'anthropic', 'api_key', 'https://docs.anthropic.com/en/api/getting-started', 'Open Anthropic Console -> Settings -> API Keys -> Create Key.', 'sk-ant-...'),
  ('ai-groq', 'ai', 'Get Groq API Key', 'Create a Groq Cloud API key', 'https://console.groq.com/keys', 33, true, 'groq', 'api_key', 'https://console.groq.com/docs/quickstart', 'Open Groq Console -> API Keys -> Create API Key.', 'gsk_...'),
  ('ai-deepseek', 'ai', 'Get DeepSeek API Key', 'Create a DeepSeek Platform API key', 'https://platform.deepseek.com/api_keys', 34, true, 'deepseek', 'api_key', 'https://api-docs.deepseek.com/', 'Open DeepSeek Platform -> API Keys -> Create new API key.', 'sk-...'),
  ('ai-mistral', 'ai', 'Get Mistral AI API Key', 'Create a Mistral Console API key', 'https://console.mistral.ai/api-keys/', 35, true, 'mistral', 'api_key', 'https://docs.mistral.ai/getting-started/quickstart/', 'Open Mistral Console -> API Keys -> Create new key.', 'mistral key'),
  ('ai-openrouter', 'ai', 'Get OpenRouter API Key', 'Create an OpenRouter API key', 'https://openrouter.ai/settings/keys', 36, true, 'openrouter', 'api_key', 'https://openrouter.ai/docs/quickstart', 'Open OpenRouter -> Keys -> Create Key.', 'sk-or-...'),
  ('ai-cohere', 'ai', 'Get Cohere API Key', 'Create a Cohere Dashboard API key', 'https://dashboard.cohere.com/api-keys', 37, true, 'cohere', 'api_key', 'https://docs.cohere.com/docs/the-cohere-platform', 'Open Cohere Dashboard -> API Keys -> New Trial or Production Key.', 'cohere key'),
  ('ai-together', 'ai', 'Get Together AI API Key', 'Create a Together AI API key', 'https://api.together.ai/settings/api-keys', 38, true, 'together', 'api_key', 'https://docs.together.ai/docs/quickstart', 'Open Together AI -> Settings -> API Keys.', 'together key'),
  ('ai-perplexity', 'ai', 'Get Perplexity API Key', 'Create a Perplexity API key', 'https://www.perplexity.ai/settings/api', 39, true, 'perplexity', 'api_key', 'https://docs.perplexity.ai/home', 'Open Perplexity Settings -> API -> Generate API Key.', 'pplx-...'),
  ('whatsapp-business-api', 'meta', 'WhatsApp Business Cloud API', 'Set up WhatsApp Cloud API tokens and phone number ID', 'https://developers.facebook.com/docs/whatsapp/cloud-api/', 50, true, 'whatsapp', 'api_key', 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started', 'Open Meta for Developers -> Your App -> WhatsApp -> API Setup to copy your permanent token and Phone Number ID.', 'EAAG...'),
  ('meta-instagram-api', 'meta', 'Instagram Platform API', 'Configure Instagram API app credentials', 'https://developers.facebook.com/docs/instagram-platform/', 51, true, 'instagram', 'api_key', 'https://developers.facebook.com/docs/instagram-platform/', 'Open Meta for Developers -> Your App -> Instagram to copy your App ID, Secret, and access token.', 'App ID / Token'),
  ('razorpay-api-keys', 'payments', 'Get Razorpay API Keys', 'Generate Razorpay Key ID and Key Secret', 'https://dashboard.razorpay.com/app/website-app-settings/api-keys', 60, true, 'razorpay', 'api_key', 'https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/', 'Open Razorpay Dashboard -> Account & Settings -> API Keys -> Generate Key.', 'rzp_live_... / rzp_test_...'),
  ('comm-twilio', 'communication', 'Open Twilio Console', 'Get Twilio Account SID and Auth Token', 'https://console.twilio.com/', 70, true, 'twilio', 'api_key', 'https://www.twilio.com/docs/usage/api', 'Open Twilio Console dashboard and copy your Account SID and Auth Token.', 'AC...'),
  ('comm-sendgrid', 'communication', 'Open SendGrid API Keys', 'Create a SendGrid email API key', 'https://app.sendgrid.com/settings/api_keys', 71, true, 'sendgrid', 'api_key', 'https://docs.sendgrid.com/ui/account-and-settings/api-keys', 'Open SendGrid -> Settings -> API Keys -> Create API Key.', 'SG....'),
  ('comm-brevo', 'communication', 'Open Brevo Dashboard', 'Create a Brevo SMTP or API key', 'https://app.brevo.com/', 72, true, 'brevo', 'api_key', 'https://developers.brevo.com/docs/getting-started', 'Open Brevo -> SMTP & API -> API Keys -> Generate a new API key.', 'xkeysib-...'),
  ('infra-cloudflare', 'infrastructure', 'Open Cloudflare Dashboard', 'Manage DNS records, domains, and tokens', 'https://dash.cloudflare.com/', 80, true, 'cloudflare', 'domain', 'https://developers.cloudflare.com/dns/', 'Open Cloudflare Dashboard -> select your domain -> DNS -> Records.', 'CNAME / TXT'),
  ('infra-firebase', 'infrastructure', 'Open Firebase Console', 'Manage Firebase project keys and messaging', 'https://console.firebase.google.com/', 81, true, 'firebase', 'api_key', 'https://firebase.google.com/docs', 'Open Firebase Console -> Project settings -> General or Service accounts.', 'Firebase key'),
  ('infra-aws', 'infrastructure', 'Open AWS Console', 'Manage AWS S3, SES, and IAM credentials', 'https://console.aws.amazon.com/', 82, true, 'aws', 'api_key', 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html', 'Open AWS Console -> IAM -> Users -> Security credentials -> Create access key.', 'AKIA...')
ON CONFLICT (key) DO UPDATE SET
  provider_slug = COALESCE(EXCLUDED.provider_slug, public.developer_shortcuts.provider_slug),
  field_type = COALESCE(EXCLUDED.field_type, public.developer_shortcuts.field_type),
  setup_docs_url = COALESCE(EXCLUDED.setup_docs_url, public.developer_shortcuts.setup_docs_url),
  help_text = COALESCE(EXCLUDED.help_text, public.developer_shortcuts.help_text),
  format_hint = COALESCE(EXCLUDED.format_hint, public.developer_shortcuts.format_hint),
  updated_at = now();

-- 4. Master Admin BI settings (configurable health rules & alert thresholds)
CREATE TABLE IF NOT EXISTS public.admin_bi_settings (
  id text PRIMARY KEY DEFAULT 'default',
  health_rules jsonb NOT NULL DEFAULT '{
    "healthyMin": 75,
    "attentionMin": 45,
    "atRiskMin": 20,
    "inactivityDays": 30,
    "lowUsageAiThreshold": 3
  }'::jsonb,
  alert_rules jsonb NOT NULL DEFAULT '{
    "failedPaymentsThreshold": 1,
    "pendingApprovalsThreshold": 1,
    "expiringDays": 7,
    "aiErrorRatePct": 20,
    "inactivityDays": 30,
    "channels": ["in_app"]
  }'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_bi_settings TO authenticated;
GRANT ALL ON public.admin_bi_settings TO service_role;

ALTER TABLE public.admin_bi_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage BI settings" ON public.admin_bi_settings;
CREATE POLICY "Admins manage BI settings"
  ON public.admin_bi_settings
  FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.admin_bi_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- 5. Save Master Admin widget layout per admin in user_preferences
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS admin_layout jsonb;

-- 6. Admin reject business RPC (with reason & audit log)
CREATE OR REPLACE FUNCTION public.admin_reject_business(_business_id text, _reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  UPDATE public.businesses
  SET account_status = 'suspended',
      updated_at = now()
  WHERE id = _business_id;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (
    auth.uid(),
    _business_id,
    'business.rejected',
    jsonb_build_object('reason', COALESCE(NULLIF(trim(_reason), ''), 'Rejected by Master Admin'))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reject_business(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reject_business(text, text) TO authenticated;
