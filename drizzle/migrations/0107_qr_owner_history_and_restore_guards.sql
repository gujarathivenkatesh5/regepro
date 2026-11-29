CREATE FUNCTION public.review_qr_history(_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ DECLARE v_business text; BEGIN SELECT business_id INTO v_business FROM public.review_qr_codes WHERE id=_id; IF auth.uid() IS NULL OR v_business IS NULL OR NOT public.can_manage_business(v_business) THEN RAISE EXCEPTION 'QR history permission required'; END IF; RETURN coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT created_at,action,actor_id,details FROM public.audit_logs WHERE business_id=v_business AND action LIKE 'review_qr.%' AND details->>'id'=_id::text ORDER BY created_at DESC LIMIT 100) x),'[]'::jsonb); END $$;
REVOKE ALL ON FUNCTION public.review_qr_history(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.review_qr_history(uuid) TO authenticated;
CREATE FUNCTION public.smart_qr_restore_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF OLD.removed_at IS NOT NULL AND NEW.removed_at IS NULL THEN
 IF OLD.retired_at IS NOT NULL THEN RAISE EXCEPTION 'Retired QR codes cannot be restored'; END IF;
 IF NEW.business_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=NEW.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
 IF NEW.branch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=NEW.branch_id AND b.business_id=NEW.business_id AND b.is_active AND b.deleted_at IS NULL AND b.archived_at IS NULL) THEN RAISE EXCEPTION 'Previous branch assignment is unavailable'; END IF;
 IF NEW.staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members s WHERE s.id=NEW.staff_id AND s.business_id=NEW.business_id AND s.status='active' AND s.deleted_at IS NULL AND s.archived_at IS NULL) THEN RAISE EXCEPTION 'Previous staff assignment is unavailable'; END IF;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER smart_qr_restore_guard BEFORE UPDATE ON public.smart_codes FOR EACH ROW EXECUTE FUNCTION public.smart_qr_restore_guard();
GRANT SELECT,UPDATE ON public.smart_codes TO authenticated;
CREATE POLICY "Owners read assigned Smart QR" ON public.smart_codes FOR SELECT TO authenticated USING(business_id IS NOT NULL AND public.can_manage_business(business_id));
CREATE POLICY "Owners update assigned Smart QR" ON public.smart_codes FOR UPDATE TO authenticated USING(business_id IS NOT NULL AND public.can_manage_business(business_id) AND NOT public.view_as_active_for(business_id)) WITH CHECK(business_id IS NOT NULL AND public.can_manage_business(business_id) AND NOT public.view_as_active_for(business_id));
CREATE FUNCTION public.owner_smart_qr_lifecycle(_ids uuid[],_action text,_reason text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE r public.smart_codes; n integer:=0; BEGIN
 IF auth.uid() IS NULL OR _action NOT IN('soft_delete','archive','restore') OR coalesce(array_length(_ids,1),0)=0 OR array_length(_ids,1)>500 THEN RAISE EXCEPTION 'Invalid QR lifecycle request'; END IF;
 FOR r IN SELECT * FROM public.smart_codes WHERE id=ANY(_ids) ORDER BY id FOR UPDATE LOOP
 IF r.business_id IS NULL OR NOT public.can_manage_business(r.business_id) OR public.view_as_active_for(r.business_id) THEN RAISE EXCEPTION 'QR management permission required'; END IF;
 IF r.retired_at IS NOT NULL THEN RAISE EXCEPTION 'Retired codes cannot be changed'; END IF;
 PERFORM set_config('app.smart_lifecycle','on',true);
 IF _action='restore' AND r.removed_at IS NOT NULL THEN UPDATE public.smart_codes SET status=coalesce(status_before_remove,'inactive'),removed_at=NULL,removed_by=NULL,removed_mode=NULL,remove_reason='',status_before_remove=NULL WHERE id=r.id; n:=n+1;
 ELSIF _action IN('soft_delete','archive') AND r.removed_at IS NULL THEN UPDATE public.smart_codes SET status_before_remove=status,status='disabled',removed_at=now(),removed_by=auth.uid(),removed_mode=CASE WHEN _action='soft_delete' THEN 'deleted' ELSE 'archived' END,remove_reason=left(trim(_reason),300) WHERE id=r.id; n:=n+1;
 END IF;
 INSERT INTO public.smart_code_history(code_id,action,details,actor_id) VALUES(r.id,'lifecycle.'||_action,jsonb_build_object('reason',left(trim(_reason),300)),auth.uid());
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),r.business_id,'smart_qr.'||_action,jsonb_build_object('id',r.id,'code',r.code,'reason',left(trim(_reason),300)));
 END LOOP;
 PERFORM set_config('app.smart_lifecycle','off',true);
 RETURN jsonb_build_object('done',n); END $$;
REVOKE ALL ON FUNCTION public.owner_smart_qr_lifecycle(uuid[],text,text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.owner_smart_qr_lifecycle(uuid[],text,text) TO authenticated;
