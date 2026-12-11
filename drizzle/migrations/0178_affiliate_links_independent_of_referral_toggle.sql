CREATE OR REPLACE FUNCTION public.attach_referral(_business_id text, _code text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rc public.referral_codes; b public.businesses; mail text; self boolean := false;
begin
  if not public.owns_business_directly(_business_id) then raise exception 'Not allowed'; end if;
  select * into b from public.businesses where id = _business_id;
  if b.created_at < now() - interval '1 day' then return 'too_late'; end if;
  if exists (select 1 from public.subscription_payments where business_id = _business_id and status = 'paid') then return 'already_paid'; end if;
  if exists (select 1 from public.platform_referrals where referred_business_id = _business_id) then return 'exists'; end if;
  select * into rc from public.referral_codes where upper(code) = upper(trim(coalesce(_code,''))) and active;
  if not found then return 'unknown'; end if;
  if rc.affiliate_id is null and not exists (select 1 from public.growth_settings where id = 1 and referral_enabled) then return 'disabled'; end if;
  select email into mail from auth.users where id = auth.uid();
  if rc.business_id is not null then
    self := rc.business_id = _business_id or public.owns_business_directly(rc.business_id)
      or exists (select 1 from public.business_owners o where o.business_id = rc.business_id and lower(o.email) = lower(mail));
  elsif rc.group_id is not null then
    self := public.org_role(rc.group_id) is not null;
  else
    self := exists (select 1 from public.affiliates a where a.id = rc.affiliate_id and (a.user_id = auth.uid() or a.status <> 'approved'));
  end if;
  if self then
    insert into public.fraud_events (kind, severity, business_id, details) values ('self_referral', 'medium', _business_id, jsonb_build_object('code', rc.code));
    return 'self';
  end if;
  insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (rc.id, _business_id, auth.uid());
  return 'attached';
end
$function$;