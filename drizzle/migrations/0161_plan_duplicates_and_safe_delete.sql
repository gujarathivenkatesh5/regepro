CREATE UNIQUE INDEX IF NOT EXISTS plans_active_name_uniq ON public.plans (
  lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))), plan_category, currency, coalesce(custom_business_id, '')
) WHERE status <> 'archived';

ALTER TABLE public.subscription_payments
  ADD CONSTRAINT subscription_payments_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE NO ACTION,
  ADD CONSTRAINT subscription_payments_from_plan_id_fkey FOREIGN KEY (from_plan_id) REFERENCES public.plans(id) ON DELETE NO ACTION;
ALTER TABLE public.subscription_history
  ADD CONSTRAINT subscription_history_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id) ON DELETE NO ACTION;
ALTER TABLE public.subscription_plan_changes
  ADD CONSTRAINT subscription_plan_changes_from_plan_fkey FOREIGN KEY (from_plan) REFERENCES public.plans(id) ON DELETE NO ACTION;

CREATE OR REPLACE FUNCTION public.plan_usage_counts(_plan_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select jsonb_build_object(
    'businesses', (select count(*) from business_plans where plan_id = _plan_id),
    'active_subscriptions', (select count(*) from business_plans where plan_id = _plan_id and (expires_at is null or expires_at > now())),
    'payments', (select count(*) from subscription_payments where plan_id = _plan_id or from_plan_id = _plan_id),
    'history', (select count(*) from subscription_history where plan_id = _plan_id),
    'plan_changes', (select count(*) from subscription_plan_changes where from_plan = _plan_id or to_plan = _plan_id),
    'deals', (select count(*) from custom_pricing_deals where plan_id = _plan_id),
    'groups', (select count(*) from business_groups where plan_id = _plan_id),
    'coupons', (select count(*) from coupons where _plan_id = any(plan_ids)),
    'discounts', (select count(*) from platform_discounts where _plan_id = any(eligible_plan_ids))
  )
$$;
REVOKE EXECUTE ON FUNCTION public.plan_usage_counts(text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.plan_usage(_plan_ids text[])
RETURNS TABLE (plan_id text, usage jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_platform_permission_for(auth.uid(), 'businesses.view') THEN
    RAISE EXCEPTION 'Missing permission: Plans & businesses';
  END IF;
  IF coalesce(array_length(_plan_ids, 1), 0) > 500 THEN RAISE EXCEPTION 'Too many plans'; END IF;
  RETURN QUERY SELECT p.id, public.plan_usage_counts(p.id) FROM public.plans p WHERE p.id = ANY(_plan_ids);
END $$;
REVOKE EXECUTE ON FUNCTION public.plan_usage(text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.plan_usage(text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_plan(_plan_id text, _confirm_name text, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.plans; u jsonb; k text; blocked boolean := false;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only the Master Admin can permanently delete plans';
  END IF;
  IF _plan_id = 'trial' THEN RAISE EXCEPTION 'The free trial plan is the fallback plan and cannot be deleted'; END IF;
  -- Row lock: new assignments, payments, deals and groups need a key-share lock on this row, so they wait and then fail.
  SELECT * INTO p FROM public.plans WHERE id = _plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'That plan no longer exists'; END IF;
  IF lower(btrim(regexp_replace(coalesce(_confirm_name, ''), '\s+', ' ', 'g'))) <> lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g'))) THEN
    RAISE EXCEPTION 'Type the plan name exactly to confirm';
  END IF;
  u := public.plan_usage_counts(_plan_id);
  FOR k IN SELECT jsonb_object_keys(u) LOOP
    IF (u ->> k)::int > 0 THEN blocked := true; END IF;
  END LOOP;
  IF blocked THEN
    RAISE EXCEPTION 'This plan is still in use (%), so it cannot be deleted. Archive it instead.', u::text;
  END IF;
  DELETE FROM public.plans WHERE id = _plan_id;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), p.custom_business_id, 'plan.permanently_deleted',
          jsonb_build_object('plan', p.id, 'reason', left(coalesce(_reason, ''), 300), 'snapshot', to_jsonb(p)));
  RETURN jsonb_build_object('deleted', p.id);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_delete_plan(text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_plan(text, text, text) TO authenticated, service_role;