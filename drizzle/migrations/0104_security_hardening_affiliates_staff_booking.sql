create or replace function public.affiliate_write_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare owner_user uuid; is_admin boolean := auth.uid() is not null and public.has_role(auth.uid(), 'admin');
begin
  if is_admin or auth.uid() is null then return new; end if;
  if tg_table_name = 'affiliates' then
    if new.user_id = auth.uid() then raise exception 'You cannot approve or change your own affiliate account'; end if;
    return new;
  end if;
  select a.user_id into owner_user from public.affiliates a where a.id = new.affiliate_id;
  if owner_user = auth.uid() then raise exception 'You cannot change or pay your own commissions'; end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then raise exception 'Commissions are created automatically from payments'; end if;
    if new.amount_paise is distinct from old.amount_paise or new.affiliate_id is distinct from old.affiliate_id then
      raise exception 'Commission amounts cannot be edited';
    end if;
    if new.status = 'paid' and old.status is distinct from 'paid' then raise exception 'Record a payout to mark commissions paid'; end if;
  end if;
  return new;
end $$;
revoke all on function public.affiliate_write_guard() from public, anon, authenticated;

drop trigger if exists affiliates_write_guard on public.affiliates;
create trigger affiliates_write_guard before insert or update on public.affiliates for each row execute function public.affiliate_write_guard();
drop trigger if exists affiliate_commissions_write_guard on public.affiliate_commissions;
create trigger affiliate_commissions_write_guard before insert or update on public.affiliate_commissions for each row execute function public.affiliate_write_guard();

create or replace function public.is_my_staff(_staff_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_members where id = _staff_id and user_id = auth.uid()
    and status in ('invited','active') and (access_expires_at is null or access_expires_at > now()))
$$;

revoke execute on function public.business_limit(text, text) from public, anon, authenticated;
revoke execute on function public.business_plan_id(text) from public, anon, authenticated;
revoke execute on function public.approval_needed(text, text, numeric) from public, anon, authenticated;
grant execute on function public.business_limit(text, text) to service_role;
grant execute on function public.business_plan_id(text) to service_role;
grant execute on function public.approval_needed(text, text, numeric) to service_role;

create or replace function public.advance_workflow_item(_id uuid, _to integer, _note text default ''::text) returns void language plpgsql security definer set search_path = public as $function$
declare it public.workflow_items; w public.workflows; st jsonb; n int; mgr boolean; me uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into it from public.workflow_items where id = _id for update;
  if not found then raise exception 'Item not found'; end if;
  select * into w from public.workflows where id = it.workflow_id;
  n := jsonb_array_length(w.stages);
  if _to < 0 or _to >= greatest(n, 1) then raise exception 'Unknown stage'; end if;
  mgr := public.has_business_permission(it.business_id, 'workflows.manage');
  me := public.my_staff_id(it.business_id);
  if not mgr and (me is null or it.assignee_staff_id is null or it.assignee_staff_id <> me) then raise exception 'You cannot move this item'; end if;
  if _to > it.stage_index then
    st := w.stages -> it.stage_index;
    if coalesce((st->>'approval')::boolean, false) and not mgr then raise exception 'This stage needs a manager''s approval to move on'; end if;
    if _to > it.stage_index + 1 and not mgr then raise exception 'Move one stage at a time'; end if;
  end if;
  st := w.stages -> _to;
  update public.workflow_items set stage_index = _to,
    due_at = case when (st->>'due_days') ~ '^[0-9]{1,3}$' then now() + ((st->>'due_days')::int || ' days')::interval else due_at end,
    status = case when _to = n - 1 then 'done' else 'open' end,
    history = history || jsonb_build_object('at', now(), 'by', auth.uid(), 'from', it.stage_index, 'to', _to, 'note', left(coalesce(_note, ''), 300))
  where id = _id;
end $function$;
revoke execute on function public.advance_workflow_item(uuid, integer, text) from public, anon;
grant execute on function public.advance_workflow_item(uuid, integer, text) to authenticated;

create or replace function public.booking_busy(_business_id text, _from timestamptz, _to timestamptz)
returns table(resource_id uuid, starts_at timestamptz, ends_at timestamptz) language sql stable security definer set search_path = public as $$
  select a.resource_id, a.starts_at, a.ends_at from public.appointments a
  join public.booking_settings s on s.business_id = a.business_id and s.enabled
  where a.business_id = _business_id and public.business_publicly_listed(_business_id)
    and a.status in ('requested','confirmed','checked_in')
    and a.starts_at < _to and a.ends_at > _from and _to - _from <= interval '8 days'
$$;
create or replace function public.booking_guest_load(_business_id text, _from timestamptz, _to timestamptz)
returns table(starts_at timestamptz, ends_at timestamptz, guests integer) language sql stable security definer set search_path = public as $$
  select a.starts_at, a.ends_at, a.guests from public.appointments a
  join public.booking_settings s on s.business_id = a.business_id and s.enabled
  where a.business_id = _business_id and public.business_publicly_listed(_business_id)
    and a.status in ('requested','confirmed','checked_in')
    and a.starts_at < _to and a.ends_at > _from and _to - _from <= interval '8 days'
$$;