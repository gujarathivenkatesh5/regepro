-- Run through Lovable Cloud's privileged SQL tool. Every fixture rolls back; nothing is kept.
-- Rule: a live attendance code is made and checked only by the server, works for 15 seconds, for any number of
-- staff of that business, and each person can check in once and check out once — never both with one code.
DO $$
DECLARE
  boss uuid; s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); m1 uuid; m2 uuid; me text := current_user;
  t uuid; t2 uuid; sec text; sec2 text; k text; k2 text; cur bigint; tok text; r jsonb; rec public.attendance_records; n int; i int;
BEGIN
  SELECT user_id INTO boss FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  IF boss IS NULL THEN RAISE EXCEPTION 'Needs an existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  INSERT INTO public.businesses(id, name, setup_completed, demo_end_date) VALUES
    ('AQR20TEST1', 'Disposable attendance', true, now() + interval '1 day'), ('AQR20TEST2', 'Disposable other shop', true, now() + interval '1 day');
  INSERT INTO public.business_overrides(business_id, kind, key, unlimited, reason) VALUES ('AQR20TEST1', 'limit', 'staff', true, 'Disposable test fixture');
  INSERT INTO public.staff_members(business_id, user_id, full_name, status) VALUES ('AQR20TEST1', s1, 'Asha', 'active') RETURNING id INTO m1;
  INSERT INTO public.staff_members(business_id, user_id, full_name, status) VALUES ('AQR20TEST1', s2, 'Bina', 'active') RETURNING id INTO m2;
  t := public.attendance_terminal_save('AQR20TEST1', NULL, 'Front desk', NULL, true);
  t2 := public.attendance_terminal_save('AQR20TEST2', NULL, 'Other desk', NULL, true);
  SELECT secret, display_key INTO sec, k FROM public.attendance_terminal_secrets WHERE terminal_id = t;
  SELECT secret INTO sec2 FROM public.attendance_terminal_secrets WHERE terminal_id = t2;
  IF sec IS NULL OR char_length(k) < 30 THEN RAISE EXCEPTION 'Terminal credentials were not created'; END IF;
  BEGIN PERFORM public.attendance_terminal_save('AQR20TEST1', NULL, '  ', NULL, true); RAISE EXCEPTION 'Blank terminal name accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_name_invalid' THEN RAISE; END IF; END;

  -- The display gets the current code and the next four, nothing private.
  r := public.attendance_display(k);
  IF (r->>'active')::boolean IS NOT TRUE OR jsonb_array_length(r->'codes') <> 5 OR r ? 'secret' OR r->>'business' <> 'Disposable attendance' THEN RAISE EXCEPTION 'Display answer is wrong: %', r; END IF;
  IF public.attendance_display(repeat('x', 40)) IS NOT NULL THEN RAISE EXCEPTION 'An unknown display key was answered'; END IF;

  IF extract(epoch FROM clock_timestamp())::numeric % 15 > 12 THEN PERFORM pg_sleep(3.5); END IF;
  cur := floor(extract(epoch FROM clock_timestamp()) / 15);
  tok := public.attendance_token(t, sec, cur);
  IF tok <> (SELECT c->>'code' FROM jsonb_array_elements(public.attendance_display(k)->'codes') c WHERE (c->>'slot')::bigint = cur) THEN RAISE EXCEPTION 'Display code differs from the checked code'; END IF;

  -- Two people scan the same code: both are checked in, neither is flagged for missing location.
  PERFORM set_config('request.jwt.claim.sub', s1::text, true);
  r := public.attendance_qr_scan(m1, tok, 'in');
  IF (r->>'ok')::boolean IS NOT TRUE OR r ? 'duplicate' THEN RAISE EXCEPTION 'First scan failed: %', r; END IF;
  SELECT * INTO rec FROM public.attendance_records WHERE staff_id = m1;
  IF rec.in_terminal_id <> t OR rec.in_qr_slot <> cur OR 'no_location' = ANY(rec.flags) OR rec.review_status <> 'ok' THEN RAISE EXCEPTION 'Check-in record is wrong'; END IF;
  r := public.attendance_qr_scan(m1, tok, 'in');
  IF (r->>'duplicate')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Repeat scan was not treated as the same check-in: %', r; END IF;
  r := public.attendance_qr_scan(m1, tok, 'out');
  IF r->>'reason' <> 'same_code' THEN RAISE EXCEPTION 'One code did check-in and check-out: %', r; END IF;
  BEGIN PERFORM public.attendance_qr_scan(m2, tok, 'in'); RAISE EXCEPTION 'Scanned as another staff member';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'You are not an active staff member%' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claim.sub', s2::text, true);
  r := public.attendance_qr_scan(m2, tok, 'in');
  IF (r->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Second person could not use the same code: %', r; END IF;
  SELECT count(*) INTO n FROM public.attendance_records WHERE business_id = 'AQR20TEST1';
  IF n <> 2 THEN RAISE EXCEPTION 'Expected 2 attendance records, found %', n; END IF;

  -- Refusals: not checked in / expired / future / altered / another business's terminal. Each is logged.
  r := public.attendance_qr_scan(m2, public.attendance_token(t, sec, cur - 4), 'in');
  IF r->>'reason' <> 'expired' THEN RAISE EXCEPTION 'Old code not refused as expired: %', r; END IF;
  r := public.attendance_qr_scan(m2, public.attendance_token(t, sec, cur + 2), 'in');
  IF r->>'reason' <> 'invalid' THEN RAISE EXCEPTION 'Future code accepted: %', r; END IF;
  r := public.attendance_qr_scan(m2, left(tok, char_length(tok) - 1) || CASE WHEN right(tok, 1) = 'A' THEN 'B' ELSE 'A' END, 'in');
  IF r->>'reason' <> 'invalid' THEN RAISE EXCEPTION 'Altered code accepted: %', r; END IF;
  r := public.attendance_qr_scan(m2, public.attendance_token(t2, sec2, cur), 'in');
  IF r->>'reason' <> 'invalid' THEN RAISE EXCEPTION 'Another business''s code accepted: %', r; END IF;
  r := public.attendance_qr_scan(m2, 'https://example.com/x', 'in');
  IF r->>'reason' <> 'invalid' THEN RAISE EXCEPTION 'A non-attendance QR was accepted: %', r; END IF;
  SELECT count(*) INTO n FROM public.attendance_qr_events WHERE business_id = 'AQR20TEST1' AND user_id = s2;
  IF n <> 5 THEN RAISE EXCEPTION 'Expected 5 logged refusals, found %', n; END IF;
  IF EXISTS (SELECT 1 FROM public.attendance_qr_events WHERE business_id = 'AQR20TEST2') THEN RAISE EXCEPTION 'A refusal was logged against the other business'; END IF;

  -- Check-out with a later code (the check-in is moved back an hour to stand for a working day).
  UPDATE public.attendance_records SET check_in_at = now() - interval '1 hour', in_qr_slot = cur - 240 WHERE staff_id = m1;
  PERFORM set_config('request.jwt.claim.sub', s1::text, true);
  cur := floor(extract(epoch FROM clock_timestamp()) / 15); tok := public.attendance_token(t, sec, cur);
  r := public.attendance_qr_scan(m1, tok, 'out');
  IF (r->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Check-out failed: %', r; END IF;
  SELECT * INTO rec FROM public.attendance_records WHERE staff_id = m1;
  IF rec.check_out_at IS NULL OR rec.out_terminal_id <> t OR 'no_location_out' = ANY(rec.flags) THEN RAISE EXCEPTION 'Check-out record is wrong'; END IF;
  r := public.attendance_qr_scan(m1, tok, 'out');
  IF (r->>'duplicate')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'Repeat check-out scan not treated as the same one: %', r; END IF;
  r := public.attendance_qr_scan(m1, tok, 'in');
  IF r->>'reason' <> 'already_in' THEN RAISE EXCEPTION 'Second check-in in a day accepted: %', r; END IF;
  SELECT count(*) INTO n FROM public.attendance_records WHERE staff_id = m1;
  IF n <> 1 THEN RAISE EXCEPTION 'Duplicate attendance record created'; END IF;

  -- Switched off, then renewed: old codes and the old display link stop working.
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.attendance_terminal_save('AQR20TEST1', t, 'Front desk', NULL, false);
  IF (public.attendance_display(k)->>'active')::boolean IS NOT FALSE OR public.attendance_display(k) ? 'codes' THEN RAISE EXCEPTION 'A switched-off terminal still gives codes'; END IF;
  PERFORM set_config('request.jwt.claim.sub', s2::text, true);
  r := public.attendance_qr_scan(m2, tok, 'out');
  IF r->>'reason' <> 'terminal_off' THEN RAISE EXCEPTION 'Switched-off terminal accepted a scan: %', r; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.attendance_terminal_save('AQR20TEST1', t, 'Front desk', NULL, true);
  k2 := public.attendance_terminal_action(t, 'regenerate');
  IF k2 = k OR public.attendance_display(k) IS NOT NULL OR public.attendance_display(k2) IS NULL OR public.attendance_terminal_action(t, 'link') <> k2 THEN RAISE EXCEPTION 'Renewing the link did not replace the old one'; END IF;
  PERFORM set_config('request.jwt.claim.sub', s2::text, true);
  r := public.attendance_qr_scan(m2, tok, 'out');
  IF r->>'reason' <> 'invalid' THEN RAISE EXCEPTION 'A code from before the renewal still works: %', r; END IF;

  -- Too many refusals pause scanning for that person.
  FOR i IN 1..4 LOOP r := public.attendance_qr_scan(m2, 'nonsense', 'in'); END LOOP;
  IF r->>'reason' <> 'too_many' THEN RAISE EXCEPTION 'Scanning was not paused after repeated refusals: %', r; END IF;

  -- Staff without the terminal right, another business and visitors cannot manage terminals or read credentials.
  BEGIN PERFORM public.attendance_terminal_save('AQR20TEST1', NULL, 'Mine', NULL, true); RAISE EXCEPTION 'Staff created a terminal';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_action(t, 'link'); RAISE EXCEPTION 'Staff read the display link';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO n FROM public.attendance_terminals WHERE business_id = 'AQR20TEST1';
  PERFORM set_config('role', me, true);
  IF n <> 0 THEN RAISE EXCEPTION 'Staff without the right can list terminals'; END IF;
  IF has_table_privilege('authenticated', 'public.attendance_terminal_secrets', 'select') OR has_table_privilege('anon', 'public.attendance_terminals', 'select')
     OR has_function_privilege('authenticated', 'public.attendance_token(uuid,text,bigint)', 'execute') OR has_function_privilege('authenticated', 'public.attendance_display(text)', 'execute')
     OR has_function_privilege('anon', 'public.attendance_qr_scan(uuid,text,text,double precision,double precision,double precision)', 'execute')
     OR has_function_privilege('anon', 'public.attendance_terminal_action(uuid,text)', 'execute') THEN RAISE EXCEPTION 'Terminal credentials or functions are exposed'; END IF;

  RAISE EXCEPTION 'ATTENDANCE_LIVE_QR_OK';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'ATTENDANCE_LIVE_QR_OK' THEN RAISE; END IF;
  RAISE NOTICE 'attendance live QR regression passed; fixtures rolled back';
END $$;
SELECT (SELECT count(*) FROM public.businesses WHERE id LIKE 'AQR20TEST%') AS leftover_businesses,
       (SELECT count(*) FROM public.attendance_terminals) AS terminals,
       (SELECT count(*) FROM public.attendance_qr_events) AS logged_refusals,
       (SELECT count(*) FROM public.attendance_records) AS attendance_records;
