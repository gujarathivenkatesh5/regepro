ALTER TABLE public.svg_icon_assets
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS entity_key text,
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS industry text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS ai_model text,
  ADD COLUMN IF NOT EXISTS validation_note text;

ALTER TABLE public.svg_icon_assets
  ADD CONSTRAINT svg_icon_assets_status_chk CHECK (status IN ('active','pending','rejected')),
  ADD CONSTRAINT svg_icon_assets_source_chk CHECK (source IN ('manual','ai'));

CREATE INDEX IF NOT EXISTS svg_icon_assets_status_idx ON public.svg_icon_assets (status);
CREATE INDEX IF NOT EXISTS svg_icon_assets_entity_idx ON public.svg_icon_assets (entity_key);

DROP POLICY IF EXISTS "Anyone can read svg icon assets" ON public.svg_icon_assets;
CREATE POLICY "Anyone can read live svg icon assets"
  ON public.svg_icon_assets FOR SELECT TO anon, authenticated
  USING (status = 'active');

CREATE TABLE public.svg_icon_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  icon_key text NOT NULL,
  version integer NOT NULL,
  svg_markup text NOT NULL,
  label text,
  source text,
  ai_model text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.svg_icon_versions TO authenticated;
GRANT ALL ON public.svg_icon_versions TO service_role;
ALTER TABLE public.svg_icon_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Master Admin manages icon versions" ON public.svg_icon_versions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE INDEX svg_icon_versions_key_idx ON public.svg_icon_versions (icon_key, version DESC);

CREATE TABLE public.icon_generation_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_key text NOT NULL CHECK (char_length(entity_key) BETWEEN 4 AND 200),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 200),
  outcome text NOT NULL CHECK (outcome IN ('generated','failed')),
  icon_key text,
  error text CHECK (error IS NULL OR char_length(error) <= 500),
  instruction text CHECK (instruction IS NULL OR char_length(instruction) <= 300),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.icon_generation_log TO authenticated;
GRANT ALL ON public.icon_generation_log TO service_role;
ALTER TABLE public.icon_generation_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Master Admin manages icon generation log" ON public.icon_generation_log
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE INDEX icon_generation_log_created_idx ON public.icon_generation_log (created_at DESC);