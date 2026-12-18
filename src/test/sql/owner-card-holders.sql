-- Run through Lovable Cloud's privileged SQL tool. Every fixture rolls back; nothing is kept.
-- Rule: a business runs its own card holders and friend referrals (hold/release, edit, wallet unlink, decline/undo/reverse)
-- with history kept; it can never lift a ReviewGeniePro hold or reach another business.
DO $$
DECLARE
  actor uuid; p uuid; ca text; cb text; a public.loyalty_cards; b public.loyalty_cards; f public.loyalty_referrals; n int; res jsonb; fn text;
BEGIN
  SELECT user_id INTO actor FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'Needs an existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  INSERT INTO public.businesses(id, name, setup_completed, demo_end_date) VALUES ('OCH18TEST1', 'Disposable card holders', true, now() + interval '1 day');
  INSERT INTO public.loyalty_programs(business_id, name, reward, stamps_required, cooldown_minutes, referral_enabled, referrer_bonus_stamps, friend_bonus_stamps, referral_monthly_limit)
    VALUES ('OCH18TEST1', 'Test card', 'Free tea', 8, 0, true, 1, 1, 10) RETURNING id INTO p;
  ca := public.loyalty_enroll_ref(p, 'Asha', '9000000001', NULL);
  SELECT * INTO a FROM public.loyalty_cards WHERE code = ca;
  cb := public.loyalty_enroll_ref(p, 'Bina', '9000000002', a.ref_code);
  SELECT * INTO b FROM public.loyalty_cards WHERE code = cb;
  SELECT * INTO f FROM public.loyalty_referrals WHERE referred_card_id = b.id;
  IF f.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Fixture: referral is % not pending', f.status; END IF;

  -- Own hold: pauses stamping, owner can release it.
  PERFORM public.owner_card_freeze(a.id, true, 'Lost phone');
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id;
  IF a.frozen_at IS NULL OR a.frozen_scope IS DISTINCT FROM 'owner' THEN RAISE EXCEPTION 'Owner hold was not recorded'; END IF;
  BEGIN PERFORM public.loyalty_stamp(ca, 1, ''); RAISE EXCEPTION 'A card on hold was stamped';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_card_frozen' THEN RAISE; END IF; END;
  PERFORM public.owner_card_freeze(a.id, false, 'Phone found');
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id;
  IF a.frozen_at IS NOT NULL OR a.frozen_scope IS NOT NULL THEN RAISE EXCEPTION 'Owner hold was not released'; END IF;
  SELECT count(*) INTO n FROM public.loyalty_card_events WHERE card_id = a.id AND kind IN ('freeze', 'unfreeze');
  IF n <> 2 THEN RAISE EXCEPTION 'Hold history missing (%)', n; END IF;

  -- ReviewGeniePro hold: the business cannot lift it, and the owner marker cannot be faked or left behind.
  PERFORM public.admin_wallet_freeze(a.id, true, 'Platform review');
  UPDATE public.loyalty_cards SET frozen_scope = 'owner' WHERE id = a.id;
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id;
  IF a.frozen_scope IS NOT NULL THEN RAISE EXCEPTION 'Owner marker was faked on a platform hold'; END IF;
  BEGIN PERFORM public.owner_card_freeze(a.id, false, 'Trying to lift'); RAISE EXCEPTION 'Business lifted a platform hold';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_platform_hold' THEN RAISE; END IF; END;
  PERFORM public.admin_wallet_freeze(a.id, false, 'Platform cleared');
  PERFORM public.owner_card_freeze(a.id, true, 'Own hold again');
  PERFORM public.admin_wallet_freeze(a.id, false, 'Platform released it');
  PERFORM public.admin_wallet_freeze(a.id, true, 'Platform hold after');
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id;
  IF a.frozen_scope IS NOT NULL THEN RAISE EXCEPTION 'Stale owner marker survived a platform hold'; END IF;
  PERFORM public.admin_wallet_freeze(a.id, false, 'Platform cleared again');

  -- Edit details: saved with history; another card's number is refused.
  PERFORM public.owner_card_update(b.id, 'Bina K', '9000000003', 'Typed wrong number');
  SELECT * INTO b FROM public.loyalty_cards WHERE id = b.id;
  IF b.name <> 'Bina K' OR b.phone_key <> '9000000003' THEN RAISE EXCEPTION 'Edit was not saved'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.loyalty_card_events WHERE card_id = b.id AND kind = 'owner_edit') THEN RAISE EXCEPTION 'Edit history missing'; END IF;
  BEGIN PERFORM public.owner_card_update(b.id, 'Bina K', '+91 9000000001', 'Clash'); RAISE EXCEPTION 'Duplicate number accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_phone_in_use' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_update(b.id, 'Bina K', '9000000003', 'Same'); RAISE EXCEPTION 'No-change edit accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_nothing_changed' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_update(b.id, 'Bina K', '9000000004', 'x'); RAISE EXCEPTION 'Edit without a reason accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'invalid_reason' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_unlink(b.id, 'Not linked'); RAISE EXCEPTION 'Unlinked a card that is not linked';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'wallet_not_linked' THEN RAISE; END IF; END;

  -- Referral: decline, undo, reward on first stamp, reverse once.
  PERFORM public.owner_referral_decide(f.id, 'reject', 'Staff member invite');
  SELECT * INTO f FROM public.loyalty_referrals WHERE id = f.id;
  IF f.status <> 'rejected' OR f.reject_reason <> 'owner_declined' THEN RAISE EXCEPTION 'Decline not saved'; END IF;
  PERFORM public.owner_referral_decide(f.id, 'reopen', 'Declined by mistake');
  PERFORM public.loyalty_stamp(cb, 1, '');
  SELECT * INTO f FROM public.loyalty_referrals WHERE id = f.id;
  IF f.status <> 'rewarded' OR f.referrer_bonus <> 1 OR f.friend_bonus <> 1 THEN RAISE EXCEPTION 'Referral was not rewarded after undo (% % %)', f.status, f.referrer_bonus, f.friend_bonus; END IF;
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id; SELECT * INTO b FROM public.loyalty_cards WHERE id = b.id;
  IF a.stamps <> 1 OR b.stamps <> 2 THEN RAISE EXCEPTION 'Fixture: bonus stamps % %', a.stamps, b.stamps; END IF;
  res := public.owner_referral_decide(f.id, 'reverse', 'Fake invite');
  SELECT * INTO a FROM public.loyalty_cards WHERE id = a.id; SELECT * INTO b FROM public.loyalty_cards WHERE id = b.id;
  SELECT * INTO f FROM public.loyalty_referrals WHERE id = f.id;
  IF a.stamps <> 0 OR b.stamps <> 1 OR f.status <> 'rejected' OR f.reject_reason <> 'owner_reversed' THEN RAISE EXCEPTION 'Reverse wrong: % % % %', a.stamps, b.stamps, f.status, f.reject_reason; END IF;
  SELECT count(*) INTO n FROM public.loyalty_card_events WHERE card_id IN (a.id, b.id) AND kind = 'owner_adjust' AND amount = -1;
  IF n <> 2 THEN RAISE EXCEPTION 'Reverse history missing (%)', n; END IF;
  BEGIN PERFORM public.owner_referral_decide(f.id, 'reverse', 'Again'); RAISE EXCEPTION 'Reward reversed twice';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_referral_state' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_referral_decide(f.id, 'reopen', 'After reverse'); RAISE EXCEPTION 'Reversed referral reopened';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_referral_state' THEN RAISE; END IF; END;

  -- Adding a card holder at the counter: same rules as the join page, one card per number.
  ca := public.owner_card_add(p, 'Chitra', '9000000005');
  IF NOT EXISTS (SELECT 1 FROM public.loyalty_cards WHERE code = ca AND program_id = p AND phone_key = '9000000005') THEN RAISE EXCEPTION 'Card holder was not added'; END IF;
  BEGIN PERFORM public.owner_card_add(p, 'Chitra again', '+91 90000 00005'); RAISE EXCEPTION 'Second card for the same number';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'already_joined' THEN RAISE; END IF; END;

  -- Someone with no link to this business reaches nothing.
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  BEGIN PERFORM public.owner_card_freeze(a.id, true, 'Outsider'); RAISE EXCEPTION 'Outsider froze a card';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_update(a.id, 'Hacked', '9000000009', 'Outsider'); RAISE EXCEPTION 'Outsider edited a card';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_unlink(a.id, 'Outsider'); RAISE EXCEPTION 'Outsider unlinked a card';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'card_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_referral_decide(f.id, 'reject', 'Outsider'); RAISE EXCEPTION 'Outsider decided a referral';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'loyalty_referral_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.owner_card_add(p, 'Outsider', '9000000007'); RAISE EXCEPTION 'Outsider added a card holder';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'program_unavailable' THEN RAISE; END IF; END;

  -- Signed-out visitors cannot call any of it; the helper is not callable from the app at all, and the
  -- customer join stays behind its rate-limited page.
  FOREACH fn IN ARRAY ARRAY['owner_card_freeze(uuid,boolean,text)', 'owner_card_update(uuid,text,text,text)', 'owner_card_unlink(uuid,text)', 'owner_referral_decide(uuid,text,text)', 'owner_card_add(uuid,text,text)', 'loyalty_take_back_stamps(uuid,integer,text)', 'loyalty_enroll_ref(uuid,text,text,text)'] LOOP
    IF has_function_privilege('anon', 'public.' || fn, 'execute') THEN RAISE EXCEPTION 'Signed-out visitors can call %', fn; END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.loyalty_take_back_stamps(uuid,integer,text)', 'execute') THEN RAISE EXCEPTION 'Take-back helper is callable from the app'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.owner_card_freeze(uuid,boolean,text)', 'execute') OR NOT has_function_privilege('authenticated', 'public.owner_card_add(uuid,text,text)', 'execute') THEN RAISE EXCEPTION 'Signed-in staff cannot call the owner actions'; END IF;

  RAISE EXCEPTION 'OWNER_CARD_HOLDERS_OK'; -- reaching this line means every check passed; the error undoes the fixtures
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'OWNER_CARD_HOLDERS_OK' THEN RAISE; END IF;
  RAISE NOTICE 'owner card holder regression passed; fixtures rolled back';
END $$;
SELECT (SELECT count(*) FROM public.businesses WHERE id LIKE 'OCH18TEST%') AS leftover_businesses,
       (SELECT count(*) FROM public.loyalty_cards WHERE frozen_scope = 'owner' AND frozen_at IS NULL) AS stale_owner_markers;
