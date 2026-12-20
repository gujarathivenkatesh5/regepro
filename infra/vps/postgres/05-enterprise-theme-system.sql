-- =============================================================================
-- ReviewGeniePro — Enterprise Global Theming, Custom Branding & White-Label
-- Additive, idempotent, extends existing business_themes & platform_theme_policy.
-- =============================================================================

-- 1. Custom per-business themes (draft vs published, logos, typography, effects)
CREATE TABLE IF NOT EXISTS public.business_custom_themes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  category text NOT NULL DEFAULT 'custom' CHECK (category IN ('business', 'saas', 'luxury', 'dark', 'light', 'colorful', 'industry', 'custom')),
  surface_target text NOT NULL DEFAULT 'all' CHECK (surface_target IN ('all', 'dashboard', 'customer_portal')),
  mode text NOT NULL DEFAULT 'dark' CHECK (mode IN ('light', 'dark', 'system')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  version integer NOT NULL DEFAULT 1,
  tokens jsonb NOT NULL DEFAULT '{}'::jsonb,
  branding jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT false,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_biz_custom_themes_biz ON public.business_custom_themes(business_id, status);

-- 2. Immutable theme publication snapshots (1-click rollback / restore)
CREATE TABLE IF NOT EXISTS public.theme_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  theme_id uuid NOT NULL REFERENCES public.business_custom_themes(id) ON DELETE CASCADE,
  version integer NOT NULL,
  name text NOT NULL,
  mode text NOT NULL,
  tokens jsonb NOT NULL,
  branding jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_by uuid,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_theme_versions_theme ON public.theme_versions(theme_id, version DESC);

-- 3. Master Admin platform theme template overrides (enable/disable, plan gating, default flag)
CREATE TABLE IF NOT EXISTS public.platform_theme_catalog_settings (
  theme_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  min_plan text NOT NULL DEFAULT 'trial',
  is_default boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable strict tenant-isolated RLS
ALTER TABLE public.business_custom_themes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.theme_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_theme_catalog_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS biz_custom_themes_manage ON public.business_custom_themes;
CREATE POLICY biz_custom_themes_manage ON public.business_custom_themes FOR ALL TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.business_custom_themes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_custom_themes TO authenticated, service_role;

DROP POLICY IF EXISTS theme_versions_manage ON public.theme_versions;
CREATE POLICY theme_versions_manage ON public.theme_versions FOR ALL TO authenticated
  USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.theme_versions FROM anon;
GRANT SELECT, INSERT, DELETE ON public.theme_versions TO authenticated, service_role;

DROP POLICY IF EXISTS platform_theme_catalog_read ON public.platform_theme_catalog_settings;
CREATE POLICY platform_theme_catalog_read ON public.platform_theme_catalog_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS platform_theme_catalog_admin ON public.platform_theme_catalog_settings;
CREATE POLICY platform_theme_catalog_admin ON public.platform_theme_catalog_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.platform_theme_catalog_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_theme_catalog_settings TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
