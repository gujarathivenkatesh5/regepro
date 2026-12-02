CREATE POLICY "feature gate landing publish" ON public.landing_pages AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (status <> 'published' OR public.has_feature(business_id, 'landing'));

CREATE OR REPLACE FUNCTION public.affiliate_write_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare owner_user uuid; is_admin boolean := auth.uid() is not null and public.has_role(auth.uid(), 'admin');
begin
  if auth.uid() is null then return new; end if;
  if tg_table_name = 'affiliates' then
    if new.user_id = auth.uid() then raise exception 'You cannot approve or change your own affiliate account'; end if;
    return new;
  end if;
  select a.user_id into owner_user from public.affiliates a where a.id = new.affiliate_id;
  if owner_user = auth.uid() then raise exception 'You cannot change or pay your own commissions'; end if;
  if is_admin then return new; end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then raise exception 'Commissions are created automatically from payments'; end if;
    if new.amount_paise is distinct from old.amount_paise or new.affiliate_id is distinct from old.affiliate_id then
      raise exception 'Commission amounts cannot be edited';
    end if;
    if new.status = 'paid' and old.status is distinct from 'paid' then raise exception 'Record a payout to mark commissions paid'; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.invitation_info(_token text)
 RETURNS TABLE(business_name text, full_name text, email text, role_name text, status text, expired boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select b.name,
    case when i.status = 'pending' and i.expires_at >= now() then i.full_name else '' end,
    case when i.status = 'pending' and i.expires_at >= now() then i.email else '' end,
    case when i.status = 'pending' and i.expires_at >= now() then coalesce(r.name, 'Staff') else '' end,
    i.status, i.expires_at < now()
  from public.staff_invitations i join public.businesses b on b.id = i.business_id
  left join public.business_roles r on r.id = i.role_id
  where i.token = _token and length(_token) >= 20
$function$;