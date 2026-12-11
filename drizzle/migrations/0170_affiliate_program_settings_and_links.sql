create or replace function public.affiliate_program_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('default_percent', coalesce(affiliate_default_percent, 10), 'min_payout_paise', coalesce(affiliate_min_payout_paise, 50000))
  from public.growth_settings where id = 1
$$;
revoke execute on function public.affiliate_program_settings() from public;
grant execute on function public.affiliate_program_settings() to anon, authenticated;
update public.admin_notifications set link = '/admin?tab=growth' where link = '/admin?tab=growth-affiliates';
create or replace function public.affiliate_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'affiliates' then
    if tg_op = 'INSERT' and new.status = 'pending' then
      insert into public.admin_notifications (event_key, category, title, body, link)
      values ('affiliate_application:'||new.id||':'||extract(epoch from now())::bigint, 'system', 'New affiliate application', new.name||' ('||new.email||')', '/admin?tab=growth')
      on conflict do nothing;
    elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
      if new.status = 'pending' then
        insert into public.admin_notifications (event_key, category, title, body, link)
        values ('affiliate_application:'||new.id||':'||extract(epoch from now())::bigint, 'system', 'Affiliate re-applied', new.name||' ('||new.email||')', '/admin?tab=growth')
        on conflict do nothing;
      else
        insert into public.notifications (user_id, kind, title, body, link) values (new.user_id, 'affiliate',
          case new.status when 'approved' then 'Your affiliate application is approved' when 'rejected' then 'Your affiliate application was not approved'
            when 'suspended' then 'Your affiliate account is suspended' else 'Your affiliate account is blocked' end,
          case when new.status = 'approved' then 'Your referral link is ready on your affiliate dashboard.' else left(coalesce(nullif(new.rejection_reason,''),'Contact support for details.'),900) end,
          '/affiliate');
      end if;
    end if;
    new.updated_at := now();
    return new;
  elsif tg_table_name = 'affiliate_commissions' then
    insert into public.notifications (user_id, kind, title, body, link)
      select a.user_id, 'affiliate',
        case when tg_op = 'INSERT' then 'New commission earned' when new.status = 'approved' then 'Commission approved' when new.status = 'paid' then 'Commission paid' else 'Commission update' end,
        '₹'||round(new.amount_paise/100.0,2)||' · '||new.status, '/affiliate'
      from public.affiliates a where a.id = new.affiliate_id
        and (tg_op = 'INSERT' or new.status is distinct from old.status);
    return new;
  end if;
  return new;
end $$;
create or replace function public.request_affiliate_payout(_method text, _details text)
returns uuid language plpgsql security definer set search_path = public as $$
declare aff public.affiliates; ids uuid[]; total bigint; minp int; rid uuid;
begin
  select * into aff from public.affiliates where user_id = auth.uid() for update;
  if not found or aff.status <> 'approved' then raise exception 'Only approved affiliates can request a payout'; end if;
  if exists (select 1 from public.affiliate_payout_requests where affiliate_id = aff.id and status = 'requested') then
    raise exception 'You already have a payout request waiting for review'; end if;
  select array_agg(id), coalesce(sum(amount_paise),0) into ids, total from public.affiliate_commissions
   where affiliate_id = aff.id and status = 'approved' and payout_id is null;
  select coalesce(affiliate_min_payout_paise, 0) into minp from public.growth_settings where id = 1;
  if ids is null or total <= 0 then raise exception 'You have no approved commission to withdraw yet'; end if;
  if total < coalesce(minp,0) then raise exception 'The minimum payout is ₹%', round(minp / 100.0, 2); end if;
  if char_length(trim(coalesce(_details,''))) < 5 then raise exception 'Enter your bank or UPI details'; end if;
  insert into public.affiliate_payout_requests (affiliate_id, amount_paise, commission_ids, method, payout_details)
    values (aff.id, total, ids, left(coalesce(nullif(trim(_method),''),'bank_transfer'),40), left(trim(_details),500)) returning id into rid;
  insert into public.admin_notifications (event_key, category, title, body, link)
    values ('affiliate_payout_request:'||rid, 'system', 'Affiliate payout request', aff.name||' asked for ₹'||round(total/100.0,2), '/admin?tab=growth');
  return rid;
end $$;