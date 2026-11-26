CREATE OR REPLACE FUNCTION public.business_ai_task_enabled(_business_id text, _feature text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _feature NOT IN ('review', 'growth', 'insights', 'crm', 'staff', 'studio', 'seo', 'support') THEN false
    WHEN NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = _business_id AND coalesce(b.account_status, 'active') = 'active') THEN false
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
    AND coalesce(b.account_status, 'active') = 'active'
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
    AND coalesce(b.account_status, 'active') = 'active'
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.public_review_qr_destination(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_qr_destination(text, text) TO anon, authenticated;