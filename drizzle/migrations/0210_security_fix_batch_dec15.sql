CREATE OR REPLACE FUNCTION public.business_service_open(_business_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM businesses b WHERE b.id::text = _business_id AND b.deleted_at IS NULL
    AND b.account_status NOT IN ('suspended','archived','inactive')
    AND (b.paid_until IS NULL OR b.paid_until > now())
    AND (b.subscription_status::text = 'active'
         OR (b.subscription_status::text = 'demo' AND (b.demo_end_date IS NULL OR b.demo_end_date >= (now() AT TIME ZONE 'utc')::date))))
$$;
REVOKE ALL ON FUNCTION public.business_service_open(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.business_service_open(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.landing_page_business(_business_id text, _slug text)
 RETURNS TABLE(id text, name text, location text, address text, city text, state text, postal_code text, business_type text, custom_business_type_name text, description text, logo_url text, phone text, whatsapp text, business_email text, website text, facebook text, instagram text, youtube text, twitter text, linkedin text, maps_direction_link text, account_status text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT b.id::text, b.name::text, b.location::text, b.address::text, b.city::text, b.state::text, b.postal_code::text, b.business_type::text, b.custom_business_type_name::text, b.description::text, b.logo_url::text, b.phone::text, b.whatsapp::text, b.business_email::text, b.website::text, b.facebook::text, b.instagram::text, b.youtube::text, b.twitter::text, b.linkedin::text, b.maps_direction_link::text, b.account_status::text
  FROM businesses b
  WHERE b.id::text = _business_id AND b.deleted_at IS NULL
    AND b.account_status NOT IN ('suspended','archived','inactive')
    AND public.business_service_open(_business_id)
    AND EXISTS (SELECT 1 FROM landing_pages lp WHERE lp.business_id = b.id AND lp.slug = _slug AND lp.status = 'published' AND lp.deleted_at IS NULL)
$function$;

CREATE OR REPLACE FUNCTION public.submit_lead(_business_id text, _page_id uuid, _source text, _campaign text, _name text, _phone text, _email text, _interest text, _message text, _preferred_contact text, _preferred_time text, _answers jsonb, _consent boolean, _visitor_hash text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if not _consent then return 'invalid'; end if;
  if char_length(trim(coalesce(_name, ''))) = 0 or (trim(coalesce(_phone, '')) = '' and trim(coalesce(_email, '')) = '') then
    return 'invalid';
  end if;
  if not public.business_service_open(_business_id) then return 'unavailable'; end if;
  if _page_id is not null and not exists (
    select 1 from landing_pages where id = _page_id and business_id = _business_id and status = 'published') then
    return 'unavailable';
  end if;
  if (select count(*) from leads where visitor_hash = _visitor_hash and created_at > now() - interval '10 minutes') >= 5 then
    return 'limited';
  end if;
  -- Repeated identical enquiries are silently skipped; the visitor gets the same answer either way.
  if exists (
    select 1 from leads
    where business_id = _business_id
      and landing_page_id is not distinct from _page_id
      and created_at > now() - interval '15 minutes'
      and ((_phone <> '' and phone = trim(_phone)) or (_email <> '' and lower(email) = lower(trim(_email))))
      and message = trim(coalesce(_message, ''))
  ) then
    return 'ok';
  end if;
  insert into leads (business_id, landing_page_id, source, campaign, name, phone, email, interest, message,
                     preferred_contact, preferred_time, answers, consent, visitor_hash)
  values (_business_id, _page_id, left(coalesce(_source, 'landing_page'), 60), left(coalesce(_campaign, ''), 60),
          left(trim(_name), 120), left(trim(coalesce(_phone, '')), 30), left(trim(coalesce(_email, '')), 255),
          left(coalesce(_interest, ''), 200), left(trim(coalesce(_message, '')), 2000),
          case when _preferred_contact in ('call','whatsapp','email') then _preferred_contact else '' end,
          left(coalesce(_preferred_time, ''), 80), coalesce(_answers, '{}'::jsonb), true, left(coalesce(_visitor_hash, ''), 64));
  return 'ok';
end $function$;

CREATE OR REPLACE FUNCTION public.payroll_items_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r public.payroll_runs; target uuid;
begin
  select * into r from public.payroll_runs where id = (case when tg_op = 'DELETE' then old.run_id else new.run_id end);
  if r.status = 'approved' then raise exception 'This payroll is approved — reopen it to make changes'; end if;
  target := case when tg_op = 'DELETE' then old.staff_id else coalesce(old.staff_id, new.staff_id) end;
  if tg_op = 'INSERT' then target := new.staff_id; end if;
  if auth.uid() is not null and target is not null and public.is_my_staff(target)
     and not public.can_manage_business(r.business_id) then
    raise exception 'You cannot change your own payslip — ask the business owner';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then new.run_id := old.run_id; new.staff_id := old.staff_id; end if;
  new.business_id := r.business_id;
  new.period := r.period;
  if new.staff_id is not null and not exists (select 1 from public.staff_members where id = new.staff_id and business_id = r.business_id) then
    raise exception 'That staff member is not part of this business';
  end if;
  new.gross := round(new.basic + public.pay_lines_sum(new.allowances) + new.incentives + new.commission + new.overtime_pay + new.reimbursements, 2);
  new.total_deductions := public.pay_lines_sum(new.deductions);
  new.net := round(new.gross - new.total_deductions, 2);
  new.updated_at := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.loyalty_stamp(_code text, _count integer, _note text DEFAULT ''::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare c public.loyalty_cards; p public.loyalty_programs; total int; gained int; ref public.loyalty_referrals; fb int := 0; rb int := 0; before_rewards int; l jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if _count is null or _count < 1 or _count > 10 then raise exception 'invalid_count'; end if;
  select * into c from public.loyalty_cards where code = upper(btrim(_code)) for update;
  if c.id is null then raise exception 'card_not_found'; end if;
  if not public.has_business_permission(c.business_id, 'loyalty.manage', null) then raise exception 'card_not_found'; end if;
  if not public.can_manage_business(c.business_id) and (
       c.wallet_user_id = auth.uid()
       or exists (select 1 from public.staff_members s where s.user_id = auth.uid() and s.business_id = c.business_id
                  and nullif(right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 10), '') = c.phone_key)) then
    raise exception 'own_card';
  end if;
  if c.frozen_at is not null then raise exception 'loyalty_card_frozen'; end if;
  select * into p from public.loyalty_programs where id = c.program_id;
  if not p.active then raise exception 'program_inactive'; end if;
  if c.last_stamp_at is not null and p.cooldown_minutes > 0 and c.last_stamp_at > now() - make_interval(mins => p.cooldown_minutes) then
    raise exception 'too_soon';
  end if;
  total := c.stamps + _count;
  gained := total / p.stamps_required;
  update public.loyalty_cards set stamps = total % p.stamps_required, total_stamps = total_stamps + _count,
    rewards_available = rewards_available + gained, last_stamp_at = now() where id = c.id
  returning * into c;
  insert into public.loyalty_card_events (card_id, business_id, kind, amount, note, created_by)
  values (c.id, c.business_id, 'stamp', _count, left(coalesce(_note, ''), 200), auth.uid());
  if gained > 0 then
    insert into public.loyalty_card_events (card_id, business_id, kind, amount, created_by) values (c.id, c.business_id, 'reward', gained, auth.uid());
  end if;
  select * into ref from public.loyalty_referrals where referred_card_id = c.id and status = 'pending' for update;
  if ref.id is not null then
    l := public.loyalty_limits_for(c.business_id);
    if ref.created_at < now() - make_interval(days => (l->>'referral_valid_days')::int) then
      update public.loyalty_referrals set status = 'expired' where id = ref.id;
    elsif not p.referral_enabled or not (l->>'referrals_enabled')::boolean then
      update public.loyalty_referrals set status = 'rejected', reject_reason = 'referrals_off' where id = ref.id;
    else
      before_rewards := c.rewards_available;
      fb := public.loyalty_bonus_stamps(c.id, least(p.friend_bonus_stamps, (l->>'max_friend_bonus')::int), 'Welcome bonus for joining through a friend');
      rb := public.loyalty_bonus_stamps(ref.referrer_card_id, least(p.referrer_bonus_stamps, (l->>'max_referrer_bonus')::int), 'Thanks for sharing with a friend');
      update public.loyalty_referrals set status = 'rewarded', rewarded_at = now(), referrer_bonus = rb, friend_bonus = fb where id = ref.id;
      select * into c from public.loyalty_cards where id = c.id;
      gained := gained + (c.rewards_available - before_rewards);
    end if;
  end if;
  return jsonb_build_object('stamps', c.stamps, 'rewards_available', c.rewards_available, 'gained', gained, 'name', c.name, 'referral_bonus', fb);
end $function$;