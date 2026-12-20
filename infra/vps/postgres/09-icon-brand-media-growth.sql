-- =============================================================================
-- ReviewGeniePro — Icon, Branding, Multi-Image Galleries & Growth Profile Schema
-- Additive, idempotent. Reuses vps_media_assets, svg_icon_assets,
-- icon_assignments, industry_category_settings, businesses, and branches.
-- =============================================================================

-- 1. Multi-image gallery references (prevents deleting media referenced by active content)
CREATE TABLE IF NOT EXISTS public.business_media_galleries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  media_asset_id uuid NOT NULL REFERENCES public.vps_media_assets(id) ON DELETE RESTRICT,
  entity_type text NOT NULL CHECK (entity_type IN (
    'business_logo', 'business_cover', 'business_gallery', 'product', 'service',
    'menu_item', 'campaign', 'loyalty_card', 'room', 'staff', 'document', 'social_post'
  )),
  entity_id text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  alt_text text NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 240),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 300),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_biz_media_gal_lookup ON public.business_media_galleries(business_id, entity_type, entity_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_biz_media_gal_asset ON public.business_media_galleries(media_asset_id);

-- 2. Extended Business Growth Profile (SEO, cover, amenities, languages, pinned tools)
CREATE TABLE IF NOT EXISTS public.business_growth_profiles (
  business_id text PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  cover_image_url text NOT NULL DEFAULT '',
  secondary_logo_url text NOT NULL DEFAULT '',
  tagline text NOT NULL DEFAULT '' CHECK (char_length(tagline) <= 180),
  languages_supported text[] NOT NULL DEFAULT '{English}'::text[],
  payment_methods text[] NOT NULL DEFAULT '{UPI,Cash,Card}'::text[],
  amenities text[] NOT NULL DEFAULT '{}'::text[],
  accessibility_notes text NOT NULL DEFAULT '' CHECK (char_length(accessibility_notes) <= 300),
  whatsapp_number text NOT NULL DEFAULT '',
  website_url text NOT NULL DEFAULT '',
  seo_title text NOT NULL DEFAULT '' CHECK (char_length(seo_title) <= 120),
  seo_description text NOT NULL DEFAULT '' CHECK (char_length(seo_description) <= 320),
  enable_local_schema boolean NOT NULL DEFAULT true,
  icon_style_pref text NOT NULL DEFAULT 'rounded_square' CHECK (icon_style_pref IN (
    'circular', 'rounded_square', 'gradient', 'monochrome', 'outline', 'filled'
  )),
  pinned_tools text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Dynamic Custom Industry Categories (Master Admin creates categories without code changes)
CREATE TABLE IF NOT EXISTS public.custom_industry_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9_]{2,60}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 2 AND 80),
  group_name text NOT NULL DEFAULT 'Other businesses',
  icon_name text NOT NULL DEFAULT 'Store',
  accent_hex text NOT NULL DEFAULT '#26D9E8' CHECK (accent_hex ~ '^#[0-9a-fA-F]{6}$'),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 240),
  cover_image_url text NOT NULL DEFAULT '',
  recommended_modules text[] NOT NULL DEFAULT '{}'::text[],
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Master Admin Brand & Feature Icon Override Mappings
CREATE TABLE IF NOT EXISTS public.brand_icon_configs (
  target_key text PRIMARY KEY,
  target_kind text NOT NULL CHECK (target_kind IN ('industry', 'module', 'platform', 'action')),
  lucide_name text NOT NULL DEFAULT 'Store',
  accent_hex text NOT NULL DEFAULT '#26D9E8' CHECK (accent_hex ~ '^#[0-9a-fA-F]{6}$'),
  style_variant text NOT NULL DEFAULT 'rounded_square' CHECK (style_variant IN (
    'circular', 'rounded_square', 'gradient', 'monochrome', 'outline', 'filled'
  )),
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Strict RLS
ALTER TABLE public.business_media_galleries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_media_gal_manage ON public.business_media_galleries;
CREATE POLICY biz_media_gal_manage ON public.business_media_galleries FOR ALL TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.business_media_galleries FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_media_galleries TO authenticated, service_role;

ALTER TABLE public.business_growth_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_growth_prof_manage ON public.business_growth_profiles;
CREATE POLICY biz_growth_prof_manage ON public.business_growth_profiles FOR ALL TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.business_growth_profiles FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_growth_profiles TO authenticated, service_role;

ALTER TABLE public.custom_industry_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS custom_ind_read ON public.custom_industry_categories;
CREATE POLICY custom_ind_read ON public.custom_industry_categories FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS custom_ind_admin ON public.custom_industry_categories;
CREATE POLICY custom_ind_admin ON public.custom_industry_categories FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.custom_industry_categories FROM anon;
GRANT SELECT ON public.custom_industry_categories TO authenticated;
GRANT ALL ON public.custom_industry_categories TO service_role;

ALTER TABLE public.brand_icon_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS brand_icon_read ON public.brand_icon_configs;
CREATE POLICY brand_icon_read ON public.brand_icon_configs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS brand_icon_admin ON public.brand_icon_configs;
CREATE POLICY brand_icon_admin ON public.brand_icon_configs FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.brand_icon_configs FROM anon;
GRANT SELECT ON public.brand_icon_configs TO authenticated;
GRANT ALL ON public.brand_icon_configs TO service_role;

NOTIFY pgrst, 'reload schema';
