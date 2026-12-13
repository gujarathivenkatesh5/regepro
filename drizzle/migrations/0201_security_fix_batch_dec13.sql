-- 1. Automations: add_points requires loyalty.manage and is capped
create or replace function public.automations_points_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb;
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  for a in select * from jsonb_array_elements(case when jsonb_typeof(new.actions) = 'array' then new.actions else '[]'::jsonb end) loop
    if a->>'type' = 'add_points' then
      if not public.has_business_permission(new.business_id, 'loyalty.manage') then
        raise exception 'You need loyalty management permission to give points in an automation';
      end if;
      if coalesce(nullif(a->'params'->>'points', '')::int, 0) > 1000 then
        raise exception 'An automation can give at most 1000 points per action';
      end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists automations_points_guard on public.automations;
create trigger automations_points_guard before insert or update of actions on public.automations
  for each row execute function public.automations_points_guard();

create or replace function public.automation_run_action(_business_id text, _a jsonb, _payload jsonb)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare t text := _a->>'type'; p jsonb := coalesce(_a->'params', '{}'::jsonb); sid uuid; ref uuid; title text; pts int;
begin
  title := replace(replace(replace(coalesce(p->>'title', p->>'message', ''), '{name}', coalesce(_payload->>'name', _payload->>'customer_name', _payload->>'reviewer_name', '')),
    '{number}', coalesce(_payload->>'number', '')), '{subject}', coalesce(_payload->>'subject', ''));
  if t = 'notify' then
    perform public.notify_users(_business_id, case when coalesce(p->>'permission', '') <> '' then array[p->>'permission'] else null end, 'automation', left(coalesce(nullif(title, ''), 'Automation alert'), 200), coalesce(_payload->>'summary', ''), '');
    return 'notified';
  elsif t = 'create_task' then
    sid := nullif(p->>'staff_id', '')::uuid;
    if sid is not null and not exists (select 1 from public.staff_members where id = sid and business_id = _business_id) then return 'skipped: unknown staff'; end if;
    insert into public.staff_tasks (business_id, title, details, priority, status, due_date, assigned_to, created_by)
    values (_business_id, left(coalesce(nullif(title, ''), 'Follow up'), 160), left(coalesce(_payload->>'summary', ''), 2000), coalesce(nullif(p->>'priority', ''), 'normal'), 'todo',
      current_date + coalesce(nullif(p->>'due_days', '')::int, 1), sid, null);
    return 'task created';
  elsif t = 'assign_lead' then
    sid := nullif(p->>'staff_id', '')::uuid; ref := nullif(_payload->>'id', '')::uuid;
    if ref is null or sid is null then return 'skipped'; end if;
    update public.leads set assigned_staff_id = sid where id = ref and business_id = _business_id and exists (select 1 from public.staff_members where id = sid and business_id = _business_id);
    return 'lead assigned';
  elsif t = 'set_ticket_priority' then
    update public.support_tickets set priority = p->>'value' where id = nullif(_payload->>'id', '')::uuid and business_id = _business_id and p->>'value' in ('low','normal','high','urgent');
    return 'priority set';
  elsif t = 'add_points' then
    ref := nullif(_payload->>'customer_id', '')::uuid;
    pts := least(coalesce(nullif(p->>'points', '')::int, 0), 1000);
    if ref is null or pts <= 0 then return 'skipped: no customer'; end if;
    if not exists (select 1 from public.customers where id = ref and business_id = _business_id) then return 'skipped: unknown customer'; end if;
    insert into public.loyalty_ledger (business_id, customer_id, points, reason, reference, created_by) values (_business_id, ref, pts, 'adjust', 'Automation', null);
    return 'points added';
  end if;
  return 'skipped: unknown action';
exception when others then
  return 'failed: ' || left(sqlerrm, 200);
end $function$;

-- 2. Approval requests for expenses take the real amount
create or replace function public.approval_requests_ref_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare amt numeric;
begin
  if new.ref_table = 'expenses' and new.ref_id is not null then
    select amount into amt from public.expenses where id = new.ref_id and business_id = new.business_id;
    if not found then raise exception 'The linked expense was not found in this business'; end if;
    new.amount := amt;
  elsif new.ref_table = 'purchase_orders' and new.ref_id is not null then
    if not exists (select 1 from public.purchase_orders where id = new.ref_id and business_id = new.business_id) then
      raise exception 'The linked purchase order was not found in this business';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists approval_requests_ref_guard on public.approval_requests;
create trigger approval_requests_ref_guard before insert or update of ref_id, ref_table, amount, business_id on public.approval_requests
  for each row execute function public.approval_requests_ref_guard();

create or replace function public.approval_requests_apply()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if new.status is distinct from old.status and new.ref_id is not null and new.status in ('approved','rejected') then
    perform set_config('app.approval_apply', '1', true);
    if new.ref_table = 'purchase_orders' then
      update public.purchase_orders set status = case when new.status = 'approved' then 'approved' else 'draft' end where id = new.ref_id and business_id = new.business_id and status = 'pending_approval';
    elsif new.ref_table = 'expenses' then
      update public.expenses set status = new.status, decided_by = new.decided_by, decided_at = now(), decision_note = new.decision_note
        where id = new.ref_id and business_id = new.business_id and status = 'submitted'
          and (new.status = 'rejected' or amount is not distinct from new.amount);
    end if;
    perform set_config('app.approval_apply', '', true);
  end if;
  return new;
end $function$;

-- 3. vouchers_enabled is admin-only
create or replace function public.protect_business_admin_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if not public.has_role(auth.uid(), 'admin') and coalesce(auth.role(), '') <> 'service_role' then
    new.subscription_status := old.subscription_status;
    new.demo_end_date := old.demo_end_date;
    new.account_status := old.account_status;
    new.paid_until := old.paid_until;
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
    new.delete_reason := old.delete_reason;
    new.status_before_delete := old.status_before_delete;
    new.vouchers_enabled := old.vouchers_enabled;
  end if;
  if new.deleted_at is not null and old.deleted_at is not null then
    new.account_status := 'archived';
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end $function$;

-- 4. Expired staff access blocks attendance
create or replace function public.active_staff_for_me(_staff_id uuid)
 RETURNS staff_members LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare s public.staff_members;
begin
  select * into s from public.staff_members where id = _staff_id and user_id = auth.uid() and status = 'active'
    and (access_expires_at is null or access_expires_at > now());
  if not found then raise exception 'You are not an active staff member of this business'; end if;
  if exists (select 1 from public.businesses where id = s.business_id and account_status in ('suspended','archived')) then
    raise exception 'This business account is paused';
  end if;
  return s;
end $function$;

-- 5. Joining with an existing phone number no longer returns that card's code
create or replace function public.loyalty_enroll_ref(_program_id uuid, _name text, _phone text, _ref text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare p public.loyalty_programs; digits text; pkey text; existing text; cust uuid; new_code text; card uuid; tries int := 0;
  r public.loyalty_cards; recent int; lifetime int; l jsonb; monthly int; per_customer int;
begin
  select * into p from public.loyalty_programs where id = _program_id and active and card_type = 'stamp';
  if p.id is null or not public.business_publicly_listed(p.business_id) then raise exception 'program_unavailable'; end if;
  if char_length(btrim(coalesce(_name, ''))) not between 1 and 80 then raise exception 'invalid_name'; end if;
  digits := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
  if char_length(digits) < 10 or char_length(digits) > 15 then raise exception 'invalid_phone'; end if;
  pkey := right(digits, 10);
  select code into existing from public.loyalty_cards where program_id = p.id and phone_key = pkey;
  if existing is not null then raise exception 'already_joined'; end if;
  select id into cust from public.customers where business_id = p.business_id and phone_key = pkey order by created_at limit 1;
  if cust is null then
    insert into public.customers (business_id, name, phone, source)
    values (p.business_id, btrim(_name), btrim(_phone), 'loyalty') returning id into cust;
  end if;
  loop
    new_code := upper(substr(translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(new_code) = 8 and not exists (select 1 from public.loyalty_cards where code = new_code);
    tries := tries + 1;
    if tries > 10 then raise exception 'code_generation_failed'; end if;
  end loop;
  insert into public.loyalty_cards (program_id, business_id, customer_id, name, phone, phone_key, code)
  values (p.id, p.business_id, cust, btrim(_name), btrim(_phone), pkey, new_code) returning id into card;
  insert into public.loyalty_card_events (card_id, business_id, kind) values (card, p.business_id, 'enroll');

  l := public.loyalty_limits_for(p.business_id);
  if p.referral_enabled and (l->>'referrals_enabled')::boolean and nullif(btrim(coalesce(_ref, '')), '') is not null then
    monthly := least(p.referral_monthly_limit, (l->>'max_referrals_per_month')::int);
    per_customer := (l->>'max_referrals_per_customer')::int;
    select * into r from public.loyalty_cards where ref_code = upper(btrim(_ref)) and program_id = p.id;
    if r.id is not null then
      if r.phone_key = pkey then
        insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
        values (p.id, p.business_id, r.id, card, 'rejected', 'same_number');
      else
        select count(*) filter (where created_at > now() - interval '30 days'), count(*) into recent, lifetime
          from public.loyalty_referrals where referrer_card_id = r.id and status <> 'rejected';
        if recent >= monthly then
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
          values (p.id, p.business_id, r.id, card, 'rejected', 'monthly_limit');
        elsif per_customer > 0 and lifetime >= per_customer then
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id, status, reject_reason)
          values (p.id, p.business_id, r.id, card, 'rejected', 'lifetime_limit');
        else
          insert into public.loyalty_referrals (program_id, business_id, referrer_card_id, referred_card_id)
          values (p.id, p.business_id, r.id, card);
        end if;
      end if;
    end if;
  end if;
  return new_code;
end $function$;