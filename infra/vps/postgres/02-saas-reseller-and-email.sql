-- =============================================================================
-- ReviewGeniePro — Complete SaaS White-Label Reseller Model & Email Logs
-- Additive migration extending existing public.business_groups (agency/enterprise).
-- Strictly preserves tenant isolation via PostgreSQL RLS.
-- Safe and idempotent to re-run.
-- =============================================================================

-- 1. Transactional & Auth Email Delivery Audit Log
CREATE TABLE IF NOT EXISTS public.email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient text NOT NULL CHECK (char_length(recipient) <= 255),
  subject text NOT NULL CHECK (char_length(subject) <= 300),
  template text NOT NULL DEFAULT 'custom' CHECK (char_length(template) <= 80),
  provider text NOT NULL DEFAULT 'smtp' CHECK (provider IN ('smtp', 'resend', 'queue', 'none')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  message_id text,
  error text,
  group_id uuid REFERENCES public.business_groups(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_email_logs_created_at ON public.email_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_group_id ON public.email_logs (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_logs_status ON public.email_logs (status);

ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "email_logs admin read" ON public.email_logs;
CREATE POLICY "email_logs admin read" ON public.email_logs
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('activity.view'));

DROP POLICY IF EXISTS "email_logs org read" ON public.email_logs;
CREATE POLICY "email_logs org read" ON public.email_logs
  FOR SELECT TO authenticated
  USING (group_id IS NOT NULL AND public.org_role(group_id) IN ('owner', 'admin'));

-- 2. Reseller & White-Label Settings (1:1 extension of public.business_groups)
CREATE TABLE IF NOT EXISTS public.reseller_settings (
  group_id uuid PRIMARY KEY REFERENCES public.business_groups(id) ON DELETE CASCADE,
  custom_domain text NOT NULL DEFAULT '' CHECK (char_length(custom_domain) <= 253),
  domain_verify_token text NOT NULL DEFAULT ('rgp-verify-' || encode(extensions.gen_random_bytes(12), 'hex')),
  domain_status text NOT NULL DEFAULT 'none' CHECK (domain_status IN ('none', 'pending', 'verified', 'failed')),
  domain_verified_at timestamptz,
  domain_last_error text NOT NULL DEFAULT '',
  hide_powered_by boolean NOT NULL DEFAULT false,
  support_email text NOT NULL DEFAULT '' CHECK (char_length(support_email) <= 255),
  support_whatsapp text NOT NULL DEFAULT '' CHECK (char_length(support_whatsapp) <= 30),
  terms_url text NOT NULL DEFAULT '' CHECK (char_length(terms_url) <= 500),
  privacy_url text NOT NULL DEFAULT '' CHECK (char_length(privacy_url) <= 500),
  welcome_message text NOT NULL DEFAULT '' CHECK (char_length(welcome_message) <= 1000),
  seat_limit integer NOT NULL DEFAULT 10 CHECK (seat_limit >= 1 AND seat_limit <= 10000),
  wholesale_per_seat_paise integer NOT NULL DEFAULT 29900 CHECK (wholesale_per_seat_paise >= 0 AND wholesale_per_seat_paise <= 100000000),
  default_currency text NOT NULL DEFAULT 'INR' CHECK (char_length(default_currency) = 3),
  smtp_from_name text NOT NULL DEFAULT '' CHECK (char_length(smtp_from_name) <= 120),
  smtp_from_email text NOT NULL DEFAULT '' CHECK (char_length(smtp_from_email) <= 255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reseller_settings_custom_domain_uniq
  ON public.reseller_settings (lower(custom_domain))
  WHERE custom_domain <> '';

ALTER TABLE public.reseller_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reseller_settings org manage" ON public.reseller_settings;
CREATE POLICY "reseller_settings org manage" ON public.reseller_settings
  FOR ALL TO authenticated
  USING (public.org_role(group_id) IN ('owner', 'admin') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'))
  WITH CHECK (public.org_role(group_id) IN ('owner', 'admin') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'));

DROP POLICY IF EXISTS "reseller_settings org read" ON public.reseller_settings;
CREATE POLICY "reseller_settings org read" ON public.reseller_settings
  FOR SELECT TO authenticated
  USING (public.org_role(group_id) IS NOT NULL OR public.has_platform_permission('businesses.view'));

-- 3. Reseller Custom Retail Plans (Agency packages resold to local businesses)
CREATE TABLE IF NOT EXISTS public.reseller_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.business_groups(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) >= 1 AND char_length(name) <= 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  monthly_price_paise integer NOT NULL DEFAULT 149900 CHECK (monthly_price_paise >= 0 AND monthly_price_paise <= 100000000),
  annual_price_paise integer NOT NULL DEFAULT 1499000 CHECK (annual_price_paise >= 0 AND annual_price_paise <= 1200000000),
  wholesale_cost_paise integer NOT NULL DEFAULT 29900 CHECK (wholesale_cost_paise >= 0 AND wholesale_cost_paise <= 100000000),
  included_ai_credits integer NOT NULL DEFAULT 500 CHECK (included_ai_credits >= 0 AND included_ai_credits <= 1000000),
  included_locations integer NOT NULL DEFAULT 1 CHECK (included_locations >= 1 AND included_locations <= 1000),
  badge text NOT NULL DEFAULT '' CHECK (char_length(badge) <= 40),
  features text[] NOT NULL DEFAULT ARRAY[]::text[],
  active boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reseller_plans_group_id ON public.reseller_plans (group_id, position);

ALTER TABLE public.reseller_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reseller_plans org manage" ON public.reseller_plans;
CREATE POLICY "reseller_plans org manage" ON public.reseller_plans
  FOR ALL TO authenticated
  USING (public.org_role(group_id) IN ('owner', 'admin') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'))
  WITH CHECK (public.org_role(group_id) IN ('owner', 'admin') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'));

DROP POLICY IF EXISTS "reseller_plans org read" ON public.reseller_plans;
CREATE POLICY "reseller_plans org read" ON public.reseller_plans
  FOR SELECT TO authenticated
  USING (public.org_role(group_id) IS NOT NULL OR public.has_platform_permission('businesses.view'));

-- 4. Reseller Client Lead & Sales Pipeline (built-in agency CRM for closing clients)
CREATE TABLE IF NOT EXISTS public.reseller_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.business_groups(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (char_length(business_name) >= 1 AND char_length(business_name) <= 120),
  contact_name text NOT NULL DEFAULT '' CHECK (char_length(contact_name) <= 120),
  contact_email text NOT NULL DEFAULT '' CHECK (char_length(contact_email) <= 255),
  contact_phone text NOT NULL DEFAULT '' CHECK (char_length(contact_phone) <= 30),
  city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 100),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  stage text NOT NULL DEFAULT 'prospect' CHECK (stage IN ('prospect', 'pitched', 'trial', 'won', 'lost')),
  estimated_mrr_paise integer NOT NULL DEFAULT 149900 CHECK (estimated_mrr_paise >= 0 AND estimated_mrr_paise <= 100000000),
  plan_id uuid REFERENCES public.reseller_plans(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  last_pitched_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reseller_leads_group_stage ON public.reseller_leads (group_id, stage);

ALTER TABLE public.reseller_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reseller_leads org manage" ON public.reseller_leads;
CREATE POLICY "reseller_leads org manage" ON public.reseller_leads
  FOR ALL TO authenticated
  USING (public.org_role(group_id) IN ('owner', 'admin', 'manager') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'))
  WITH CHECK (public.org_role(group_id) IN ('owner', 'admin', 'manager') OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('businesses.manage'));

DROP POLICY IF EXISTS "reseller_leads org read" ON public.reseller_leads;
CREATE POLICY "reseller_leads org read" ON public.reseller_leads
  FOR SELECT TO authenticated
  USING (public.org_role(group_id) IS NOT NULL OR public.has_platform_permission('businesses.view'));

-- Grants (strictly authenticated / service_role; never anon!)
REVOKE ALL ON public.email_logs, public.reseller_settings, public.reseller_plans, public.reseller_leads FROM anon, PUBLIC;
GRANT SELECT ON public.email_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reseller_settings, public.reseller_plans, public.reseller_leads TO authenticated;
GRANT ALL ON public.email_logs, public.reseller_settings, public.reseller_plans, public.reseller_leads TO service_role;

-- Updated-at triggers
DROP TRIGGER IF EXISTS reseller_settings_touch ON public.reseller_settings;
CREATE TRIGGER reseller_settings_touch BEFORE UPDATE ON public.reseller_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS reseller_plans_touch ON public.reseller_plans;
CREATE TRIGGER reseller_plans_touch BEFORE UPDATE ON public.reseller_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS reseller_leads_touch ON public.reseller_leads;
CREATE TRIGGER reseller_leads_touch BEFORE UPDATE ON public.reseller_leads
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

NOTIFY pgrst, 'reload schema';
