-- Privileged regression check. The deliberate exception rolls back every fixture.
DO $$
DECLARE boss uuid; staff uuid := gen_random_uuid(); roleid uuid; a uuid; b uuid; foreign_branch uuid;
  own_t uuid; other_t uuid; global_t uuid; created_t uuid; original_key text; key_after text;
BEGIN
  SELECT user_id INTO boss FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF boss IS NULL THEN RAISE EXCEPTION 'Needs existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  INSERT INTO public.businesses(id,name,setup_completed,demo_end_date) VALUES
    ('ATB20TEST1','Disposable terminal scope',true,now()+interval '1 day'),
    ('ATB20TEST2','Disposable other business',true,now()+interval '1 day');
  INSERT INTO public.business_overrides(business_id,kind,key,unlimited,reason) VALUES
    ('ATB20TEST1','limit','staff',true,'Disposable test'), ('ATB20TEST1','limit','branches',true,'Disposable test');
  INSERT INTO public.branches(business_id,name) VALUES ('ATB20TEST1','A') RETURNING id INTO a;
  INSERT INTO public.branches(business_id,name) VALUES ('ATB20TEST1','B') RETURNING id INTO b;
  INSERT INTO public.branches(business_id,name) VALUES ('ATB20TEST2','Other') RETURNING id INTO foreign_branch;
  own_t := public.attendance_terminal_save('ATB20TEST1',NULL,'A desk',a,true);
  other_t := public.attendance_terminal_save('ATB20TEST1',NULL,'B desk',b,true);
  global_t := public.attendance_terminal_save('ATB20TEST1',NULL,'Everywhere',NULL,true);
  original_key := public.attendance_terminal_action(own_t,'link');
  INSERT INTO public.business_roles(business_id,name,permissions,scope) VALUES ('ATB20TEST1','Branch terminals',ARRAY['attendance.terminals'],'branch') RETURNING id INTO roleid;
  INSERT INTO public.staff_members(business_id,user_id,full_name,role_id,branch_id,status) VALUES ('ATB20TEST1',staff,'Branch manager',roleid,a,'active');
  PERFORM set_config('request.jwt.claim.sub',staff::text,true);
  created_t := public.attendance_terminal_save('ATB20TEST1',NULL,'New A screen',a,true);
  PERFORM public.attendance_terminal_save('ATB20TEST1',own_t,'Renamed A',a,false);
  IF public.attendance_terminal_action(own_t,'link') <> original_key THEN RAISE EXCEPTION 'Editing changed display credentials'; END IF;
  PERFORM public.attendance_terminal_action(own_t,'archive');
  PERFORM public.attendance_terminal_action(own_t,'restore');
  key_after := public.attendance_terminal_action(own_t,'regenerate');
  IF key_after IS NULL OR key_after = original_key THEN RAISE EXCEPTION 'Renew did not change credentials'; END IF;
  BEGIN PERFORM public.attendance_terminal_action(other_t,'link'); RAISE EXCEPTION 'Other branch allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_action(global_t,'archive'); RAISE EXCEPTION 'Global terminal allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',NULL,'Global',NULL,true); RAISE EXCEPTION 'Global create allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',own_t,'Move out',b,true); RAISE EXCEPTION 'Move out allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',other_t,'Steal into A',a,true); RAISE EXCEPTION 'Move in allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST2',NULL,'Foreign',foreign_branch,true); RAISE EXCEPTION 'Foreign business allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_not_found' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claim.sub',boss::text,true);
  UPDATE public.branches SET archived_at=now() WHERE id=a;
  PERFORM public.attendance_terminal_save('ATB20TEST1',own_t,'Archived location screen',a,false);
  IF (SELECT is_active FROM public.attendance_terminals WHERE id=own_t) THEN RAISE EXCEPTION 'Archived location terminal could not switch off'; END IF;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',other_t,'Move to archived',a,true); RAISE EXCEPTION 'Move to archived allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_location_invalid' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',NULL,'New archived',a,true); RAISE EXCEPTION 'New archived allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_location_invalid' THEN RAISE; END IF; END;
  BEGIN PERFORM public.attendance_terminal_save('ATB20TEST1',other_t,'Foreign location',foreign_branch,true); RAISE EXCEPTION 'Foreign location allowed';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'terminal_location_invalid' THEN RAISE; END IF; END;
  UPDATE public.business_roles SET scope='business' WHERE id=roleid;
  PERFORM set_config('request.jwt.claim.sub',staff::text,true);
  PERFORM public.attendance_terminal_save('ATB20TEST1',global_t,'Business terminal',NULL,false);
  PERFORM public.attendance_terminal_action(other_t,'link');
  RAISE EXCEPTION 'ATTENDANCE_TERMINAL_ACCESS_OK';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'ATTENDANCE_TERMINAL_ACCESS_OK' THEN RAISE; END IF;
  RAISE NOTICE 'ATTENDANCE_TERMINAL_ACCESS_OK: branch controls, isolation, moves, archived locations, business controls; all fixtures rolled back';
END $$;