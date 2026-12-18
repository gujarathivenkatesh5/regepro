-- Run through Lovable Cloud's privileged SQL test tool. All fixtures roll back.
-- Requires an existing platform administrator; no accounts or roles are created.
DO $$
DECLARE
  actor uuid; team uuid; q public.review_qr_codes; next_q public.review_qr_codes;
  fresh jsonb; sid uuid := gen_random_uuid(); event_id bigint; answer jsonb;
  plan_id text := 'qr-regression-' || gen_random_uuid()::text;
BEGIN
  SELECT user_id INTO actor FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'QR regression requires an existing administrator'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', actor::text, true);
    INSERT INTO public.businesses(id, name, setup_completed, demo_end_date)
      VALUES ('QR18CHECK1', 'Disposable QR regression', true, now() + interval '1 day');
    INSERT INTO public.marketing_plans(id, name, tier, qr_limit)
      VALUES (plan_id, 'Disposable QR regression', 'custom', 1);
    INSERT INTO public.business_marketing_plans(business_id, marketing_plan_id)
      VALUES ('QR18CHECK1', plan_id);
    INSERT INTO public.business_team(business_id, name) VALUES ('QR18CHECK1', 'Test review team') RETURNING id INTO team;
    INSERT INTO public.review_qr_codes(business_id, kind, label, code, team_member_id)
      VALUES ('QR18CHECK1', 'staff', 'Team QR', '', team) RETURNING * INTO q;

    -- Rule: replacing the only allowed QR succeeds at the allowance boundary.
    fresh := public.replace_review_qr(q.id, 'Replace lost print');
    SELECT * INTO next_q FROM public.review_qr_codes WHERE id = (fresh->>'id')::uuid;
    IF next_q.id IS NULL OR next_q.id = q.id OR next_q.public_id = q.public_id THEN
      RAISE EXCEPTION 'Replacement did not create a fresh QR identity';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.review_qr_codes WHERE id = q.id AND replaced_at IS NOT NULL AND NOT active AND replaced_by = next_q.id) THEN
      RAISE EXCEPTION 'Replacement did not preserve the old off QR';
    END IF;
    fresh := public.replace_review_qr(next_q.id, 'Replace second print');
    SELECT * INTO next_q FROM public.review_qr_codes WHERE id = (fresh->>'id')::uuid;
    IF (SELECT count(*) FROM public.review_qr_codes WHERE business_id = 'QR18CHECK1' AND replaced_at IS NULL) <> 1 THEN
      RAISE EXCEPTION 'Repeated replacements changed the live allowance count';
    END IF;

    -- Rule: active AND switched-off, unreplaced QR codes still count.
    BEGIN
      INSERT INTO public.review_qr_codes(business_id, kind, label, code) VALUES ('QR18CHECK1', 'custom', 'Over allowance', 'test-extra');
      RAISE EXCEPTION 'Active QR did not count toward allowance';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'Marketing plan issuance limit reached' THEN RAISE; END IF;
    END;
    UPDATE public.review_qr_codes SET active = false WHERE id = next_q.id;
    BEGIN
      INSERT INTO public.review_qr_codes(business_id, kind, label, code) VALUES ('QR18CHECK1', 'custom', 'Over allowance', 'test-extra');
      RAISE EXCEPTION 'Switched-off QR did not count toward allowance';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'Marketing plan issuance limit reached' THEN RAISE; END IF;
    END;
    UPDATE public.review_qr_codes SET active = true WHERE id = next_q.id;

    -- Rule: Setup-team staff identity survives both direct requests and review steps.
    PERFORM set_config('request.jwt.claim.sub', '', true);
    answer := public.resolve_review_qr(next_q.public_id);
    IF answer->>'state' <> 'ok' THEN RAISE EXCEPTION 'Public staff QR did not resolve: %', answer; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.growth_events WHERE qr_id = next_q.id AND event = 'qr_requested' AND staff_id = team) THEN
      RAISE EXCEPTION 'Direct QR request lost Setup-team staff identity';
    END IF;
    INSERT INTO public.growth_events(business_id, event, session_id) VALUES ('QR18CHECK1', 'review_started', sid) RETURNING id INTO event_id;
    INSERT INTO public.growth_events(business_id, event, source, session_id) VALUES ('QR18CHECK1', 'qr_scan', next_q.code, sid);
    IF (SELECT count(*) FROM public.growth_events WHERE session_id = sid AND qr_id = next_q.id AND staff_id = team) <> 2 THEN
      RAISE EXCEPTION 'Review steps or earlier session event lost staff identity';
    END IF;
    PERFORM set_config('request.jwt.claim.sub', actor::text, true);
    answer := public.review_qr_report('QR18CHECK1', NULL, NULL);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(answer->'codes') c WHERE c->>'id' = next_q.id::text AND c->>'staff' = 'Test review team') THEN
      RAISE EXCEPTION 'Owner report lost the Setup-team staff label';
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'rollback successful QR regression fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    RAISE NOTICE 'QR regression passed; all disposable fixture changes rolled back';
  END;
END $$;
