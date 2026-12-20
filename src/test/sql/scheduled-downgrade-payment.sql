-- Privileged rollback-only test of the existing database payment boundary; no external payments.
DO $$
DECLARE boss uuid; lower_plan text; current_plan text; upper_plan text; test_business text; target text; kind text;
  p uuid; scheduled uuid; old_end timestamptz; actual_end timestamptz; n int;
BEGIN
  SELECT user_id INTO boss FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF boss IS NULL THEN RAISE EXCEPTION 'Needs existing administrator'; END IF;
  SELECT id INTO lower_plan FROM public.plans WHERE NOT is_custom AND id NOT IN ('trial','enterprise') ORDER BY position,id LIMIT 1;
  SELECT id INTO current_plan FROM public.plans WHERE NOT is_custom AND id NOT IN ('trial','enterprise') AND position > (SELECT position FROM public.plans WHERE id=lower_plan) ORDER BY position,id LIMIT 1;
  SELECT id INTO upper_plan FROM public.plans WHERE NOT is_custom AND id NOT IN ('trial','enterprise') AND position > (SELECT position FROM public.plans WHERE id=current_plan) ORDER BY position,id LIMIT 1;
  IF upper_plan IS NULL THEN RAISE EXCEPTION 'Needs three existing ranked plans'; END IF;
  PERFORM set_config('request.jwt.claim.sub',boss::text,true);
  FOREACH kind IN ARRAY ARRAY['renewal','upgrade'] LOOP
    test_business := CASE WHEN kind='renewal' THEN 'SDP20TEST1' ELSE 'SDP20TEST2' END;
    target := CASE WHEN kind='renewal' THEN current_plan ELSE upper_plan END;
    old_end := now()+interval '3 days';
    INSERT INTO public.businesses(id,name,setup_completed,subscription_status,paid_until) VALUES (test_business,'Disposable downgrade payment',true,'active',old_end);
    INSERT INTO public.business_plans(business_id,plan_id) VALUES (test_business,current_plan);
    INSERT INTO public.subscription_plan_changes(business_id,from_plan,to_plan,effective_at,requested_by) VALUES (test_business,current_plan,lower_plan,old_end,boss) RETURNING id INTO scheduled;
    INSERT INTO public.subscription_payments(business_id,plan_id,months,amount_paise,created_by,change_kind,from_plan_id) VALUES (test_business,target,1,100,boss,kind,current_plan) RETURNING id INTO p;
    IF (SELECT status FROM public.subscription_plan_changes WHERE id=scheduled) <> 'scheduled' THEN RAISE EXCEPTION 'Checkout cancelled downgrade'; END IF;
    UPDATE public.subscription_payments SET status='failed' WHERE id=p;
    IF public.apply_subscription_payment(p,'rollback-only-failed') THEN RAISE EXCEPTION 'Failed payment applied'; END IF;
    IF (SELECT status FROM public.subscription_plan_changes WHERE id=scheduled) <> 'scheduled' THEN RAISE EXCEPTION 'Failed payment cancelled downgrade'; END IF;
    INSERT INTO public.subscription_payments(business_id,plan_id,months,amount_paise,created_by,change_kind,from_plan_id) VALUES (test_business,target,1,100,boss,kind,current_plan) RETURNING id INTO p;
    IF NOT public.apply_subscription_payment(p,'rollback-only-confirmed') THEN RAISE EXCEPTION 'Payment application failed'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.subscription_plan_changes WHERE id=scheduled AND status='cancelled' AND resolved_payment_id=p) THEN RAISE EXCEPTION 'Payment did not cancel downgrade'; END IF;
    IF (SELECT plan_id FROM public.business_plans WHERE business_id=test_business) <> target THEN RAISE EXCEPTION 'Wrong applied plan'; END IF;
    SELECT paid_until INTO actual_end FROM public.businesses WHERE id=test_business;
    IF kind='renewal' AND actual_end <> old_end+interval '1 month' THEN RAISE EXCEPTION 'Renewal lost paid time'; END IF;
    IF public.apply_subscription_payment(p,'rollback-only-confirmed') THEN RAISE EXCEPTION 'Repeat payment applied'; END IF;
    SELECT count(*) INTO n FROM public.billing_records WHERE business_id=test_business;
    IF n<>1 THEN RAISE EXCEPTION 'Duplicate billing records'; END IF;
  END LOOP;
  RAISE EXCEPTION 'SCHEDULED_DOWNGRADE_PAYMENT_OK';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'SCHEDULED_DOWNGRADE_PAYMENT_OK' THEN RAISE; END IF;
  RAISE NOTICE 'SCHEDULED_DOWNGRADE_PAYMENT_OK; all fixtures rolled back';
END $$;