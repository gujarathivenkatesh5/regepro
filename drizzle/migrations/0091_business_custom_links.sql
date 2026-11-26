CREATE TABLE public.business_custom_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id TEXT NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 80),
  url TEXT NOT NULL CHECK (url ~* '^https?://\S+$' AND char_length(url) <= 500),
  link_type TEXT NOT NULL DEFAULT 'website',
  custom_type TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'globe',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  open_in_new_tab BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_business_custom_links_biz_order
  ON public.business_custom_links (business_id, display_order, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_custom_links TO authenticated;
GRANT SELECT ON public.business_custom_links TO anon;
GRANT ALL ON public.business_custom_links TO service_role;

ALTER TABLE public.business_custom_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Visitors view public active custom links"
  ON public.business_custom_links
  FOR SELECT
  TO anon
  USING (is_public = true AND is_active = true);

CREATE POLICY "Authenticated view public active custom links"
  ON public.business_custom_links
  FOR SELECT
  TO authenticated
  USING (is_public = true AND is_active = true);

CREATE POLICY "Managers manage custom links"
  ON public.business_custom_links
  FOR ALL
  TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

CREATE POLICY "Staff view custom links"
  ON public.business_custom_links
  FOR SELECT
  TO authenticated
  USING (public.is_business_staff(business_id));