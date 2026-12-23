-- =============================================================================
-- 23-ad-tracking.sql
-- Universal Advertising Pixel, Conversion API & Marketing Attribution System
-- Additive, idempotent, backward-compatible. Strictly Master Admin / service_role.
-- Active domain default: https://reviewgeniepro.in ONLY (never reviewgeniepro.app).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ad_tracking_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  allowed_domains text[] NOT NULL DEFAULT ARRAY['reviewgeniepro.in']::text[],
  tracking_enabled boolean NOT NULL DEFAULT true,
  consent_mode text NOT NULL DEFAULT 'banner_opt_in'
    CHECK (consent_mode IN ('banner_opt_in', 'banner_opt_out', 'essential_only')),
  attribution_window_days integer NOT NULL DEFAULT 30
    CHECK (attribution_window_days BETWEEN 1 AND 180),
  event_retention_days integer NOT NULL DEFAULT 180
    CHECK (event_retention_days BETWEEN 7 AND 730),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO public.ad_tracking_settings (id, allowed_domains, tracking_enabled, consent_mode)
VALUES (1, ARRAY['reviewgeniepro.in']::text[], true, 'banner_opt_in')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ad_platform_integrations (
  platform text PRIMARY KEY
    CHECK (platform IN ('meta', 'google_ga4', 'google_ads', 'tiktok', 'linkedin', 'snapchat', 'x', 'microsoft', 'custom')),
  display_name text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  browser_enabled boolean NOT NULL DEFAULT true,
  server_enabled boolean NOT NULL DEFAULT false,
  pixel_id text NOT NULL DEFAULT '',
  conversion_id text NOT NULL DEFAULT '',
  ad_account_id text NOT NULL DEFAULT '',
  test_event_code text NOT NULL DEFAULT '',
  event_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  config_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_ciphertext text,
  secret_iv text,
  secret_last4 text,
  status text NOT NULL DEFAULT 'pending_setup'
    CHECK (status IN ('pending_setup', 'configured', 'verified', 'error')),
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_test_error text,
  last_event_at timestamptz,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO public.ad_platform_integrations (platform, display_name)
VALUES
  ('meta', 'Meta (Facebook & Instagram)'),
  ('google_ga4', 'Google Analytics 4 (GA4)'),
  ('google_ads', 'Google Ads'),
  ('tiktok', 'TikTok'),
  ('linkedin', 'LinkedIn'),
  ('snapchat', 'Snapchat'),
  ('x', 'X (Twitter)'),
  ('microsoft', 'Microsoft Advertising (UET)'),
  ('custom', 'Custom Ad Network / Webhook')
ON CONFLICT (platform) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ad_attributions (
  visitor_id text PRIMARY KEY CHECK (char_length(visitor_id) BETWEEN 8 AND 100),
  first_touch jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_touch jsonb NOT NULL DEFAULT '{}'::jsonb,
  consent_status text NOT NULL DEFAULT 'unknown'
    CHECK (consent_status IN ('granted', 'denied', 'unknown')),
  consent_updated_at timestamptz,
  user_id uuid,
  business_id text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ad_attributions_user_id
  ON public.ad_attributions (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ad_attributions_business_id
  ON public.ad_attributions (business_id) WHERE business_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ad_attributions_last_seen
  ON public.ad_attributions (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.ad_conversion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 4 AND 128),
  event_name text NOT NULL CHECK (char_length(event_name) BETWEEN 2 AND 80),
  domain text NOT NULL CHECK (char_length(domain) BETWEEN 3 AND 253),
  visitor_id text,
  user_id uuid,
  business_id text,
  payment_id uuid,
  source text NOT NULL CHECK (source IN ('browser', 'server', 'webhook', 'test')),
  platform_channel text NOT NULL DEFAULT 'unknown'
    CHECK (platform_channel IN ('paid', 'organic', 'referral', 'direct', 'unknown')),
  ad_platform text NOT NULL DEFAULT '',
  utm_source text NOT NULL DEFAULT '',
  utm_medium text NOT NULL DEFAULT '',
  utm_campaign text NOT NULL DEFAULT '',
  utm_content text NOT NULL DEFAULT '',
  utm_term text NOT NULL DEFAULT '',
  click_id text NOT NULL DEFAULT '',
  click_id_type text NOT NULL DEFAULT '',
  page_path text NOT NULL DEFAULT '',
  referrer text NOT NULL DEFAULT '',
  value_paise bigint,
  currency text NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
  is_revenue_verified boolean NOT NULL DEFAULT false,
  consent_granted boolean NOT NULL DEFAULT false,
  payload_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ad_conversion_events_dedup_uniq UNIQUE (event_id, event_name, source)
);

CREATE INDEX IF NOT EXISTS idx_ad_conversion_events_occurred
  ON public.ad_conversion_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_conversion_events_name
  ON public.ad_conversion_events (event_name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_conversion_events_campaign
  ON public.ad_conversion_events (utm_source, utm_campaign) WHERE utm_campaign <> '';
CREATE INDEX IF NOT EXISTS idx_ad_conversion_events_payment
  ON public.ad_conversion_events (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ad_conversion_events_business
  ON public.ad_conversion_events (business_id) WHERE business_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ad_event_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversion_event_id uuid NOT NULL REFERENCES public.ad_conversion_events(id) ON DELETE CASCADE,
  platform text NOT NULL,
  event_id text NOT NULL,
  event_name text NOT NULL,
  provider_event_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'retrying', 'skipped_no_creds', 'skipped_no_consent', 'skipped_unsupported')),
  attempts integer NOT NULL DEFAULT 0,
  http_status integer,
  response_excerpt text,
  error_message text,
  request_payload_sanitized jsonb NOT NULL DEFAULT '{}'::jsonb,
  sent_at timestamptz,
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ad_event_deliveries_event_platform_uniq UNIQUE (conversion_event_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_ad_event_deliveries_status
  ON public.ad_event_deliveries (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_event_deliveries_platform
  ON public.ad_event_deliveries (platform, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ad_campaign_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL,
  date date NOT NULL,
  campaign_id text NOT NULL DEFAULT '',
  campaign_name text NOT NULL DEFAULT '',
  adset_id text NOT NULL DEFAULT '',
  adset_name text NOT NULL DEFAULT '',
  ad_id text NOT NULL DEFAULT '',
  ad_name text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'INR',
  impressions bigint NOT NULL DEFAULT 0,
  reach bigint NOT NULL DEFAULT 0,
  clicks bigint NOT NULL DEFAULT 0,
  spend_minor bigint NOT NULL DEFAULT 0,
  leads integer NOT NULL DEFAULT 0,
  purchases integer NOT NULL DEFAULT 0,
  revenue_minor bigint NOT NULL DEFAULT 0,
  synced_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ad_campaign_metrics_uniq UNIQUE (platform, date, campaign_id, adset_id, ad_id)
);

CREATE INDEX IF NOT EXISTS idx_ad_campaign_metrics_date
  ON public.ad_campaign_metrics (date DESC, platform);

-- =============================================================================
-- Strict Row Level Security: Master Admin ONLY (zero owner/staff/anon access)
-- =============================================================================
ALTER TABLE public.ad_tracking_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_platform_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_conversion_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_event_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaign_metrics ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ad_tracking_settings FROM anon, authenticated;
REVOKE ALL ON public.ad_platform_integrations FROM anon, authenticated;
REVOKE ALL ON public.ad_attributions FROM anon, authenticated;
REVOKE ALL ON public.ad_conversion_events FROM anon, authenticated;
REVOKE ALL ON public.ad_event_deliveries FROM anon, authenticated;
REVOKE ALL ON public.ad_campaign_metrics FROM anon, authenticated;

GRANT ALL ON public.ad_tracking_settings TO service_role;
GRANT ALL ON public.ad_platform_integrations TO service_role;
GRANT ALL ON public.ad_attributions TO service_role;
GRANT ALL ON public.ad_conversion_events TO service_role;
GRANT ALL ON public.ad_event_deliveries TO service_role;
GRANT ALL ON public.ad_campaign_metrics TO service_role;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ad_tracking_settings',
    'ad_platform_integrations',
    'ad_attributions',
    'ad_conversion_events',
    'ad_event_deliveries',
    'ad_campaign_metrics'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "master_admin_only_all" ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY "master_admin_only_all" ON public.%I FOR ALL TO authenticated USING (public.has_role(auth.uid(), ''admin''::public.app_role)) WITH CHECK (public.has_role(auth.uid(), ''admin''::public.app_role));',
      tbl
    );
  END LOOP;
END $$;
