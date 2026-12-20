create table public.data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  business_id text not null,
  subject_type text not null check (subject_type in ('customer','staff','owner','business')),
  subject_id text not null,
  subject_label text not null default '',
  reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','completed')),
  reviewer_scope text not null check (reviewer_scope in ('business','platform')),
  requested_by uuid,
  requested_by_email text not null default '',
  dependencies jsonb not null default '{}'::jsonb,
  decision_note text not null default '',
  decided_by uuid,
  decided_by_email text not null default '',
  decided_at timestamptz,
  completed_at timestamptz,
  completion_report jsonb,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index data_deletion_requests_one_open on public.data_deletion_requests (business_id, subject_type, subject_id) where status in ('pending','approved');
create index data_deletion_requests_business_idx on public.data_deletion_requests (business_id, created_at desc);
create index data_deletion_requests_queue_idx on public.data_deletion_requests (status, reviewer_scope, created_at desc);

alter table public.data_deletion_requests enable row level security;
revoke all on table public.data_deletion_requests from public, anon, authenticated;
grant select on table public.data_deletion_requests to authenticated;
grant all on table public.data_deletion_requests to service_role;

create policy "Deletion requests: requester, business managers, main admin"
  on public.data_deletion_requests for select to authenticated
  using (requested_by = (select auth.uid()) or public.has_role((select auth.uid()), 'admin') or public.can_manage_business(business_id));

create or replace function public.deletion_request_create(_business_id text, _subject_type text, _subject_id text, _reason text, _confirm text)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  uid uuid := auth.uid(); me_email text; me_confirmed boolean; is_admin boolean; is_owner boolean;
  b public.businesses; c public.customers; s public.staff_members;
  label text; expect text; alt text := null; scope text; deps jsonb := '{}'::jsonb; sid text; ref text; rid uuid;
  why text := trim(coalesce(_reason, '')); typed text := upper(trim(coalesce(_confirm, ''))); open_ref text; cust uuid; staff uuid;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  if length(why) < 10 then raise exception 'Please give a reason of at least 10 characters'; end if;
  if length(why) > 1000 then raise exception 'The reason is too long'; end if;
  select * into b from public.businesses where id = _business_id;
  if b.id is null then raise exception 'Business not found'; end if;
  if public.view_as_active_for(_business_id) then raise exception 'Not available while viewing as someone else'; end if;
  if public.has_legal_hold('business', _business_id) then raise exception 'This business is under a legal hold, so its records cannot be put forward for deletion'; end if;
  select lower(u.email), u.email_confirmed_at is not null into me_email, me_confirmed from auth.users u where u.id = uid;
  is_admin := public.has_role(uid, 'admin');
  is_owner := is_admin or (public.can_manage_business(_business_id) and (
      (coalesce(me_confirmed, false) and exists (select 1 from public.business_owners o where o.business_id = _business_id and lower(o.email) = me_email))
      or exists (select 1 from public.business_members m where m.business_id = _business_id and m.user_id = uid and m.status = 'active' and m.role = 'owner')));

  if _subject_type = 'customer' then
    begin cust := _subject_id::uuid; exception when others then raise exception 'Customer not found'; end;
    select * into c from public.customers where id = cust and business_id = _business_id;
    if c.id is null then raise exception 'Customer not found'; end if;
    if not (is_owner or public.has_business_permission(_business_id, 'crm.manage', c.branch_id)) then raise exception 'You are not allowed to request this'; end if;
    sid := c.id::text; label := c.name || ' (' || c.code || ')'; expect := c.code; scope := 'business';
    deps := jsonb_build_object(
      'loyalty_cards', (select count(*) from public.loyalty_cards where customer_id = c.id),
      'loyalty_accounts', (select count(*) from public.loyalty_accounts where customer_id = c.id),
      'visit_packs', (select count(*) from public.loyalty_visit_packs where customer_id = c.id),
      'vouchers', (select count(*) from public.customer_vouchers where customer_id = c.id));
  elsif _subject_type = 'staff' then
    begin staff := _subject_id::uuid; exception when others then raise exception 'Staff member not found'; end;
    select * into s from public.staff_members where id = staff and business_id = _business_id and deleted_at is null;
    if s.id is null then raise exception 'Staff member not found'; end if;
    if not (is_owner or public.has_business_permission(_business_id, 'staff.manage', s.branch_id)) then raise exception 'You are not allowed to request this'; end if;
    sid := s.id::text; label := s.full_name; expect := s.full_name; scope := 'business';
    deps := jsonb_build_object('has_login', s.user_id is not null, 'status', s.status);
  elsif _subject_type = 'owner' then
    if not is_owner then raise exception 'Only a verified owner of this business can request this'; end if;
    sid := lower(trim(coalesce(_subject_id, '')));
    if not exists (select 1 from public.business_owners o where o.business_id = _business_id and lower(o.email) = sid) then raise exception 'Owner not found'; end if;
    if (select count(*) from public.business_owners o where o.business_id = _business_id) <= 1 then
      raise exception 'This is the only owner. Add another owner first, or request closing the business account instead';
    end if;
    label := sid; expect := sid; scope := 'platform';
    deps := jsonb_build_object('owners', (select count(*) from public.business_owners o where o.business_id = _business_id));
  elsif _subject_type = 'business' then
    if not is_owner then raise exception 'Only a verified owner of this business can request closing it'; end if;
    if b.deleted_at is not null then raise exception 'This business is already in Deleted items'; end if;
    sid := b.id; label := b.name; expect := coalesce(nullif(b.bid, ''), b.id); alt := b.id; scope := 'platform';
    deps := jsonb_build_object(
      'customers', (select count(*) from public.customers where business_id = b.id),
      'staff', (select count(*) from public.staff_members where business_id = b.id),
      'locations', (select count(*) from public.branches where business_id = b.id));
  else
    raise exception 'Unknown request type';
  end if;

  if typed = '' or (typed <> upper(trim(expect)) and typed <> upper(coalesce(alt, expect))) then
    raise exception 'The confirmation text does not match this record';
  end if;
  select reference into open_ref from public.data_deletion_requests
    where business_id = _business_id and subject_type = _subject_type and subject_id = sid and status in ('pending','approved') limit 1;
  if open_ref is not null then raise exception 'A request for this record is already open (%)', open_ref; end if;

  loop
    ref := 'DR-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
    exit when not exists (select 1 from public.data_deletion_requests where reference = ref);
  end loop;
  insert into public.data_deletion_requests (reference, business_id, subject_type, subject_id, subject_label, reason, reviewer_scope, requested_by, requested_by_email, dependencies, history)
  values (ref, _business_id, _subject_type, sid, label, why, scope, uid, coalesce(me_email, ''), deps,
    jsonb_build_array(jsonb_build_object('at', now(), 'action', 'requested', 'by', coalesce(me_email, ''), 'note', why)))
  returning id into rid;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (uid, _business_id, 'deletion_request.requested', jsonb_build_object('reference', ref, 'subject_type', _subject_type, 'subject', label));
  if scope = 'platform' then
    insert into public.admin_notifications (event_key, category, title, body, link)
    values ('deletion_request:' || rid, 'system', case when _subject_type = 'business' then 'Business closure requested' else 'Owner removal requested' end,
      ref || ' · ' || b.name, '/admin?tab=deleted') on conflict do nothing;
  end if;
  return jsonb_build_object('id', rid, 'reference', ref, 'reviewer', scope);
end $fn$;

create or replace function public.deletion_request_decide(_id uuid, _decision text, _note text)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare uid uuid := auth.uid(); r public.data_deletion_requests; is_admin boolean; me_email text; note text := trim(coalesce(_note, '')); new_status text; deps jsonb;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  if _decision not in ('approve','reject') then raise exception 'Unknown decision'; end if;
  select * into r from public.data_deletion_requests where id = _id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  is_admin := public.has_role(uid, 'admin');
  if r.reviewer_scope = 'platform' then
    if not is_admin then raise exception 'Only the main admin can review this request'; end if;
  elsif not (is_admin or public.can_manage_business(r.business_id)) then
    raise exception 'Only the business owner or a manager can review this request';
  end if;
  if r.status <> 'pending' then raise exception 'This request is already %', r.status; end if;
  if length(note) > 1000 then raise exception 'The note is too long'; end if;
  deps := r.dependencies;
  if _decision = 'reject' then
    if length(note) < 3 then raise exception 'Please say why the request is rejected'; end if;
    new_status := 'rejected';
  else
    if public.has_legal_hold('business', r.business_id) then raise exception 'This business is under a legal hold. Release the hold before approving'; end if;
    if r.subject_type = 'owner' and (select count(*) from public.business_owners o where o.business_id = r.business_id) <= 1
       and exists (select 1 from public.business_owners o where o.business_id = r.business_id and lower(o.email) = r.subject_id) then
      raise exception 'This is now the only owner, so the access cannot be removed';
    end if;
    if r.subject_type = 'business' and is_admin and exists (select 1 from public.businesses where id = r.business_id) then
      deps := public.business_dependency_report(r.business_id);
    end if;
    new_status := 'approved';
  end if;
  select lower(u.email) into me_email from auth.users u where u.id = uid;
  update public.data_deletion_requests set status = new_status, decision_note = note, decided_by = uid, decided_by_email = coalesce(me_email, ''),
    decided_at = now(), dependencies = deps, updated_at = now(),
    history = history || jsonb_build_object('at', now(), 'action', new_status, 'by', coalesce(me_email, ''), 'note', note)
  where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (uid, r.business_id, 'deletion_request.' || new_status, jsonb_build_object('reference', r.reference, 'subject_type', r.subject_type, 'subject', r.subject_label, 'note', note));
  return jsonb_build_object('status', new_status, 'reference', r.reference);
end $fn$;

create or replace function public.deletion_request_cancel(_id uuid, _note text)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare uid uuid := auth.uid(); r public.data_deletion_requests; me_email text; note text := left(trim(coalesce(_note, '')), 1000);
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  select * into r from public.data_deletion_requests where id = _id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if not (r.requested_by = uid or public.has_role(uid, 'admin') or (r.reviewer_scope = 'business' and public.can_manage_business(r.business_id))) then
    raise exception 'You are not allowed to cancel this request';
  end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already %', r.status; end if;
  select lower(u.email) into me_email from auth.users u where u.id = uid;
  update public.data_deletion_requests set status = 'cancelled', updated_at = now(),
    history = history || jsonb_build_object('at', now(), 'action', 'cancelled', 'by', coalesce(me_email, ''), 'note', note)
  where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (uid, r.business_id, 'deletion_request.cancelled', jsonb_build_object('reference', r.reference, 'subject', r.subject_label, 'note', note));
  return jsonb_build_object('status', 'cancelled', 'reference', r.reference);
end $fn$;

-- Completion is never typed in by a person: it is recorded only when the database shows the record is really gone.
create or replace function public.deletion_request_verify(_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare uid uuid := auth.uid(); r public.data_deletion_requests; me_email text; done boolean := false; report jsonb; state text; until_ts timestamptz;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  select * into r from public.data_deletion_requests where id = _id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if not (r.requested_by = uid or public.has_role(uid, 'admin') or public.can_manage_business(r.business_id)) then
    raise exception 'You are not allowed to check this request';
  end if;
  if r.status <> 'approved' then
    return jsonb_build_object('completed', r.status = 'completed', 'status', r.status, 'message', 'This request is ' || r.status || '.');
  end if;
  if r.subject_type = 'customer' then
    done := not exists (select 1 from public.customers where id::text = r.subject_id);
    state := 'customer_record_removed';
  elsif r.subject_type = 'staff' then
    select recovery_until into until_ts from public.staff_members where id::text = r.subject_id and deleted_at is not null;
    if found then done := true; state := 'staff_in_recovery_period';
    elsif not exists (select 1 from public.staff_members where id::text = r.subject_id) then done := true; state := 'staff_record_removed'; end if;
  elsif r.subject_type = 'owner' then
    done := not exists (select 1 from public.business_owners o where o.business_id = r.business_id and lower(o.email) = r.subject_id);
    state := 'owner_access_removed';
  else
    if not exists (select 1 from public.businesses where id = r.business_id) then done := true; state := 'business_permanently_deleted';
    elsif exists (select 1 from public.businesses where id = r.business_id and deleted_at is not null) then done := true; state := 'business_in_deleted_items'; end if;
  end if;
  if not done then
    return jsonb_build_object('completed', false, 'status', 'approved', 'message', 'The record still exists. Remove it through its normal delete screen, then check again.');
  end if;
  report := jsonb_build_object('verified', true, 'state', state, 'checked_at', now(), 'recovery_until', until_ts,
    'not_covered', 'Stored files and backup copies are not checked by this report.');
  select lower(u.email) into me_email from auth.users u where u.id = uid;
  update public.data_deletion_requests set status = 'completed', completed_at = now(), completion_report = report, updated_at = now(),
    history = history || jsonb_build_object('at', now(), 'action', 'completed', 'by', coalesce(me_email, ''), 'note', state)
  where id = _id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (uid, r.business_id, 'deletion_request.completed', jsonb_build_object('reference', r.reference, 'subject', r.subject_label, 'state', state));
  return jsonb_build_object('completed', true, 'status', 'completed', 'state', state);
end $fn$;

revoke all on function public.deletion_request_create(text, text, text, text, text) from public, anon;
revoke all on function public.deletion_request_decide(uuid, text, text) from public, anon;
revoke all on function public.deletion_request_cancel(uuid, text) from public, anon;
revoke all on function public.deletion_request_verify(uuid) from public, anon;
grant execute on function public.deletion_request_create(text, text, text, text, text) to authenticated;
grant execute on function public.deletion_request_decide(uuid, text, text) to authenticated;
grant execute on function public.deletion_request_cancel(uuid, text) to authenticated;
grant execute on function public.deletion_request_verify(uuid) to authenticated;