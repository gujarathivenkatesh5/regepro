-- =============================================================================
-- ReviewGeniePro — Complete VPS Persistent Media Storage System
-- Additive, idempotent. Uses public.vps_media_assets so existing marketing
-- public.media_assets (with its legacy https:// URL check constraint) stays untouched.
-- Binaries live on persistent VPS filesystem (MEDIA_STORAGE_PATH / STORAGE_ROOT).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.vps_media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  owner_user_id uuid,
  storage_provider text NOT NULL DEFAULT 'local' CHECK (storage_provider IN ('local', 's3', 'r2', 'minio')),
  storage_path text NOT NULL UNIQUE,
  optimized_path text,
  thumbnail_path text,
  variant_paths jsonb NOT NULL DEFAULT '{}'::jsonb,
  original_filename text NOT NULL CHECK (char_length(original_filename) <= 255),
  stored_filename text NOT NULL CHECK (char_length(stored_filename) <= 120),
  mime_type text NOT NULL,
  file_extension text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size >= 0),
  optimized_size bigint,
  width integer,
  height integer,
  media_category text NOT NULL DEFAULT 'general' CHECK (media_category IN (
    'logo', 'branding', 'profile', 'product', 'service', 'gallery',
    'campaign', 'loyalty', 'theme', 'location', 'document', 'platform', 'general'
  )),
  access_type text NOT NULL DEFAULT 'public' CHECK (access_type IN ('public', 'private')),
  sha256 text NOT NULL DEFAULT '',
  alt_text text NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 240),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'failed', 'deleted')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vps_media_assets_biz_cat ON public.vps_media_assets(business_id, media_category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vps_media_assets_status ON public.vps_media_assets(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vps_media_assets_size ON public.vps_media_assets(file_size DESC);

CREATE TABLE IF NOT EXISTS public.media_storage_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  provider text NOT NULL DEFAULT 'local' CHECK (provider IN ('local', 's3', 'r2', 'minio')),
  max_upload_mb integer NOT NULL DEFAULT 20 CHECK (max_upload_mb BETWEEN 1 AND 100),
  max_dimension_px integer NOT NULL DEFAULT 4096 CHECK (max_dimension_px BETWEEN 512 AND 10000),
  compression_quality integer NOT NULL DEFAULT 82 CHECK (compression_quality BETWEEN 40 AND 98),
  business_quota_mb integer NOT NULL DEFAULT 1024 CHECK (business_quota_mb BETWEEN 50 AND 102400),
  generate_thumbnails boolean NOT NULL DEFAULT true,
  allowed_extensions text[] NOT NULL DEFAULT '{jpg,jpeg,png,webp,gif,svg,pdf}'::text[],
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.media_storage_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.vps_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_storage_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vps_media_assets_manage ON public.vps_media_assets;
CREATE POLICY vps_media_assets_manage ON public.vps_media_assets FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
    OR (business_id IS NULL AND owner_user_id = auth.uid())
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (business_id IS NOT NULL AND public.can_manage_business(business_id))
    OR (business_id IS NULL AND owner_user_id = auth.uid())
  );
REVOKE ALL ON public.vps_media_assets FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vps_media_assets TO authenticated, service_role;

DROP POLICY IF EXISTS media_storage_settings_read ON public.media_storage_settings;
CREATE POLICY media_storage_settings_read ON public.media_storage_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS media_storage_settings_admin ON public.media_storage_settings;
CREATE POLICY media_storage_settings_admin ON public.media_storage_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.media_storage_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.media_storage_settings TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
