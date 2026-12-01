CREATE OR REPLACE FUNCTION public.business_bulk_qr_links(_business_id text)
RETURNS TABLE (qr_id text, destination text, google_url text, activated_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.qr_id, i.destination, i.google_url, i.activated_at
  FROM public.bulk_qr_inventory i
  WHERE public.can_manage_business(_business_id)
    AND i.business_id = _business_id
    AND i.activated_at IS NOT NULL
    AND i.deleted_at IS NULL
    AND i.revoked_at IS NULL
    AND i.status NOT IN ('revoked','deleted','recalled')
  ORDER BY i.activated_at, i.qr_id
  LIMIT 1000
$$;
REVOKE ALL ON FUNCTION public.business_bulk_qr_links(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_bulk_qr_links(text) TO authenticated, service_role;