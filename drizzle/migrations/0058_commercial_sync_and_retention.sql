-- 1. Extend plans with full commercial & enterprise fields + price history
ALTER TABLE public.plans
  ADD COLUMN IF NOT EXISTS plan_category TEXT NOT NULL DEFAULT 'business',
  ADD COLUMN IF NOT EXISTS quarterly_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS half_yearly_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS lifetime_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS tax_included BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS max_businesses INT,
  ADD COLUMN IF NOT EXISTS max_agency_clients INT,
  ADD COLUMN IF NOT EXISTS max_qr_codes INT,
  ADD COLUMN IF NOT EXISTS max_nfc_chips INT,
  ADD COLUMN IF NOT EXISTS api_access BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS white_label BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS support_level TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS grandfather_existing BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.plan_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id TEXT NOT NULL REFERENCES public.plans(id) ON DELETE CASCADE,
  monthly_price NUMERIC(12,2),
  quarterly_price NUMERIC(12,2),
  half_yearly_price NUMERIC(12,2),
  annual_price NUMERIC(12,2),
  lifetime_price NUMERIC(12,2),
  setup_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.plan_price_history TO authenticated;
GRANT ALL ON public.plan_price_history TO service_role;
ALTER TABLE public.plan_price_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins read plan price history" ON public.plan_price_history;
CREATE POLICY "Admins read plan price history" ON public.plan_price_history
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Admins insert plan price history" ON public.plan_price_history;
CREATE POLICY "Admins insert plan price history" ON public.plan_price_history
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 2. Vouchers & Gift Credits
CREATE TABLE IF NOT EXISTS public.vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  voucher_kind TEXT NOT NULL DEFAULT 'gift' CHECK (voucher_kind IN ('gift','compensation','partner','promotional')),
  discount_type TEXT NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('fixed','percent')),
  value_paise BIGINT NOT NULL DEFAULT 0 CHECK (value_paise >= 0),
  remaining_paise BIGINT NOT NULL DEFAULT 0 CHECK (remaining_paise >= 0),
  percent_value NUMERIC(5,2) CHECK (percent_value IS NULL OR (percent_value >= 0 AND percent_value <= 100)),
  max_uses INT NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  target_business_id TEXT REFERENCES public.businesses(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','exhausted','expired','archived')),
  expires_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vouchers TO authenticated;
GRANT ALL ON public.vouchers TO service_role;
ALTER TABLE public.vouchers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage vouchers" ON public.vouchers;
CREATE POLICY "Admins manage vouchers" ON public.vouchers
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.voucher_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id UUID NOT NULL REFERENCES public.vouchers(id) ON DELETE CASCADE,
  business_id TEXT REFERENCES public.businesses(id) ON DELETE SET NULL,
  redeemed_by UUID,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reference TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.voucher_redemptions TO authenticated;
GRANT ALL ON public.voucher_redemptions TO service_role;
ALTER TABLE public.voucher_redemptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage voucher redemptions" ON public.voucher_redemptions;
CREATE POLICY "Admins manage voucher redemptions" ON public.voucher_redemptions
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 3. Unified Platform Discounts (with stacking, priority & caps)
CREATE TABLE IF NOT EXISTS public.platform_discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  discount_category TEXT NOT NULL DEFAULT 'seasonal'
    CHECK (discount_category IN ('seasonal','festival','early_bird','bulk','agency','enterprise','renewal','loyalty','upgrade','custom')),
  discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','fixed')),
  discount_value NUMERIC(12,2) NOT NULL CHECK (discount_value >= 0),
  max_discount_paise BIGINT,
  min_order_paise BIGINT NOT NULL DEFAULT 0,
  auto_apply BOOLEAN NOT NULL DEFAULT false,
  stackable BOOLEAN NOT NULL DEFAULT false,
  priority INT NOT NULL DEFAULT 10,
  eligible_account_types TEXT[] NOT NULL DEFAULT ARRAY['business','agency','enterprise'],
  eligible_plan_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','expired','archived')),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_until TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_discounts TO authenticated;
GRANT ALL ON public.platform_discounts TO service_role;
ALTER TABLE public.platform_discounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage platform discounts" ON public.platform_discounts;
CREATE POLICY "Admins manage platform discounts" ON public.platform_discounts
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Authenticated read active discounts" ON public.platform_discounts;
CREATE POLICY "Authenticated read active discounts" ON public.platform_discounts
  FOR SELECT TO authenticated USING (status = 'active');

-- 4. Marketing Plans (separate from software subscription plans)
CREATE TABLE IF NOT EXISTS public.marketing_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'starter' CHECK (tier IN ('starter','growth','professional','premium','enterprise','custom')),
  description TEXT NOT NULL DEFAULT '',
  monthly_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  annual_price NUMERIC(12,2),
  features TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_plans TO authenticated;
GRANT SELECT ON public.marketing_plans TO anon;
GRANT ALL ON public.marketing_plans TO service_role;
ALTER TABLE public.marketing_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read active marketing plans" ON public.marketing_plans;
CREATE POLICY "Public read active marketing plans" ON public.marketing_plans
  FOR SELECT TO anon, authenticated USING (status = 'active' AND is_public = true);
DROP POLICY IF EXISTS "Admins manage marketing plans" ON public.marketing_plans;
CREATE POLICY "Admins manage marketing plans" ON public.marketing_plans
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.business_marketing_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  marketing_plan_id TEXT NOT NULL REFERENCES public.marketing_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','expired','cancelled')),
  custom_price NUMERIC(12,2),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  assigned_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_marketing_plans TO authenticated;
GRANT ALL ON public.business_marketing_plans TO service_role;
ALTER TABLE public.business_marketing_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage business marketing plans" ON public.business_marketing_plans;
CREATE POLICY "Admins manage business marketing plans" ON public.business_marketing_plans
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Owners read own marketing plan" ON public.business_marketing_plans;
CREATE POLICY "Owners read own marketing plan" ON public.business_marketing_plans
  FOR SELECT TO authenticated USING (public.can_manage_business(business_id));

-- 5. Custom Pricing Deals (account-specific offers)
CREATE TABLE IF NOT EXISTS public.custom_pricing_deals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id TEXT REFERENCES public.businesses(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES public.business_groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  plan_id TEXT REFERENCES public.plans(id) ON DELETE SET NULL,
  billing_cycle TEXT NOT NULL DEFAULT 'annual' CHECK (billing_cycle IN ('monthly','quarterly','half_yearly','annual','lifetime','custom')),
  custom_price_paise BIGINT NOT NULL CHECK (custom_price_paise >= 0),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  max_uses INT NOT NULL DEFAULT 1,
  used_count INT NOT NULL DEFAULT 0,
  valid_until TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','expired','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_pricing_deals TO authenticated;
GRANT ALL ON public.custom_pricing_deals TO service_role;
ALTER TABLE public.custom_pricing_deals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage custom deals" ON public.custom_pricing_deals;
CREATE POLICY "Admins manage custom deals" ON public.custom_pricing_deals
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Owners read own custom deals" ON public.custom_pricing_deals;
CREATE POLICY "Owners read own custom deals" ON public.custom_pricing_deals
  FOR SELECT TO authenticated USING (business_id IS NOT NULL AND public.can_manage_business(business_id));

-- 6. Configurable Retention Policies for Archive & Recycle Center
CREATE TABLE IF NOT EXISTS public.retention_policies (
  module_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  deleted_retention_days INT NOT NULL DEFAULT 30 CHECK (deleted_retention_days BETWEEN 1 AND 3650),
  archive_retention_days INT NOT NULL DEFAULT 365 CHECK (archive_retention_days BETWEEN 1 AND 3650),
  auto_expire BOOLEAN NOT NULL DEFAULT false,
  protect_financial BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.retention_policies TO authenticated;
GRANT ALL ON public.retention_policies TO service_role;
ALTER TABLE public.retention_policies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage retention policies" ON public.retention_policies;
CREATE POLICY "Admins manage retention policies" ON public.retention_policies
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
