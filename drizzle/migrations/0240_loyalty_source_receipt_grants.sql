REVOKE ALL ON TABLE public.loyalty_source_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT ON TABLE public.loyalty_source_requests TO authenticated;
GRANT ALL ON TABLE public.loyalty_source_requests TO service_role;