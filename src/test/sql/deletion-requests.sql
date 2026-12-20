-- Privileged regression check for deletion requests. The deliberate exception at the end rolls back every fixture.
DO $$
DECLARE boss uuid; owner uuid := gen_random_uuid(); clerk uuid := gen_random_uuid(); stranger uuid := gen_random_uuid();
  roleid uuid; cust uuid; cust_code text; staffrow uuid; r jsonb; req uuid; closure uuid; n int; biz_bid text; failed boolean; own_member uuid; co_member uuid; main_member uuid;
BEGIN
  SELECT user_id INTO boss FROM public.user_roles WHERE role='admin' LIMIT 1;
  IF boss IS NULL THEN RAISE EXCEPTION 'Needs existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  INSERT INTO public.businesses(id,name,setup_completed,demo_end_date) VALUES
    ('DRQ20TEST1','Disposable deletion requests',true,now()+interval '1 day'),
    ('DRQ20TEST2','Disposable held business',true,now()+interval '1 day');
  INSERT INTO public.business_overrides(business_id,kind,key,unlimited,reason) VALUES ('DRQ20TEST1','limit','staff',true,'Disposable test');
  INSERT INTO public.business_members(business_id,user_id,role,status) VALUES ('DRQ20TEST1',owner,'owner','active'), ('DRQ20TEST2',owner,'owner','active');
  INSERT INTO public.business_roles(business_id,name,permissions,scope) VALUES ('DRQ20TEST1','CRM clerk',ARRAY['crm.manage'],'business') RETURNING id INTO roleid;
  INSERT INTO public.staff_members(business_id,user_id,full_name,role_id,status) VALUES ('DRQ20TEST1',clerk,'Clerk Person',roleid,'active') RETURNING id INTO staffrow;
  INSERT INTO public.customers(business_id,name,phone) VALUES ('DRQ20TEST1','Disposable Customer','9000000001') RETURNING id, code INTO cust, cust_code;
  INSERT INTO public.legal_holds(entity_type,entity_id,reason,active,created_by) VALUES ('business','DRQ20TEST2','Disposable hold',true,boss);
  SELECT coalesce(nullif(bid,''),id) INTO biz_bid FROM public.businesses WHERE id='DRQ20TEST1';

  -- Stranger: nothing allowed. Calls run as an ordinary signed-in person; fixtures are changed with the role reset.
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claim.sub', stranger::text, true);
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','customer',cust::text,'Customer asked for removal',cust_code); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Stranger created a request'; END IF;

  -- Staff with customer rights: wrong confirmation refused, right one accepted, duplicate refused.
  PERFORM set_config('request.jwt.claim.sub', clerk::text, true);
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','customer',cust::text,'Customer asked for removal','WRONG'); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Wrong confirmation accepted'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','customer',cust::text,'short',cust_code); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Short reason accepted'; END IF;
  r := public.deletion_request_create('DRQ20TEST1','customer',cust::text,'Customer asked for removal',lower(cust_code));
  req := (r->>'id')::uuid;
  IF r->>'reviewer' <> 'business' THEN RAISE EXCEPTION 'Customer request not business-reviewed'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','customer',cust::text,'Customer asked for removal',cust_code); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Duplicate open request accepted'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_decide(req,'approve',''); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Staff approved their own request'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','business','DRQ20TEST1','We are closing the shop',biz_bid); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Staff requested business closure'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','staff',staffrow::text,'Left the company last month','Clerk Person'); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Staff without staff rights requested staff removal'; END IF;

  -- Row visibility as a signed-in person.
  SELECT count(*) INTO n FROM public.data_deletion_requests WHERE business_id='DRQ20TEST1';
  IF n <> 1 THEN RAISE EXCEPTION 'Requester cannot see own request (%)', n; END IF;
  PERFORM set_config('request.jwt.claim.sub', stranger::text, true);
  SELECT count(*) INTO n FROM public.data_deletion_requests WHERE business_id='DRQ20TEST1';
  IF n <> 0 THEN RAISE EXCEPTION 'Stranger sees requests (%)', n; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_verify(req); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Stranger checked a request'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_cancel(req,''); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Stranger cancelled a request'; END IF;

  -- Owner approves; approval deletes nothing; completion only after the record is really gone.
  PERFORM set_config('request.jwt.claim.sub', owner::text, true);
  PERFORM public.deletion_request_decide(req,'approve','Confirmed with the customer');
  EXECUTE 'reset role';
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id=cust) THEN RAISE EXCEPTION 'Approval deleted the customer'; END IF;
  EXECUTE 'set local role authenticated';
  r := public.deletion_request_verify(req);
  IF (r->>'completed')::boolean THEN RAISE EXCEPTION 'Completed while the customer still exists'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_decide(req,'reject','changed my mind'); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Decided twice'; END IF;
  EXECUTE 'reset role'; DELETE FROM public.customers WHERE id=cust; EXECUTE 'set local role authenticated';
  r := public.deletion_request_verify(req);
  IF NOT (r->>'completed')::boolean OR (SELECT status FROM public.data_deletion_requests WHERE id=req) <> 'completed' THEN RAISE EXCEPTION 'Not completed after real removal'; END IF;
  IF (SELECT jsonb_array_length(history) FROM public.data_deletion_requests WHERE id=req) <> 3 THEN RAISE EXCEPTION 'History incomplete'; END IF;

  -- Staff removal: owner asks and approves; completes once the staff member is in the recovery period.
  r := public.deletion_request_create('DRQ20TEST1','staff',staffrow::text,'Left the company last month','clerk person');
  PERFORM public.deletion_request_decide((r->>'id')::uuid,'approve','');
  IF (public.deletion_request_verify((r->>'id')::uuid)->>'completed')::boolean THEN RAISE EXCEPTION 'Staff request completed too early'; END IF;
  EXECUTE 'reset role'; UPDATE public.staff_members SET deleted_at=now(), recovery_until=now()+interval '30 days' WHERE id=staffrow; EXECUTE 'set local role authenticated';
  IF public.deletion_request_verify((r->>'id')::uuid)->>'state' <> 'staff_in_recovery_period' THEN RAISE EXCEPTION 'Staff removal not confirmed'; END IF;

  -- Co-owner access: the only owner can never be put forward; with two owners it needs the admin, and rejection needs a reason.
  EXECUTE 'reset role'; SELECT id INTO own_member FROM public.business_members WHERE business_id='DRQ20TEST1' AND user_id=owner; EXECUTE 'set local role authenticated';
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','owner',own_member::text,'No longer a partner here',own_member::text); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Only owner put forward for removal'; END IF;
  EXECUTE 'reset role'; INSERT INTO public.business_members(business_id,user_id,role,status) VALUES ('DRQ20TEST1',gen_random_uuid(),'owner','active') RETURNING id INTO co_member; EXECUTE 'set local role authenticated';
  IF (SELECT count(*) FROM public.deletion_request_owner_options('DRQ20TEST1')) <> 2 THEN RAISE EXCEPTION 'Owner cannot list co-owners'; END IF;
  r := public.deletion_request_create('DRQ20TEST1','owner',co_member::text,'No longer a partner here',co_member::text);
  IF r->>'reviewer' <> 'platform' THEN RAISE EXCEPTION 'Co-owner removal not admin-reviewed'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_decide((r->>'id')::uuid,'approve',''); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Owner approved an admin-only request'; END IF;
  PERFORM set_config('request.jwt.claim.sub', stranger::text, true);
  IF (SELECT count(*) FROM public.deletion_request_owner_options('DRQ20TEST1')) <> 0 THEN RAISE EXCEPTION 'Stranger listed co-owners'; END IF;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  failed := false; BEGIN PERFORM public.deletion_request_decide((r->>'id')::uuid,'reject',''); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Rejected without a reason'; END IF;
  PERFORM public.deletion_request_decide((r->>'id')::uuid,'reject','Ownership dispute is open');
  IF (public.deletion_request_verify((r->>'id')::uuid)->>'status') <> 'rejected' THEN RAISE EXCEPTION 'Rejected request changed state'; END IF;
  r := public.deletion_request_create('DRQ20TEST1','owner',co_member::text,'Partner left, confirmed in writing',co_member::text);
  PERFORM public.deletion_request_decide((r->>'id')::uuid,'approve','Checked with the main owner');
  IF (public.deletion_request_verify((r->>'id')::uuid)->>'completed')::boolean THEN RAISE EXCEPTION 'Approval removed the co-owner'; END IF;
  EXECUTE 'reset role'; DELETE FROM public.business_members WHERE id=co_member; EXECUTE 'set local role authenticated';
  IF public.deletion_request_verify((r->>'id')::uuid)->>'state' <> 'owner_access_removed' THEN RAISE EXCEPTION 'Co-owner removal not confirmed'; END IF;

  -- Business closure: owner asks with the Business ID, admin approves, nothing moves until the existing delete step runs.
  -- Main owner: never listed or accepted as a co-owner, and counted once. Demotion to manager is not removal.
  EXECUTE 'reset role';
  INSERT INTO public.business_owners(business_id,email) SELECT 'DRQ20TEST1', email FROM auth.users WHERE id=boss;
  INSERT INTO public.business_members(business_id,user_id,role,status) VALUES ('DRQ20TEST1',boss,'owner','active') ON CONFLICT DO NOTHING;
  SELECT id INTO main_member FROM public.business_members WHERE business_id='DRQ20TEST1' AND user_id=boss;
  INSERT INTO public.business_members(business_id,user_id,role,status) VALUES ('DRQ20TEST1',gen_random_uuid(),'owner','active') RETURNING id INTO co_member;
  IF public.deletion_request_owner_count('DRQ20TEST1') <> 3 THEN RAISE EXCEPTION 'Owners not counted as distinct people'; END IF;
  EXECUTE 'set local role authenticated';
  PERFORM set_config('request.jwt.claim.sub', owner::text, true);
  IF EXISTS (SELECT 1 FROM public.deletion_request_owner_options('DRQ20TEST1') WHERE id=main_member) THEN RAISE EXCEPTION 'Main owner listed as co-owner'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST1','owner',main_member::text,'No longer a partner here',(SELECT email FROM public.deletion_request_owner_options('DRQ20TEST1') LIMIT 1)); EXCEPTION WHEN OTHERS THEN failed := SQLERRM LIKE 'The main owner%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Main owner put forward for removal'; END IF;
  r := public.deletion_request_create('DRQ20TEST1','owner',co_member::text,'Partner left, confirmed in writing',co_member::text);
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.deletion_request_decide((r->>'id')::uuid,'approve','');
  EXECUTE 'reset role'; UPDATE public.business_members SET role='manager' WHERE id=co_member; EXECUTE 'set local role authenticated';
  IF (public.deletion_request_verify((r->>'id')::uuid)->>'completed')::boolean THEN RAISE EXCEPTION 'Demotion counted as removal'; END IF;
  EXECUTE 'reset role'; DELETE FROM public.business_members WHERE id=co_member; EXECUTE 'set local role authenticated';
  IF public.deletion_request_verify((r->>'id')::uuid)->>'state' <> 'owner_access_removed' THEN RAISE EXCEPTION 'Co-owner removal not confirmed after demotion'; END IF;

  PERFORM set_config('request.jwt.claim.sub', owner::text, true);
  r := public.deletion_request_create('DRQ20TEST1','business','DRQ20TEST1','We are closing the shop for good',biz_bid);
  closure := (r->>'id')::uuid;
  IF r->>'reviewer' <> 'platform' THEN RAISE EXCEPTION 'Closure not admin-reviewed'; END IF;
  failed := false; BEGIN PERFORM public.deletion_request_decide(closure,'approve',''); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Owner approved own closure'; END IF;
  PERFORM public.deletion_request_cancel(closure,'Wrong request');
  r := public.deletion_request_create('DRQ20TEST1','business','DRQ20TEST1','We are closing the shop for good','DRQ20TEST1');
  closure := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM public.deletion_request_decide(closure,'approve','Identity confirmed by phone');
  EXECUTE 'reset role';
  IF (SELECT deleted_at FROM public.businesses WHERE id='DRQ20TEST1') IS NOT NULL THEN RAISE EXCEPTION 'Approval closed the business'; END IF;
  EXECUTE 'set local role authenticated';
  IF NOT ((SELECT dependencies FROM public.data_deletion_requests WHERE id=closure) ? 'staff') THEN RAISE EXCEPTION 'Dependency report not stored at approval'; END IF;
  IF (public.deletion_request_verify(closure)->>'completed')::boolean THEN RAISE EXCEPTION 'Closure completed too early'; END IF;
  PERFORM public.soft_delete_business('DRQ20TEST1','Closure request approved');
  IF public.deletion_request_verify(closure)->>'state' <> 'business_in_deleted_items' THEN RAISE EXCEPTION 'Closure not confirmed'; END IF;

  -- Legal hold blocks new requests.
  PERFORM set_config('request.jwt.claim.sub', owner::text, true);
  failed := false; BEGIN PERFORM public.deletion_request_create('DRQ20TEST2','business','DRQ20TEST2','We are closing the shop for good','DRQ20TEST2'); EXCEPTION WHEN OTHERS THEN failed := SQLERRM NOT LIKE 'permission denied%'; END;
  IF NOT failed THEN RAISE EXCEPTION 'Request raised under a legal hold'; END IF;

  EXECUTE 'reset role';
  RAISE EXCEPTION 'ROLLBACK_OK all deletion-request checks passed';
END $$;
