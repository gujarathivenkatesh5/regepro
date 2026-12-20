-- =============================================================================
-- ReviewGeniePro — Complete Loyalty, Retention, Proximity & Footfall Growth Engine
-- Additive, idempotent, 100% wallet-independent (Apple/Google Wallet optional).
-- Reuses existing businesses, branches, customers, loyalty_* tables.
-- =============================================================================

-- 1. Branch proximity marketing & shared-loyalty settings
CREATE TABLE IF NOT EXISTS public.branch_marketing_zones (
  branch_id uuid PRIMARY KEY REFERENCES public.branches(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  proximity_enabled boolean NOT NULL DEFAULT false,
  radius_meters integer NOT NULL DEFAULT 500 CHECK (radius_meters BETWEEN 50 AND 50000),
  welcome_title text NOT NULL DEFAULT 'Welcome! You are nearby' CHECK (char_length(welcome_title) <= 120),
  welcome_message text NOT NULL DEFAULT 'Visit us today and enjoy your loyalty benefits.' CHECK (char_length(welcome_message) <= 300),
  loyalty_scope text NOT NULL DEFAULT 'shared' CHECK (loyalty_scope IN ('shared', 'branch_only')),
  max_alerts_per_week integer NOT NULL DEFAULT 2 CHECK (max_alerts_per_week BETWEEN 1 AND 7),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_branch_marketing_zones_biz ON public.branch_marketing_zones(business_id);

-- 2. Verified physical store visits (geofence entry alone NEVER creates a visit)
CREATE TABLE IF NOT EXISTS public.customer_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL DEFAULT '',
  verification_method text NOT NULL CHECK (verification_method IN ('staff_scan', 'customer_qr', 'staff_assisted', 'appointment', 'pos_verified')),
  campaign_id uuid,
  staff_id uuid,
  purchase_amount numeric(12,2),
  purchase_ref text NOT NULL DEFAULT '',
  loyalty_ref text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 300),
  idempotency_key text NOT NULL,
  visited_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_customer_visits_biz_time ON public.customer_visits(business_id, visited_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_visits_branch ON public.customer_visits(branch_id, visited_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_visits_campaign ON public.customer_visits(campaign_id);

-- 3. Explicit Customer Consent & Occasion Dates (privacy-first, India TRAI/WhatsApp aligned)
CREATE TABLE IF NOT EXISTS public.customer_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  transactional_enabled boolean NOT NULL DEFAULT true,
  promo_email boolean NOT NULL DEFAULT false,
  promo_sms boolean NOT NULL DEFAULT false,
  promo_whatsapp boolean NOT NULL DEFAULT false,
  promo_push boolean NOT NULL DEFAULT false,
  location_permission boolean NOT NULL DEFAULT false,
  proximity_marketing boolean NOT NULL DEFAULT false,
  festival_messages boolean NOT NULL DEFAULT false,
  birthday date,
  anniversary date,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  consent_source text NOT NULL DEFAULT 'portal',
  consented_at timestamptz,
  opted_out_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, customer_id)
);
CREATE INDEX IF NOT EXISTS idx_customer_consents_biz ON public.customer_consents(business_id);

-- 4. Footfall Growth Campaigns (18 templates)
CREATE TABLE IF NOT EXISTS public.footfall_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  template_key text NOT NULL DEFAULT 'custom',
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  objective text NOT NULL DEFAULT 'store_visit',
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  segment_id uuid,
  radius_meters integer CHECK (radius_meters IS NULL OR radius_meters BETWEEN 50 AND 50000),
  start_date date,
  end_date date,
  active_days integer[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}'::integer[],
  active_start_hour integer NOT NULL DEFAULT 8 CHECK (active_start_hour BETWEEN 0 AND 23),
  active_end_hour integer NOT NULL DEFAULT 22 CHECK (active_end_hour BETWEEN 0 AND 23),
  offer_title text NOT NULL DEFAULT '' CHECK (char_length(offer_title) <= 120),
  message_body text NOT NULL DEFAULT '' CHECK (char_length(message_body) <= 500),
  reward_summary text NOT NULL DEFAULT '' CHECK (char_length(reward_summary) <= 120),
  channels text[] NOT NULL DEFAULT '{in_app}'::text[],
  budget numeric(12,2) NOT NULL DEFAULT 0,
  freq_cap_days integer NOT NULL DEFAULT 7 CHECK (freq_cap_days BETWEEN 1 AND 365),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'ended')),
  estimated_reach integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_footfall_campaigns_biz ON public.footfall_campaigns(business_id, status);

-- 5. Dynamic Saved Customer Segments
CREATE TABLE IF NOT EXISTS public.customer_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 240),
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_segments_biz ON public.customer_segments(business_id);

-- 6. Editable Special Occasion & Festival Calendar (Indian + regional + custom)
CREATE TABLE IF NOT EXISTS public.occasion_calendar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'festival' CHECK (kind IN ('festival', 'birthday', 'anniversary', 'milestone', 'vip', 'custom')),
  month integer NOT NULL CHECK (month BETWEEN 1 AND 12),
  day integer NOT NULL CHECK (day BETWEEN 1 AND 31),
  message_template text NOT NULL DEFAULT '' CHECK (char_length(message_template) <= 400),
  reward_offer text NOT NULL DEFAULT '' CHECK (char_length(reward_offer) <= 120),
  channels text[] NOT NULL DEFAULT '{in_app,email}'::text[],
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_occasion_calendar_biz ON public.occasion_calendar(business_id, month, day);

-- 7. Geofence Event Audit Log (strict consent/permission evaluation — never auto-counts as visit)
CREATE TABLE IF NOT EXISTS public.geofence_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.footfall_campaigns(id) ON DELETE SET NULL,
  distance_meters integer NOT NULL,
  source text NOT NULL CHECK (source IN ('web_foreground', 'android_native', 'ios_native', 'manual_test')),
  decision text NOT NULL CHECK (decision IN (
    'eligible',
    'suppressed_no_consent',
    'suppressed_no_location',
    'suppressed_quiet_hours',
    'suppressed_freq_cap',
    'suppressed_duplicate',
    'suppressed_inactive'
  )),
  dedup_key text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, dedup_key)
);
CREATE INDEX IF NOT EXISTS idx_geofence_events_biz ON public.geofence_events(business_id, occurred_at DESC);

-- 8. Multi-Channel Notification Delivery Log (honest statuses, never fakes delivered)
CREATE TABLE IF NOT EXISTS public.loyalty_notification_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  campaign_id uuid REFERENCES public.footfall_campaigns(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('in_app', 'web_push', 'android_push', 'ios_push', 'email', 'sms', 'whatsapp', 'apple_wallet', 'google_wallet')),
  category text NOT NULL DEFAULT 'promotional' CHECK (category IN ('transactional', 'promotional')),
  recipient text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('queued', 'scheduled', 'sent', 'delivered', 'opened', 'clicked', 'failed', 'suppressed', 'unsubscribed')),
  provider_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_notif_log_biz ON public.loyalty_notification_log(business_id, created_at DESC);

-- 9. Event-Based Retention Automation Rules & Execution History
CREATE TABLE IF NOT EXISTS public.loyalty_automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  trigger_key text NOT NULL CHECK (trigger_key IN (
    'enrolled', 'first_visit', 'repeat_visit', 'stamp_added', 'points_added',
    'reward_unlocked', 'reward_redeemed', 'reward_expiring', 'birthday', 'anniversary',
    'inactive', 'membership_expiring', 'membership_renewed', 'geofence_entry',
    'campaign_started', 'referral_converted'
  )),
  delay_minutes integer NOT NULL DEFAULT 0 CHECK (delay_minutes BETWEEN 0 AND 43200),
  inactive_days integer CHECK (inactive_days IS NULL OR inactive_days BETWEEN 1 AND 365),
  action_type text NOT NULL CHECK (action_type IN ('send_in_app', 'send_email', 'send_sms', 'send_whatsapp', 'issue_points', 'issue_stamps', 'create_followup')),
  action_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  execution_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_auto_rules_biz ON public.loyalty_automation_rules(business_id, enabled);

CREATE TABLE IF NOT EXISTS public.loyalty_automation_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  rule_id uuid NOT NULL REFERENCES public.loyalty_automation_rules(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('executed', 'skipped_consent', 'skipped_cap', 'failed')),
  detail text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL,
  executed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_loyalty_auto_exec_biz ON public.loyalty_automation_executions(business_id, executed_at DESC);

-- Enable strict tenant-isolated RLS on every new table (anon fully revoked)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'branch_marketing_zones',
    'customer_visits',
    'customer_consents',
    'footfall_campaigns',
    'customer_segments',
    'occasion_calendar',
    'geofence_events',
    'loyalty_notification_log',
    'loyalty_automation_rules',
    'loyalty_automation_executions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_manage', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role)) WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role))',
      t || '_manage', t
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
