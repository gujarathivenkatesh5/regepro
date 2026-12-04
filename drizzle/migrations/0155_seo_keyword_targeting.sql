ALTER TABLE public.seo_keywords
  ADD COLUMN IF NOT EXISTS service text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS location_type text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS keyword_role text NOT NULL DEFAULT 'secondary',
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT '';
ALTER TABLE public.seo_keywords
  ADD CONSTRAINT seo_keywords_role_check CHECK (keyword_role IN ('primary','secondary','competitor')) NOT VALID,
  ADD CONSTRAINT seo_keywords_location_type_check CHECK (location_type IN ('','state','district','city','town','mandal','village','locality','pin','service_area','near_me')) NOT VALID;
CREATE INDEX IF NOT EXISTS seo_keywords_business_lower_idx ON public.seo_keywords (business_id, lower(keyword), lower(location));