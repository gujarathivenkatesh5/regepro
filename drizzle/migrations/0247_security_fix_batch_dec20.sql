-- 1. Staff awards: no self-awards by delegated managers
CREATE OR REPLACE FUNCTION public.staff_awards_no_self_award()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.is_my_staff(NEW.staff_id) AND NOT public.can_manage_business(NEW.business_id) THEN
    RAISE EXCEPTION 'You can''t give an award to yourself. Ask the business owner to give it.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS staff_awards_no_self_award ON public.staff_awards;
CREATE TRIGGER staff_awards_no_self_award BEFORE INSERT ON public.staff_awards
  FOR EACH ROW EXECUTE FUNCTION public.staff_awards_no_self_award();

-- 2. Platform referrals: growth team reads only; writes go through definer functions
DROP POLICY IF EXISTS "platform referrals admin" ON public.platform_referrals;
CREATE POLICY "platform referrals admin read" ON public.platform_referrals
  FOR SELECT TO authenticated USING (public.has_platform_permission('growth.manage'));

-- 3. No self-benefit for delegated growth managers
CREATE OR REPLACE FUNCTION public.caller_belongs_to_business(_business_id text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.business_owners o JOIN auth.users u ON u.id = auth.uid()
            WHERE o.business_id = _business_id AND lower(o.email) = lower(u.email))
    OR EXISTS (SELECT 1 FROM public.business_members m WHERE m.business_id = _business_id AND m.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.staff_members s WHERE s.business_id = _business_id AND s.user_id = auth.uid() AND s.deleted_at IS NULL))
$$;
REVOKE ALL ON FUNCTION public.caller_belongs_to_business(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.wallet_adjust(_business_id text, _amount_paise integer, _credit_type text, _note text, _expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rid uuid; bal int;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _amount_paise = 0 or abs(_amount_paise) > 100000000 then raise exception 'Enter an amount'; end if;
  if char_length(trim(coalesce(_note,''))) < 3 then raise exception 'Add a reason'; end if;
  if _amount_paise > 0 and not public.has_role(auth.uid(), 'admin') and public.caller_belongs_to_business(_business_id) then
    raise exception 'You can''t add credit to a business you belong to. Ask another admin.';
  end if;
  if _amount_paise < 0 then
    bal := public.promo_wallet_balance(_business_id);
    if bal + _amount_paise < 0 then raise exception 'Only % paise is available to deduct', bal; end if;
  end if;
  insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, idempotency_key, note, created_by)
  values (_business_id, case when _amount_paise > 0 then 'credit' else 'debit' end, _credit_type, _amount_paise, case when _amount_paise > 0 then _expires_at end, 'admin', 'admin:' || gen_random_uuid(), left(trim(_note), 300), auth.uid())
  returning id into rid;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'growth.wallet_adjusted', jsonb_build_object('amount_paise', _amount_paise, 'type', _credit_type));
  return rid;
end $function$;

CREATE OR REPLACE FUNCTION public.decide_referral(_referral_id uuid, _approve boolean, _reason text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.platform_referrals; rc public.referral_codes; s public.growth_settings;
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  select * into r from public.platform_referrals where id = _referral_id for update;
  if not found or r.status not in ('registered','qualified') then raise exception 'This referral has already been decided'; end if;
  if not _approve then
    update public.platform_referrals set status = 'rejected', reason = left(coalesce(_reason,''), 300), decided_at = now() where id = r.id;
    -- A rejected referral never earns: cancel its unpaid commissions (paid ones stay settled).
    update public.affiliate_commissions set status = 'rejected', note = left('Referral rejected: ' || coalesce(_reason,''), 300), decided_by = auth.uid(), decided_at = now()
      where referral_id = r.id and status in ('pending','approved');
    return;
  end if;
  if r.status <> 'qualified' then raise exception 'Only referrals with a qualifying payment can be rewarded'; end if;
  select * into rc from public.referral_codes where id = r.code_id;
  select * into s from public.growth_settings where id = 1;
  if rc.business_id is not null and r.reward_paise > 0 then
    if not public.has_role(auth.uid(), 'admin') and public.caller_belongs_to_business(rc.business_id) then
      raise exception 'You can''t approve a reward for a business you belong to. Ask another admin.';
    end if;
    insert into public.promo_wallet_ledger (business_id, entry_type, credit_type, amount_paise, expires_at, source, source_ref, idempotency_key, note, created_by)
    values (rc.business_id, 'credit', 'referral', r.reward_paise, now() + make_interval(days => s.referral_credit_days), 'referral', r.id::text, 'referral:' || r.id, 'Referral reward (approved)', auth.uid())
    on conflict (idempotency_key) do nothing;
  end if;
  update public.platform_referrals set status = 'rewarded', reason = left(coalesce(_reason,''), 300), decided_at = now() where id = r.id;
end $function$;

-- 4. Approval requests: creator access needs current membership
DROP POLICY IF EXISTS "approvals read" ON public.approval_requests;
CREATE POLICY "approvals read" ON public.approval_requests FOR SELECT TO authenticated
  USING ((created_by = auth.uid() AND public.in_business(business_id)) OR public.has_business_permission(business_id, 'approvals.decide'::text));
DROP POLICY IF EXISTS "approvals cancel" ON public.approval_requests;
CREATE POLICY "approvals cancel" ON public.approval_requests FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND status = 'pending'::text AND public.in_business(business_id))
  WITH CHECK (status = ANY (ARRAY['pending'::text, 'cancelled'::text]) AND decided_by IS NULL);

-- 5. Organization portfolio: withdrawn businesses are hidden from organization members
CREATE OR REPLACE FUNCTION public.org_portfolio(_group_id uuid)
 RETURNS TABLE(business_id text, bid text, name text, account_status text, link_status text, access_level text, department_id uuid, plan_id text, feedback_30d integer, drafts_30d integer, avg_rating numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me text := public.org_role(_group_id); mem public.organization_members; platform boolean := public.has_platform_permission('businesses.view');
begin
  if me is null and not platform then raise exception 'Not allowed'; end if;
  if not platform and not exists (select 1 from public.business_groups g where g.id = _group_id and g.status = 'active') then raise exception 'This organization is suspended'; end if;
  select * into mem from public.organization_members m where m.group_id = _group_id and m.status = 'active' and m.user_id = auth.uid() limit 1;
  return query
  select b.id, b.bid, b.name, b.account_status, l.status, l.access_level, l.department_id, public.business_plan_id(b.id),
    case when l.status = 'active' then (select count(*)::int from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null and f.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select count(*)::int from public.review_drafts d where d.business_id = b.id and d.created_at > now() - interval '30 days') end,
    case when l.status = 'active' then (select round(avg(f.rating)::numeric, 2) from public.feedback f where f.business_id = b.id and f.deleted_at is null and f.archived_at is null and f.created_at > now() - interval '90 days') end
  from public.business_group_members l join public.businesses b on b.id = l.business_id
  where l.group_id = _group_id and b.deleted_at is null and b.archived_at is null and b.account_status <> 'archived'
    and (l.status in ('active','pending') or platform)
    and (me in ('owner','admin') or me is null
         or (mem.id is not null and (mem.department_id is null or mem.department_id = l.department_id) and (cardinality(mem.business_ids) = 0 or b.id = any(mem.business_ids))))
  order by b.name;
end $function$;