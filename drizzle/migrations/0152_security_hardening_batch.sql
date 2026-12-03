DROP POLICY IF EXISTS "AI admins update mode policy" ON public.ai_access_mode_policy;
DROP POLICY IF EXISTS "AI admins write mode policy" ON public.ai_access_mode_policy;
CREATE POLICY "AI admins update mode policy" ON public.ai_access_mode_policy FOR UPDATE TO authenticated
  USING (public.has_platform_permission('ai.manage') AND (account_level <> 'admin' OR public.has_role(auth.uid(), 'admin')))
  WITH CHECK (public.has_platform_permission('ai.manage') AND (account_level <> 'admin' OR public.has_role(auth.uid(), 'admin')));
CREATE POLICY "AI admins write mode policy" ON public.ai_access_mode_policy FOR INSERT TO authenticated
  WITH CHECK (public.has_platform_permission('ai.manage') AND (account_level <> 'admin' OR public.has_role(auth.uid(), 'admin')));

CREATE OR REPLACE FUNCTION public.owns_business_group(_group_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ select exists (select 1 from public.business_groups g where g.id = _group_id and g.owner_user_id = auth.uid() and g.status = 'active') $$;

CREATE OR REPLACE FUNCTION public.org_role(_group_id uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  select case
    when public.admin_access_active('organization', _group_id::text) then 'owner'
    when exists (select 1 from public.business_groups g where g.id = _group_id and g.owner_user_id = auth.uid() and g.status = 'active') then 'owner'
    else (select m.role from public.organization_members m join public.business_groups g on g.id = m.group_id
          left join auth.users u on u.id = auth.uid()
          where m.group_id = _group_id and m.status = 'active' and g.status = 'active'
            and (m.user_id = auth.uid() or (m.user_id is null and u.email_confirmed_at is not null and lower(m.email) = lower(u.email)))
          limit 1)
  end
$$;

CREATE OR REPLACE FUNCTION public.enforce_branch_move_limit()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare lim int; cnt int;
begin
  if new.business_id is distinct from old.business_id then
    lim := public.business_limit(new.business_id, 'branches');
    select count(*) into cnt from public.branches where business_id = new.business_id;
    if lim is not null and cnt >= lim then
      raise exception 'Plan limit reached for branches: your plan allows %. Ask your admin to upgrade.', lim;
    end if;
  end if;
  return new;
end $$;
REVOKE EXECUTE ON FUNCTION public.enforce_branch_move_limit() FROM public, anon, authenticated;
CREATE TRIGGER branches_plan_limit_move BEFORE UPDATE OF business_id ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_move_limit();

DROP POLICY IF EXISTS "CRM managers edit targets" ON public.sales_targets;
CREATE POLICY "CRM managers edit targets" ON public.sales_targets FOR UPDATE TO authenticated
  USING (public.has_business_permission(business_id, 'crm.manage', NULL::uuid)
         AND (staff_id IS NULL OR staff_id IS DISTINCT FROM public.my_staff_id(business_id) OR public.can_manage_business(business_id)))
  WITH CHECK (public.has_business_permission(business_id, 'crm.manage', NULL::uuid)
         AND (staff_id IS NULL OR EXISTS (SELECT 1 FROM public.staff_members s WHERE s.id = sales_targets.staff_id AND s.business_id = sales_targets.business_id))
         AND (staff_id IS NULL OR staff_id IS DISTINCT FROM public.my_staff_id(business_id) OR public.can_manage_business(business_id)));