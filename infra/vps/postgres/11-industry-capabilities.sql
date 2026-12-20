-- =============================================================================
-- ReviewGeniePro — Database-Driven Industry Capability & Module Visibility Engine
-- Ensures Photography businesses NEVER receive Restaurant KOT/BOT/Tables/Recipes,
-- while Restaurants/Cafes/Cloud Kitchens receive full KOT/BOT/POS/Tables setup.
-- Master Admin controls defaults in industry_capability_defaults; businesses
-- store explicit overrides in business_capabilities.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.industry_capability_defaults (
  business_type text NOT NULL,
  capability_key text NOT NULL,
  enabled_by_default boolean NOT NULL DEFAULT false,
  is_mandatory boolean NOT NULL DEFAULT false,
  allow_owner_toggle boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_type, capability_key)
);

CREATE TABLE IF NOT EXISTS public.business_capabilities (
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  capability_key text NOT NULL,
  enabled boolean NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, capability_key)
);
CREATE INDEX IF NOT EXISTS idx_biz_caps_biz ON public.business_capabilities(business_id);

-- Strict RLS
ALTER TABLE public.industry_capability_defaults ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ind_cap_def_read ON public.industry_capability_defaults;
CREATE POLICY ind_cap_def_read ON public.industry_capability_defaults FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS ind_cap_def_admin ON public.industry_capability_defaults;
CREATE POLICY ind_cap_def_admin ON public.industry_capability_defaults FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.industry_capability_defaults FROM anon;
GRANT SELECT ON public.industry_capability_defaults TO authenticated;
GRANT ALL ON public.industry_capability_defaults TO service_role;

ALTER TABLE public.business_capabilities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_caps_manage ON public.business_capabilities;
CREATE POLICY biz_caps_manage ON public.business_capabilities FOR ALL TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.business_capabilities FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_capabilities TO authenticated, service_role;

-- Seed accurate defaults for food_beverage vs photography_videography vs retail vs others
INSERT INTO public.industry_capability_defaults (business_type, capability_key, enabled_by_default, is_mandatory, allow_owner_toggle) VALUES
  -- Food & Beverage (Restaurants, Cafes, Bakeries, Cloud Kitchens)
  ('food_beverage', 'food_kot', true, false, true),
  ('food_beverage', 'food_bot', true, false, true),
  ('food_beverage', 'food_tables', true, false, true),
  ('food_beverage', 'food_reservations', true, false, true),
  ('food_beverage', 'food_recipes', true, false, true),
  ('food_beverage', 'pos_billing', true, false, true),
  ('food_beverage', 'inventory', true, false, true),
  ('food_beverage', 'photo_studio', false, false, false),

  -- Photography & Videography (STRICTLY NO KOT / BOT / TABLES / RECIPES)
  ('photography_videography', 'photo_studio', true, true, false),
  ('photography_videography', 'equipment_assets', true, false, true),
  ('photography_videography', 'projects', true, false, true),
  ('photography_videography', 'contracts_vault', true, false, true),
  ('photography_videography', 'bookings', true, false, true),
  ('photography_videography', 'food_kot', false, false, false),
  ('photography_videography', 'food_bot', false, false, false),
  ('photography_videography', 'food_tables', false, false, false),
  ('photography_videography', 'food_reservations', false, false, false),
  ('photography_videography', 'food_recipes', false, false, false),
  ('photography_videography', 'pos_billing', false, false, true),

  -- Events & Entertainment
  ('events_entertainment', 'photo_studio', true, false, true),
  ('events_entertainment', 'equipment_assets', true, false, true),
  ('events_entertainment', 'projects', true, false, true),
  ('events_entertainment', 'contracts_vault', true, false, true),
  ('events_entertainment', 'bookings', true, false, true),
  ('events_entertainment', 'food_kot', false, false, true),
  ('events_entertainment', 'food_bot', false, false, true),
  ('events_entertainment', 'food_tables', false, false, true),
  ('events_entertainment', 'food_reservations', false, false, true),
  ('events_entertainment', 'food_recipes', false, false, true),

  -- Hotels / Travel & Tourism (can opt into restaurant KOT if they have dining)
  ('travel_tourism', 'bookings', true, false, true),
  ('travel_tourism', 'equipment_assets', true, false, true),
  ('travel_tourism', 'food_kot', false, false, true),
  ('travel_tourism', 'food_bot', false, false, true),
  ('travel_tourism', 'food_tables', false, false, true),
  ('travel_tourism', 'food_reservations', false, false, true),
  ('travel_tourism', 'food_recipes', false, false, true),
  ('travel_tourism', 'pos_billing', true, false, true),

  -- Retail / Ecommerce / Jewellery / Fashion
  ('retail_ecommerce', 'pos_billing', true, false, true),
  ('retail_ecommerce', 'inventory', true, false, true),
  ('retail_ecommerce', 'food_kot', false, false, false),
  ('retail_ecommerce', 'food_bot', false, false, false),
  ('retail_ecommerce', 'food_tables', false, false, false),
  ('retail_ecommerce', 'food_reservations', false, false, false),
  ('retail_ecommerce', 'food_recipes', false, false, false),

  ('jewelry_accessories', 'pos_billing', true, false, true),
  ('jewelry_accessories', 'inventory', true, false, true),
  ('jewelry_accessories', 'food_kot', false, false, false),
  ('jewelry_accessories', 'food_bot', false, false, false),
  ('jewelry_accessories', 'food_tables', false, false, false),
  ('jewelry_accessories', 'food_reservations', false, false, false),
  ('jewelry_accessories', 'food_recipes', false, false, false)
ON CONFLICT (business_type, capability_key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
