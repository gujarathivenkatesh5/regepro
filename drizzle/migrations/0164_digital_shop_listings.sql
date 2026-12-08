create or replace function public.all_https_urls(_urls text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_and(u ~ '^https://[^\s<>"]{4,1000}$'), true) from unnest(_urls) as u
$$;

alter table public.products drop constraint products_kind_check;
alter table public.products add constraint products_kind_check check (kind in ('product','service','digital'));

alter table public.products
  add column if not exists image_urls text[] not null default '{}',
  add column if not exists sale_price numeric,
  add column if not exists price_mode text not null default 'fixed',
  add column if not exists duration_minutes integer,
  add column if not exists tags text[] not null default '{}',
  add column if not exists featured boolean not null default false;

alter table public.products
  add constraint products_image_urls_check check (coalesce(array_length(image_urls, 1), 0) <= 8 and public.all_https_urls(image_urls)),
  add constraint products_sale_price_check check (sale_price is null or sale_price >= 0),
  add constraint products_price_mode_check check (price_mode in ('fixed','from','enquiry')),
  add constraint products_duration_check check (duration_minutes is null or (duration_minutes > 0 and duration_minutes <= 100000)),
  add constraint products_tags_check check (coalesce(array_length(tags, 1), 0) <= 20);

alter table public.shop_settings
  add column if not exists shop_name text not null default '',
  add column if not exists description text not null default '',
  add column if not exists cover_url text not null default '',
  add column if not exists whatsapp_enquiry boolean not null default true,
  add column if not exists allow_orders boolean not null default true,
  add column if not exists seo_title text not null default '',
  add column if not exists seo_description text not null default '';

alter table public.shop_settings
  add constraint shop_settings_text_check check (char_length(shop_name) <= 120 and char_length(description) <= 2000 and char_length(seo_title) <= 120 and char_length(seo_description) <= 300),
  add constraint shop_settings_cover_check check (cover_url = '' or (char_length(cover_url) <= 1000 and cover_url ~ '^https://[^\s<>"]+$'));

create or replace function public.shop_page(_business_id text)
returns jsonb language sql stable security definer set search_path = public as $function$
  select case when s.enabled and public.business_open_for_public(_business_id) then jsonb_build_object(
    'name', b.name, 'logo', b.logo_url, 'accept_cod', s.accept_cod, 'allow_pickup', s.allow_pickup, 'min_order', s.min_order, 'delivery_note', s.delivery_note,
    'shop_name', s.shop_name, 'description', s.description, 'cover', nullif(s.cover_url, ''), 'allow_orders', s.allow_orders,
    'whatsapp', case when s.whatsapp_enquiry then nullif(b.whatsapp, '') else null end,
    'seo_title', s.seo_title, 'seo_description', s.seo_description,
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'price', p.price, 'tax', p.tax_rate,
        'unit', p.unit, 'image', p.image_url, 'images', to_jsonb(p.image_urls), 'category', p.category, 'kind', p.kind, 'sale_price', p.sale_price,
        'price_mode', p.price_mode, 'duration', p.duration_minutes, 'tags', to_jsonb(p.tags), 'featured', p.featured,
        'in_stock', (not p.track_stock or p.stock_qty > 0)) order by p.featured desc, p.category, p.name)
      from public.products p where p.business_id = _business_id and p.active and p.show_in_shop), '[]'::jsonb))
  else null end
  from public.businesses b join public.shop_settings s on s.business_id = b.id where b.id = _business_id
$function$;

create or replace function public.place_shop_order(_business_id text, _items jsonb, _name text, _phone text, _email text, _address text, _fulfilment text, _notes text)
returns text language plpgsql security definer set search_path = public as $function$
declare s public.shop_settings; it jsonb; p public.products; q numeric; unit_price numeric; lines jsonb := '[]'::jsonb; c record; num text;
begin
  select * into s from public.shop_settings where business_id = _business_id;
  if not found or not s.enabled or not public.business_open_for_public(_business_id) then raise exception 'This shop is not open'; end if;
  if not s.allow_orders then raise exception 'This shop takes enquiries only. Please contact the business.'; end if;
  if coalesce(btrim(_name), '') = '' then raise exception 'Please enter your name'; end if;
  if regexp_replace(coalesce(_phone, ''), '\D', '', 'g') !~ '^\d{8,15}$' then raise exception 'Please enter a valid phone number'; end if;
  if _fulfilment not in ('delivery','pickup') or (_fulfilment = 'pickup' and not s.allow_pickup) or (_fulfilment = 'delivery' and not s.accept_cod) then raise exception 'Choose an available delivery option'; end if;
  if _fulfilment = 'delivery' and coalesce(btrim(_address), '') = '' then raise exception 'Please enter a delivery address'; end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 or jsonb_array_length(_items) > 50 then raise exception 'Your cart is empty'; end if;
  if not public.public_flood_ok(_business_id, 'shop', regexp_replace(_phone, '\D', '', 'g'), 5, interval '1 hour') then raise exception 'Too many orders. Please call the business.'; end if;
  for it in select * from jsonb_array_elements(_items) loop
    begin q := (it->>'qty')::numeric; exception when others then raise exception 'Invalid quantity'; end;
    if q is null or q <= 0 or q > 1000 then raise exception 'Invalid quantity'; end if;
    select * into p from public.products where id = (it->>'product_id')::uuid and business_id = _business_id and active and show_in_shop;
    if not found then raise exception 'A product in your cart is no longer available'; end if;
    if p.price_mode = 'enquiry' then raise exception '% is price on request. Please send an enquiry.', p.name; end if;
    if p.track_stock and p.stock_qty < q then raise exception 'Only % of % left', p.stock_qty, p.name; end if;
    unit_price := case when p.sale_price is not null and p.sale_price < p.price then p.sale_price else p.price end;
    lines := lines || jsonb_build_object('product_id', p.id, 'name', p.name, 'qty', q, 'price', unit_price, 'tax', p.tax_rate);
  end loop;
  c := public.calc_line_items(lines);
  if c.subtotal + c.tax < s.min_order then raise exception 'Minimum order is %', s.min_order; end if;
  insert into public.shop_orders (business_id, customer_name, phone, email, address, items, subtotal, tax_total, total, fulfilment, payment_method, notes, created_by)
  values (_business_id, left(btrim(_name), 120), left(_phone, 30), left(coalesce(_email, ''), 200), left(coalesce(_address, ''), 500), c.items, c.subtotal, c.tax, c.subtotal + c.tax,
    _fulfilment, case when _fulfilment = 'pickup' then 'pickup' else 'cod' end, left(coalesce(_notes, ''), 1000), null)
  returning number into num;
  perform public.notify_users(_business_id, array['shop.manage'], 'order', 'New shop order ' || num, left(btrim(_name), 120) || ' · ' || (c.subtotal + c.tax)::text, '/manage/' || _business_id || '?tab=shop');
  return num;
end $function$;