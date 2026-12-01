CREATE OR REPLACE FUNCTION public.landing_page_business(_business_id text, _slug text)
RETURNS TABLE(id text, name text, location text, address text, city text, state text, postal_code text, business_type text, custom_business_type_name text, description text, logo_url text, phone text, whatsapp text, business_email text, website text, facebook text, instagram text, youtube text, twitter text, linkedin text, maps_direction_link text, account_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id::text, b.name::text, b.location::text, b.address::text, b.city::text, b.state::text, b.postal_code::text, b.business_type::text, b.custom_business_type_name::text, b.description::text, b.logo_url::text, b.phone::text, b.whatsapp::text, b.business_email::text, b.website::text, b.facebook::text, b.instagram::text, b.youtube::text, b.twitter::text, b.linkedin::text, b.maps_direction_link::text, b.account_status::text
  FROM businesses b
  WHERE b.id::text = _business_id AND b.deleted_at IS NULL
    AND b.account_status NOT IN ('suspended','archived','inactive')
    AND EXISTS (SELECT 1 FROM landing_pages lp WHERE lp.business_id = b.id AND lp.slug = _slug AND lp.status = 'published' AND lp.deleted_at IS NULL)
$$;
REVOKE ALL ON FUNCTION public.landing_page_business(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.landing_page_business(text, text) TO anon, authenticated, service_role;