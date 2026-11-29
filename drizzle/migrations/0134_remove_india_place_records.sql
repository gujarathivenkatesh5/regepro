TRUNCATE public.india_places, public.india_mandals, public.india_localities;
COMMENT ON TABLE public.india_places IS 'DEPRECATED: India village pages retired; records removed at the owner''s request';
COMMENT ON TABLE public.india_mandals IS 'DEPRECATED: India mandal pages retired; records removed at the owner''s request';
COMMENT ON TABLE public.india_localities IS 'DEPRECATED: unused legacy India locality list; records removed';