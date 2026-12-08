create or replace function public.all_https_urls(_urls text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_and(u ~ '^https://[^\s<>"]+$' and char_length(u) between 12 and 1008), true) from unnest(_urls) as u
$$;