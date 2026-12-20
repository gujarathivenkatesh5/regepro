-- =============================================================================
-- ReviewGeniePro — Allow VPS Persistent Media URLs (/api/media/<uuid>) everywhere
-- Additive, idempotent. Preserves all existing https:// and data: constraints.
-- =============================================================================

-- Helper: returns true if every element is either an https:// link or a local /api/media/<uuid> path
CREATE OR REPLACE FUNCTION public.all_https_or_vps_media_urls(arr text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    bool_and(
      u ~ '^https://[^\s<>"]+$'
      OR u ~ '^/api/media/[0-9a-fA-F-]{36}(\?variant=[a-z]+)?$'
    ),
    true
  )
  FROM unnest(COALESCE(arr, ARRAY[]::text[])) AS u;
$$;

-- 1. products.image_urls (Online Store & Products multi-image gallery)
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_image_urls_check;
ALTER TABLE public.products ADD CONSTRAINT products_image_urls_check
  CHECK (COALESCE(array_length(image_urls, 1), 0) <= 8 AND public.all_https_or_vps_media_urls(image_urls));

-- 2. shop_settings.cover_url (Online Store cover banner)
ALTER TABLE public.shop_settings DROP CONSTRAINT IF EXISTS shop_settings_cover_check;
ALTER TABLE public.shop_settings ADD CONSTRAINT shop_settings_cover_check
  CHECK (
    cover_url = ''
    OR (
      char_length(cover_url) <= 1000
      AND (
        cover_url ~ '^https://[^\s<>"]+$'
        OR cover_url ~ '^/api/media/[0-9a-fA-F-]{36}(\?variant=[a-z]+)?$'
      )
    )
  );

-- 3. staff_members.photo_url (Staff profile photo on VPS storage)
ALTER TABLE public.staff_members DROP CONSTRAINT IF EXISTS staff_members_photo_url_check;
ALTER TABLE public.staff_members ADD CONSTRAINT staff_members_photo_url_check
  CHECK (
    char_length(photo_url) <= 300000
    AND (
      photo_url = ''
      OR photo_url ~ '^https://'
      OR photo_url ~ '^data:image/(png|jpeg|webp);base64,'
      OR photo_url ~ '^/api/media/[0-9a-fA-F-]{36}(\?variant=[a-z]+)?$'
    )
  );

-- 4. landing_pages.og_image (Landing page hero / OG image)
ALTER TABLE public.landing_pages DROP CONSTRAINT IF EXISTS landing_pages_og_image_check;
ALTER TABLE public.landing_pages ADD CONSTRAINT landing_pages_og_image_check
  CHECK (
    og_image = ''
    OR og_image ~ '^https://'
    OR og_image ~ '^/api/media/[0-9a-fA-F-]{36}(\?variant=[a-z]+)?$'
  );

-- 5. room_types.image_url (Hotels / stays photo support)
ALTER TABLE public.room_types
  ADD COLUMN IF NOT EXISTS image_url text NOT NULL DEFAULT '';

-- 6. Expose image_url in public_catalog and public_room_availability
DROP FUNCTION IF EXISTS public.public_catalog(text);
CREATE OR REPLACE FUNCTION public.public_catalog(_business_id text)
 RETURNS TABLE(id uuid, category text, name text, description text, price numeric, diet text, is_available boolean, image_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select i.id, i.category, i.name, i.description, i.price, i.diet, i.is_available, i.image_url
  from public.catalog_items i join public.businesses b on b.id = i.business_id
  where i.business_id = _business_id and b.account_status not in ('suspended', 'archived') and b.deleted_at is null
  order by i.position, i.name
$function$;
GRANT EXECUTE ON FUNCTION public.public_catalog(text) TO anon, authenticated;

DROP FUNCTION IF EXISTS public.public_room_availability(text, date, date);
CREATE OR REPLACE FUNCTION public.public_room_availability(_business_id text, _from date, _to date)
 RETURNS TABLE(room_type_id uuid, name text, description text, capacity integer, base_rate numeric, free integer, image_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if _to <= _from or _to - _from > 60 or _from < current_date - 1 then raise exception 'Choose valid dates (up to 60 nights)'; end if;
  return query
    select rt.id, rt.name, rt.description, rt.capacity, rt.base_rate, public.rooms_free(rt.id, _from, _to), rt.image_url
    from public.room_types rt join public.businesses b on b.id = rt.business_id
    where rt.business_id = _business_id and rt.is_active and rt.rooms_count > 0 and b.account_status not in ('suspended', 'archived') and b.deleted_at is null
    order by rt.position, rt.name;
end $function$;
GRANT EXECUTE ON FUNCTION public.public_room_availability(text, date, date) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
