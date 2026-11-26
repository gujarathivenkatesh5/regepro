ALTER TABLE public.review_platforms
  ADD COLUMN branch_id uuid,
  ADD COLUMN direct_review_url text NOT NULL DEFAULT '',
  ADD COLUMN display_label text NOT NULL DEFAULT '',
  ADD COLUMN sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN is_default boolean NOT NULL DEFAULT false;

ALTER TABLE public.review_platforms
  ADD CONSTRAINT review_platforms_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE SET NULL;

ALTER TABLE public.review_platforms
  DROP CONSTRAINT IF EXISTS review_platforms_business_id_platform_key_key;

ALTER TABLE public.review_platforms
  ADD CONSTRAINT review_platforms_business_platform_branch_key UNIQUE NULLS NOT DISTINCT (business_id, platform_key, branch_id);

CREATE OR REPLACE FUNCTION public.review_platforms_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = NEW.branch_id AND b.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'The selected branch does not belong to this business';
  END IF;
  IF NEW.direct_review_url <> '' AND (char_length(NEW.direct_review_url) > 500 OR NEW.direct_review_url !~* '^https://[^[:space:]]+$') THEN
    RAISE EXCEPTION 'Review destination must be a valid HTTPS URL';
  END IF;
  IF char_length(NEW.display_label) > 100 THEN RAISE EXCEPTION 'Display label is too long'; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER review_platforms_guard_trigger
  BEFORE INSERT OR UPDATE OF business_id, branch_id, direct_review_url, display_label
  ON public.review_platforms
  FOR EACH ROW EXECUTE FUNCTION public.review_platforms_guard();

ALTER TABLE public.review_qr_codes
  ADD COLUMN destination_id uuid REFERENCES public.review_platforms(id) ON DELETE SET NULL;

ALTER TABLE public.review_qr_codes
  DROP CONSTRAINT review_qr_codes_kind_check;

ALTER TABLE public.review_qr_codes
  ADD CONSTRAINT review_qr_codes_kind_check
  CHECK (kind = ANY (ARRAY['business'::text, 'branch'::text, 'department'::text, 'staff'::text, 'service'::text, 'campaign'::text, 'review_destination'::text]));

CREATE OR REPLACE FUNCTION public.review_qr_destination_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.destination_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.review_platforms rp WHERE rp.id = NEW.destination_id AND rp.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'The selected review destination does not belong to this business';
  END IF;
  IF NEW.kind = 'review_destination' AND NEW.destination_id IS NULL AND NEW.label = '' THEN
    RAISE EXCEPTION 'Name this review QR code';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER review_qr_destination_guard_trigger
  BEFORE INSERT OR UPDATE OF business_id, destination_id, kind, label
  ON public.review_qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.review_qr_destination_guard();

ALTER TABLE public.review_invitations
  ADD COLUMN consent boolean NOT NULL DEFAULT false,
  ADD COLUMN consent_at timestamptz,
  ADD COLUMN status text NOT NULL DEFAULT 'prepared',
  ADD COLUMN handoff_opened_at timestamptz,
  ADD CONSTRAINT review_invitations_status_check CHECK (status IN ('prepared', 'handoff_opened'));

ALTER TABLE public.webhook_endpoints
  ADD COLUMN secret_ciphertext text,
  ADD COLUMN secret_iv text,
  ADD COLUMN secret_last4 text NOT NULL DEFAULT '';

ALTER TABLE public.webhook_endpoints ALTER COLUMN secret SET DEFAULT '';
COMMENT ON COLUMN public.webhook_endpoints.secret IS 'DEPRECATED: replaced by secret_ciphertext and secret_iv; kept only for lazy encryption of existing webhook secrets.';

REVOKE ALL ON TABLE public.webhook_endpoints FROM anon, authenticated;
GRANT SELECT (id, business_id, url, events, active, last_status, last_delivery_at, created_by, created_at, updated_at) ON public.webhook_endpoints TO authenticated;
GRANT ALL ON TABLE public.webhook_endpoints TO service_role;

CREATE TABLE public.business_ai_task_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  feature text NOT NULL CHECK (feature IN ('review', 'growth', 'insights', 'crm', 'staff', 'studio', 'seo', 'support')),
  enabled boolean NOT NULL DEFAULT true,
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 2000),
  business_context text NOT NULL DEFAULT '' CHECK (char_length(business_context) <= 1200),
  tone text NOT NULL DEFAULT '' CHECK (char_length(tone) <= 80),
  language text NOT NULL DEFAULT '' CHECK (char_length(language) <= 80),
  output_format text NOT NULL DEFAULT '' CHECK (char_length(output_format) <= 120),
  temperature numeric(3,2) CHECK (temperature IS NULL OR (temperature >= 0 AND temperature <= 2)),
  max_tokens integer CHECK (max_tokens IS NULL OR (max_tokens >= 1 AND max_tokens <= 16384)),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, feature)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_ai_task_settings TO authenticated;
GRANT ALL ON public.business_ai_task_settings TO service_role;
ALTER TABLE public.business_ai_task_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers manage AI task settings" ON public.business_ai_task_settings FOR ALL TO authenticated
  USING (public.can_manage_business(business_id)) WITH CHECK (public.can_manage_business(business_id));
SELECT public.apply_view_as_policies('business_ai_task_settings', true);

CREATE OR REPLACE FUNCTION public.business_ai_task_enabled(_business_id text, _feature text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _feature NOT IN ('review', 'growth', 'insights', 'crm', 'staff', 'studio', 'seo', 'support') THEN false
    WHEN NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = _business_id AND coalesce(b.account_status, 'active') NOT IN ('suspended', 'archived')) THEN false
    ELSE coalesce((SELECT s.enabled FROM public.business_ai_task_settings s WHERE s.business_id = _business_id AND s.feature = _feature), true)
  END;
$$;
REVOKE ALL ON FUNCTION public.business_ai_task_enabled(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_ai_task_enabled(text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.public_review_destinations(_business_id text, _destination_id uuid DEFAULT NULL)
RETURNS TABLE(destination_id uuid, platform_key text, display_name text, branch_name text, destination_url text, sort_order integer, is_default boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT rp.id,
         rp.platform_key,
         coalesce(nullif(rp.display_label, ''), rp.name),
         coalesce(br.name, ''),
         coalesce(nullif(rp.direct_review_url, ''), nullif(rp.profile_url, '')),
         rp.sort_order,
         rp.is_default
  FROM public.review_platforms rp
  JOIN public.businesses b ON b.id = rp.business_id
  LEFT JOIN public.branches br ON br.id = rp.branch_id AND br.business_id = rp.business_id
  WHERE rp.business_id = _business_id
    AND rp.enabled
    AND coalesce(b.account_status, 'active') NOT IN ('suspended', 'archived')
    AND (rp.branch_id IS NULL OR br.is_active)
    AND coalesce(nullif(rp.direct_review_url, ''), nullif(rp.profile_url, '')) IS NOT NULL
    AND (_destination_id IS NULL OR rp.id = _destination_id)
  ORDER BY rp.is_default DESC, rp.sort_order, coalesce(br.name, ''), coalesce(nullif(rp.display_label, ''), rp.name);
$$;
REVOKE ALL ON FUNCTION public.public_review_destinations(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_destinations(text, uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.public_review_qr_destination(_business_id text, _code text)
RETURNS TABLE(destination_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT q.destination_id
  FROM public.review_qr_codes q
  JOIN public.businesses b ON b.id = q.business_id
  WHERE q.business_id = _business_id
    AND q.code = _code
    AND q.active
    AND q.kind = 'review_destination'
    AND coalesce(b.account_status, 'active') NOT IN ('suspended', 'archived')
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.public_review_qr_destination(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_qr_destination(text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.track_event(_business_id text, _event text, _source text DEFAULT '', _page_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF _event NOT IN ('review_page_view','qr_scan','google_open','card_view','landing_view','whatsapp_click','phone_click','directions_click','cta_click','catalogue_view','review_destination_click') THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = _business_id AND account_status NOT IN ('suspended','archived')) THEN
    RETURN false;
  END IF;
  IF _page_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.landing_pages WHERE id = _page_id AND business_id = _business_id) THEN
    _page_id := NULL;
  END IF;
  INSERT INTO public.growth_events (business_id, event, source, landing_page_id)
  VALUES (_business_id, _event, left(coalesce(_source, ''), 60), _page_id);
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.track_event(text, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_event(text, text, text, uuid) TO anon, authenticated;
