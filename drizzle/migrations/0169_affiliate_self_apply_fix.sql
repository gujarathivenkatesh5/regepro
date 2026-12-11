CREATE OR REPLACE FUNCTION public.affiliate_write_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare owner_user uuid; is_admin boolean := auth.uid() is not null and public.has_role(auth.uid(), 'admin');
  dflt numeric;
begin
  if auth.uid() is null then return new; end if;
  if tg_table_name = 'affiliates' then
    if new.user_id = auth.uid() then
      -- Self-service application only: stays pending, no approval or commission changes.
      select coalesce(affiliate_default_percent, 10) into dflt from public.growth_settings where id = 1;
      if new.status <> 'pending' or new.decided_by is not null and (tg_op = 'INSERT' or new.decided_by is distinct from old.decided_by) then
        raise exception 'You cannot approve or change your own affiliate account';
      end if;
      if tg_op = 'INSERT' then
        if new.commission_type <> 'percent' or new.commission_value <> coalesce(dflt, 10) or new.recurring or new.admin_note <> '' then
          raise exception 'You cannot approve or change your own affiliate account'; end if;
      else
        if old.status not in ('pending','rejected') or new.commission_type is distinct from old.commission_type
           or new.commission_value is distinct from old.commission_value or new.recurring is distinct from old.recurring
           or new.admin_note is distinct from old.admin_note or new.email is distinct from old.email or new.code is distinct from old.code then
          raise exception 'You cannot approve or change your own affiliate account'; end if;
      end if;
    end if;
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