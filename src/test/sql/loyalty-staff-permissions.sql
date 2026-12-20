-- Run through Lovable Cloud's privileged SQL tool. Every fixture rolls back; nothing is kept.
-- Rule: each loyalty action needs its own staff right (or full loyalty management), decided in the database;
-- any loyalty right lets staff read their own business's cards, and nobody reaches another business.
DO $$
DECLARE
  boss uuid; staff uuid := gen_random_uuid(); other uuid := gen_random_uuid(); me text := current_user;
  p uuid; r uuid; r2 uuid; ca text; a public.loyalty_cards; n int;
BEGIN
  SELECT user_id INTO boss FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  IF boss IS NULL THEN RAISE EXCEPTION 'Needs an existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  INSERT INTO public.businesses(id, name, setup_completed, demo_end_date) VALUES
    ('LSP20TEST1', 'Disposable staff rights', true, now() + interval '1 day'), ('LSP20TEST2', 'Disposable other shop', true, now() + interval '1 day');
  INSERT INTO public.loyalty_programs(business_id, name, reward, stamps_required, cooldown_minutes) VALUES ('LSP20TEST1', 'Test card', 'Free tea', 8, 0) RETURNING id INTO p;
  ca := public.loyalty_enroll_ref(p, 'Asha', '9000000001', NULL);
  PERFORM public.loyalty_enroll_ref(p, 'Bina', '9000000002', NULL);
  SELECT * INTO a FROM public.loyalty_cards WHERE code = ca;
  INSERT INTO public.business_roles(business_id, name, permissions, scope) VALUES ('LSP20TEST1', 'Stamp only', ARRAY['loyalty.earn'], 'business') RETURNING id INTO r;
  INSERT INTO public.business_roles(business_id, name, permissions, scope) VALUES ('LSP20TEST2', 'Loyalty lead', ARRAY['loyalty.manage'], 'business') RETURNING id INTO r2;
  INSERT INTO public.staff_members(business_id, user_id, full_name, role_id, status) VALUES ('LSP20TEST1', staff, 'Counter person', r, 'active');
  INSERT INTO public.staff_members(business_id, user_id, full_name, role_id, status) VALUES ('LSP20TEST2', other, 'Other shop lead', r2, 'active');

  -- Owner side keeps everything.
  IF NOT (public.loyalty_can('LSP20TEST1','manage') AND public.loyalty_can('LSP20TEST1','correct') AND public.loyalty_can('LSP20TEST1','read')) THEN RAISE EXCEPTION 'Owner lost loyalty rights'; END IF;
  IF public.loyalty_can('LSP20TEST1','anything') THEN RAISE EXCEPTION 'Unknown action allowed'; END IF;

  -- Stamp-only staff: can stamp and read, nothing else.
  PERFORM set_config('request.jwt.claim.sub', staff::text, true);
  IF NOT public.loyalty_can('LSP20TEST1','earn') OR NOT public.loyalty_can('LSP20TEST1','read') THEN RAISE EXCEPTION 'Stamp-only staff cannot stamp or read'; END IF;
  IF public.loyalty_can('LSP20TEST1','redeem') OR public.loyalty_can('LSP20TEST1','sell') OR public.loyalty_can('LSP20TEST1','correct') OR public.loyalty_can('LSP20TEST1','enrol')
     OR public.loyalty_can('LSP20TEST1','referrals') OR public.loyalty_can('LSP20TEST1','manage') OR public.loyalty_can('LSP20TEST2','read') THEN RAISE EXCEPTION 'Stamp-only staff has extra rights'; END IF;
  PERFORM public.loyalty_stamp(ca, 1, '');
  SELECT stamps INTO n FROM public.loyalty_cards WHERE id = a.id;
  IF n <> 1 THEN RAISE EXCEPTION 'Stamp was not added (%)', n; END IF;
  BEGIN PERFORM public.loyalty_redeem(ca, ''); RAISE EXCEPTION 'Stamp-only staff redeemed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_correct_stamp(ca, 0, 0, 'Trying a correction', gen_random_uuid()); RAISE EXCEPTION 'Stamp-only staff corrected';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_add(p, 'Extra', '9000000005'); RAISE EXCEPTION 'Stamp-only staff added a card holder';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'program_unavailable' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_freeze(a.id, true, 'Trying a hold'); RAISE EXCEPTION 'Stamp-only staff put a card on hold';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.loyalty_program_set_status(p, 'paused'); RAISE EXCEPTION 'Stamp-only staff paused a programme';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'not_allowed' THEN RAISE; END IF; END;
  -- Reading through the app's own access rules.
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO n FROM public.loyalty_cards WHERE business_id = 'LSP20TEST1';
  PERFORM set_config('role', me, true);
  IF n <> 2 THEN RAISE EXCEPTION 'Stamp-only staff sees % cards, expected 2', n; END IF;

  -- Staff of another shop, even a loyalty lead there, reach nothing here.
  PERFORM set_config('request.jwt.claim.sub', other::text, true);
  IF public.loyalty_can('LSP20TEST1','read') OR public.loyalty_can('LSP20TEST1','earn') OR NOT public.loyalty_can('LSP20TEST2','manage') THEN RAISE EXCEPTION 'Cross-business rights are wrong'; END IF;
  BEGIN PERFORM public.loyalty_stamp(ca, 1, ''); RAISE EXCEPTION 'Another shop stamped this card';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO n FROM public.loyalty_cards WHERE business_id = 'LSP20TEST1';
  PERFORM set_config('role', me, true);
  IF n <> 0 THEN RAISE EXCEPTION 'Another shop sees % cards', n; END IF;

  -- Changing the role changes the rights at once: redeem + correct, no stamping.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  UPDATE public.business_roles SET permissions = ARRAY['loyalty.redeem','loyalty.correct'] WHERE id = r;
  PERFORM set_config('request.jwt.claim.sub', staff::text, true);
  IF public.loyalty_can('LSP20TEST1','earn') OR NOT public.loyalty_can('LSP20TEST1','redeem') OR NOT public.loyalty_can('LSP20TEST1','correct') THEN RAISE EXCEPTION 'Role change not applied'; END IF;
  BEGIN PERFORM public.loyalty_stamp(ca, 1, ''); RAISE EXCEPTION 'Staff without the stamping right stamped';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.loyalty_redeem(ca, ''); RAISE EXCEPTION 'A card with no reward was redeemed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM IN ('card_not_found', 'A card with no reward was redeemed') THEN RAISE EXCEPTION 'Redeem right not honoured: %', SQLERRM; END IF; END;

  -- A switched-off role gives nothing.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  UPDATE public.business_roles SET is_active = false WHERE id = r;
  PERFORM set_config('request.jwt.claim.sub', staff::text, true);
  IF public.loyalty_can('LSP20TEST1','read') THEN RAISE EXCEPTION 'Switched-off role still works'; END IF;

  -- An unknown right cannot be put in a role; visitors cannot ask.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  BEGIN INSERT INTO public.business_roles(business_id, name, permissions, scope) VALUES ('LSP20TEST1', 'Bad', ARRAY['loyalty.everything'], 'business'); RAISE EXCEPTION 'Unknown right accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'Unknown permission in role' THEN RAISE; END IF; END;
  IF has_function_privilege('anon', 'public.loyalty_can(text,text)', 'execute') THEN RAISE EXCEPTION 'Signed-out visitors can call loyalty_can'; END IF;

  RAISE EXCEPTION 'LOYALTY_STAFF_RIGHTS_OK';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'LOYALTY_STAFF_RIGHTS_OK' THEN RAISE; END IF;
  RAISE NOTICE 'loyalty staff rights regression passed; fixtures rolled back';
END $$;
SELECT (SELECT count(*) FROM public.businesses WHERE id LIKE 'LSP20TEST%') AS leftover_businesses,
       (SELECT count(*) FROM public.business_roles WHERE permissions::text LIKE '%loyalty%') AS roles_with_loyalty_rights,
       (SELECT count(*) FROM public.loyalty_cards) AS stamp_cards;
