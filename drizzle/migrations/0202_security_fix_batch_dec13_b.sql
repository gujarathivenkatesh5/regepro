CREATE OR REPLACE FUNCTION public.admin_backfill_user_ids()
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare n int := 0; u record;
begin
  if not (public.has_role(auth.uid(), 'admin') or public.has_platform_permission('businesses.manage')) then return 0; end if;
  for u in select id from auth.users au where not exists (select 1 from public.entity_ids e where e.entity_type = 'user' and e.entity_key = au.id::text) loop
    perform public.assign_entity_id('user', u.id::text, null, null, u.id); n := n + 1;
  end loop;
  return n;
end $function$;

DROP POLICY IF EXISTS "expenses read" ON public.expenses;
CREATE POLICY "expenses read" ON public.expenses FOR SELECT TO authenticated USING (
  has_any_business_permission(business_id, ARRAY['finance.view','finance.manage','expenses.approve'], branch_id)
  OR (staff_id IS NOT NULL AND staff_id = my_staff_id(business_id))
  OR (created_by = auth.uid() AND (is_business_staff(business_id) OR can_manage_business(business_id)))
);

DROP POLICY IF EXISTS "CRM managers add targets" ON public.sales_targets;
CREATE POLICY "CRM managers add targets" ON public.sales_targets FOR INSERT TO authenticated WITH CHECK (
  has_business_permission(business_id, 'crm.manage', NULL::uuid)
  AND (staff_id IS NULL OR EXISTS (SELECT 1 FROM staff_members s WHERE s.id = sales_targets.staff_id AND s.business_id = sales_targets.business_id))
  AND (staff_id IS NULL OR staff_id IS DISTINCT FROM my_staff_id(business_id) OR can_manage_business(business_id))
);
DROP POLICY IF EXISTS "CRM managers delete targets" ON public.sales_targets;
CREATE POLICY "CRM managers delete targets" ON public.sales_targets FOR DELETE TO authenticated USING (
  has_business_permission(business_id, 'crm.manage', NULL::uuid)
  AND (staff_id IS NULL OR staff_id IS DISTINCT FROM my_staff_id(business_id) OR can_manage_business(business_id))
);

CREATE OR REPLACE FUNCTION public.commission_rule_self_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare mine uuid;
begin
  if auth.uid() is null or public.has_role(auth.uid(), 'admin') then return new; end if;
  select id into mine from public.affiliates where user_id = auth.uid() limit 1;
  if mine is not null and (new.affiliate_id is null or new.affiliate_id = mine) then
    raise exception 'You are an affiliate, so you cannot create or edit commission rules that apply to yourself. Ask the main admin.';
  end if;
  if tg_op = 'UPDATE' and mine is not null and (old.affiliate_id is null or old.affiliate_id = mine) then
    raise exception 'You are an affiliate, so you cannot edit commission rules that apply to yourself. Ask the main admin.';
  end if;
  return new;
end $$;
DROP TRIGGER IF EXISTS commission_rule_self_guard ON public.affiliate_commission_rules;
CREATE TRIGGER commission_rule_self_guard BEFORE INSERT OR UPDATE ON public.affiliate_commission_rules
FOR EACH ROW EXECUTE FUNCTION public.commission_rule_self_guard();

CREATE OR REPLACE FUNCTION public.commission_rule_self_delete_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
declare mine uuid;
begin
  if auth.uid() is null or public.has_role(auth.uid(), 'admin') then return old; end if;
  select id into mine from public.affiliates where user_id = auth.uid() limit 1;
  if mine is not null and (old.affiliate_id is null or old.affiliate_id = mine) then
    raise exception 'You are an affiliate, so you cannot remove commission rules that apply to yourself.';
  end if;
  return old;
end $$;
DROP TRIGGER IF EXISTS commission_rule_self_delete_guard ON public.affiliate_commission_rules;
CREATE TRIGGER commission_rule_self_delete_guard BEFORE DELETE ON public.affiliate_commission_rules
FOR EACH ROW EXECUTE FUNCTION public.commission_rule_self_delete_guard();

DO $do$
declare src text;
begin
  src := pg_get_functiondef('public.loyalty_enroll_ref(uuid,text,text,text)'::regprocedure);
  src := replace(src, E'  select id into cust from public.customers where business_id = p.business_id and phone_key = pkey order by created_at limit 1;\n  if cust is null then\n    insert into public.customers (business_id, name, phone, source)\n    values (p.business_id, btrim(_name), btrim(_phone), ''loyalty'') returning id into cust;\n  end if;',
    E'  insert into public.customers (business_id, name, phone, source)\n  values (p.business_id, btrim(_name), btrim(_phone), ''loyalty'') returning id into cust;');
  if position('select id into cust from public.customers' in src) > 0 then raise exception 'loyalty_enroll_ref patch did not apply'; end if;
  execute src;
end $do$;