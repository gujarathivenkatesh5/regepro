CREATE OR REPLACE FUNCTION public.allow_ai_request(_business_id text, _visitor_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare recent int;
begin
  select count(*) into recent from public.ai_requests
   where visitor_hash = _visitor_hash and created_at > now() - interval '10 minutes';
  if recent >= 10 then return false; end if;
  insert into public.ai_requests (business_id, visitor_hash) values (_business_id, left(_visitor_hash, 128));
  -- Retention cleanup is independent of the caller-supplied hash, so no caller can target another visitor's rows.
  delete from public.ai_requests where created_at < now() - interval '1 day';
  return true;
end $function$;