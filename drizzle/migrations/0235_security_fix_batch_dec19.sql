-- 1. Temporary-password gate, mirrored from what the header prompts for (owner login row, or an active workplace).
CREATE OR REPLACE FUNCTION public.password_change_pending()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select auth.uid() is not null and (
    exists (select 1 from public.owner_accounts o where o.user_id = auth.uid() and o.must_change_password)
    or exists (
      select 1 from public.staff_members s join public.businesses b on b.id = s.business_id
      where s.user_id = auth.uid() and s.must_change_password and s.status = 'active'
        and s.deleted_at is null and s.archived_at is null
        and (s.access_expires_at is null or s.access_expires_at > now())
        and b.deleted_at is null and b.archived_at is null and b.account_status = 'active'))
$function$;
REVOKE ALL ON FUNCTION public.password_change_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_change_pending() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_manage_business(_business_id text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select not public.view_as_active_for(_business_id) and (public.has_role(auth.uid(), 'admin')
    or (not public.password_change_pending() and (
    public.admin_access_active('business', _business_id)
    or exists (
    select 1 from public.businesses b
    where b.id = _business_id
      and b.deleted_at is null
      and b.account_status not in ('suspended','archived')
      and (
        exists (
          select 1 from public.business_owners o
          join auth.users u on u.id = auth.uid()
          where o.business_id = b.id and lower(o.email) = lower(u.email) and u.email_confirmed_at is not null
        )
        or exists (
          select 1 from public.business_members m
          where m.business_id = b.id and m.user_id = auth.uid()
            and m.status = 'active' and m.role in ('owner','manager')
        )
        or public.org_can_manage_business(b.id)
      )
  ))))
$function$;

CREATE OR REPLACE FUNCTION public.has_any_business_permission(_business_id text, _permissions text[], _branch_id uuid DEFAULT NULL::uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 SELECT NOT public.view_as_active_for(_business_id) AND (public.can_manage_business(_business_id) OR (NOT public.password_change_pending() AND EXISTS (
 SELECT 1 FROM public.staff_members s JOIN public.business_roles r ON r.id=s.role_id JOIN public.businesses b ON b.id=s.business_id
 WHERE s.business_id=_business_id AND r.business_id=s.business_id AND s.user_id=auth.uid() AND s.status='active' AND s.deleted_at IS NULL AND s.archived_at IS NULL
 AND r.is_active AND (s.access_expires_at IS NULL OR s.access_expires_at>now()) AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active'
 AND r.permissions && _permissions AND (r.scope='business' OR (s.branch_id IS NOT NULL AND s.branch_id=_branch_id)))))
$function$;

CREATE OR REPLACE FUNCTION public.is_business_staff(_business_id text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select not public.password_change_pending() and exists (
    select 1 from public.staff_members s join public.businesses b on b.id = s.business_id
    where s.business_id = _business_id and s.user_id = auth.uid() and s.status = 'active'
      and (s.access_expires_at is null or s.access_expires_at > now())
      and b.account_status not in ('suspended','archived')
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_my_staff(_staff_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select not public.password_change_pending() and exists (select 1 from public.staff_members where id = _staff_id and user_id = auth.uid()
    and status in ('invited','active') and (access_expires_at is null or access_expires_at > now()))
$function$;

CREATE OR REPLACE FUNCTION public.active_staff_for_me(_staff_id uuid)
 RETURNS staff_members LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare s public.staff_members;
begin
  if public.password_change_pending() then raise exception 'Set your own password before using work tools'; end if;
  select * into s from public.staff_members where id = _staff_id and user_id = auth.uid() and status = 'active'
    and (access_expires_at is null or access_expires_at > now());
  if not found then raise exception 'You are not an active staff member of this business'; end if;
  if exists (select 1 from public.businesses where id = s.business_id and account_status in ('suspended','archived')) then
    raise exception 'This business account is paused';
  end if;
  return s;
end $function$;

-- While a temporary password is pending the list only says "change your password": no names, roles or permissions.
CREATE OR REPLACE FUNCTION public.my_workplaces()
 RETURNS TABLE(staff_id uuid, business_id text, business_name text, bid text, full_name text, job_title text, role_name text, permissions text[], role_scope text, branch_id uuid, branch_name text, shift_name text, shift_start time without time zone, shift_end time without time zone, timezone text, must_change_password boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
 WITH p AS (SELECT public.password_change_pending() AS pend)
 SELECT s.id,b.id,CASE WHEN p.pend THEN '' ELSE b.name END,CASE WHEN p.pend THEN '' ELSE b.bid END,s.full_name,
  CASE WHEN p.pend THEN '' ELSE s.job_title END,CASE WHEN p.pend THEN NULL ELSE r.name END,
  CASE WHEN r.is_active AND NOT p.pend THEN coalesce(r.permissions,'{}') ELSE '{}'::text[] END,coalesce(r.scope,'business'),
  CASE WHEN p.pend THEN NULL ELSE s.branch_id END,CASE WHEN p.pend THEN NULL ELSE br.name END,CASE WHEN p.pend THEN NULL ELSE sh.name END,
  CASE WHEN p.pend THEN NULL ELSE sh.start_time END,CASE WHEN p.pend THEN NULL ELSE sh.end_time END,b.timezone,s.must_change_password
 FROM p CROSS JOIN public.staff_members s JOIN public.businesses b ON b.id=s.business_id LEFT JOIN public.business_roles r ON r.id=s.role_id AND r.business_id=s.business_id
 LEFT JOIN public.branches br ON br.id=s.branch_id AND br.deleted_at IS NULL AND br.archived_at IS NULL LEFT JOIN public.shifts sh ON sh.id=s.shift_id AND sh.is_active
 WHERE s.user_id=auth.uid() AND s.status='active' AND s.deleted_at IS NULL AND s.archived_at IS NULL AND (s.access_expires_at IS NULL OR s.access_expires_at>now())
 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active' ORDER BY b.name
$function$;

-- 2. Purchase-order approvals: the amount always comes from the order, and is re-read when deciding.
CREATE OR REPLACE FUNCTION public.approval_requests_ref_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare amt numeric;
begin
  if new.ref_table = 'expenses' and new.ref_id is not null then
    select amount into amt from public.expenses where id = new.ref_id and business_id = new.business_id;
    if not found then raise exception 'The linked expense was not found in this business'; end if;
    new.amount := amt;
  elsif new.ref_table = 'purchase_orders' and new.ref_id is not null then
    select total into amt from public.purchase_orders where id = new.ref_id and business_id = new.business_id;
    if not found then raise exception 'The linked purchase order was not found in this business'; end if;
    new.amount := amt;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.decide_approval(_id uuid, _approve boolean, _note text DEFAULT ''::text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare r public.approval_requests; lim numeric; st text; amt numeric;
begin
  select * into r from public.approval_requests where id = _id for update;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if not public.has_business_permission(r.business_id, 'approvals.decide') then raise exception 'You cannot decide approvals here'; end if;
  if r.created_by = auth.uid() and not public.can_manage_business(r.business_id) then raise exception 'You cannot approve your own request'; end if;
  -- The limit is checked against the linked record's current value, never a typed amount.
  if r.ref_id is not null and r.ref_table = 'purchase_orders' then
    select total into amt from public.purchase_orders where id = r.ref_id and business_id = r.business_id for update;
    if found then r.amount := amt; end if;
  elsif r.ref_id is not null and r.ref_table = 'expenses' then
    select amount into amt from public.expenses where id = r.ref_id and business_id = r.business_id for update;
    if found then r.amount := amt; end if;
  end if;
  if not public.can_manage_business(r.business_id) and r.amount is not null then
    select max(coalesce(ro.approval_limit, 1e15)) into lim from public.staff_members s join public.business_roles ro on ro.id = s.role_id
      where s.business_id = r.business_id and s.user_id = auth.uid() and s.status = 'active' and 'approvals.decide' = any(ro.permissions);
    if lim is not null and r.amount > lim then raise exception 'This amount is above your approval limit (%)', lim; end if;
  end if;
  st := case when _approve then 'approved' else 'rejected' end;
  update public.approval_requests set amount = r.amount, status = st, decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(_note, ''), 500) where id = _id;
  return st;
end $function$;

-- 3. Nobody, the main admin included, sets a commission rule made for their own affiliate account.
CREATE OR REPLACE FUNCTION public.commission_rule_self_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare mine uuid;
begin
  if auth.uid() is null then return new; end if;
  select id into mine from public.affiliates where user_id = auth.uid() limit 1;
  if mine is null then return new; end if;
  if public.has_role(auth.uid(), 'admin') then
    if new.affiliate_id = mine or (tg_op = 'UPDATE' and old.affiliate_id = mine) then
      raise exception 'You cannot create or edit a commission rule made for your own affiliate account.';
    end if;
    return new;
  end if;
  if new.affiliate_id is null or new.affiliate_id = mine then
    raise exception 'You are an affiliate, so you cannot create or edit commission rules that apply to yourself. Ask the main admin.';
  end if;
  if tg_op = 'UPDATE' and (old.affiliate_id is null or old.affiliate_id = mine) then
    raise exception 'You are an affiliate, so you cannot edit commission rules that apply to yourself. Ask the main admin.';
  end if;
  return new;
end $function$;