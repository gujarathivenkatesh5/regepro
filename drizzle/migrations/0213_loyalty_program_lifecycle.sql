ALTER TABLE public.loyalty_programs ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','inactive','archived')), ADD COLUMN archived_at timestamptz;
UPDATE public.loyalty_programs SET status = CASE WHEN active THEN 'active' ELSE 'inactive' END;

CREATE OR REPLACE FUNCTION public.loyalty_program_status_sync() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status='active' AND NOT NEW.active THEN NEW.status:='inactive'; END IF;
  NEW.active := NEW.status='active';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  NEW.active := NEW.status='active';
 ELSIF NEW.active IS DISTINCT FROM OLD.active THEN
  IF OLD.status='archived' AND NEW.active THEN RAISE EXCEPTION 'program_archived'; END IF;
  NEW.status := CASE WHEN NEW.active THEN 'active' ELSE 'inactive' END;
 END IF;
 NEW.archived_at := CASE WHEN NEW.status='archived' THEN coalesce(NEW.archived_at, now()) ELSE NULL END;
 RETURN NEW;
END $$;
CREATE TRIGGER loyalty_program_status_sync BEFORE INSERT OR UPDATE ON public.loyalty_programs FOR EACH ROW EXECUTE FUNCTION public.loyalty_program_status_sync();

-- Customer history must never be removed by deleting a programme.
ALTER TABLE public.loyalty_cards DROP CONSTRAINT loyalty_cards_program_id_fkey;
ALTER TABLE public.loyalty_cards ADD CONSTRAINT loyalty_cards_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.loyalty_programs(id) ON DELETE RESTRICT;
ALTER TABLE public.loyalty_referrals DROP CONSTRAINT loyalty_referrals_program_id_fkey;
ALTER TABLE public.loyalty_referrals ADD CONSTRAINT loyalty_referrals_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.loyalty_programs(id) ON DELETE RESTRICT;
ALTER TABLE public.loyalty_accounts DROP CONSTRAINT loyalty_accounts_program_id_fkey;
ALTER TABLE public.loyalty_accounts ADD CONSTRAINT loyalty_accounts_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.loyalty_programs(id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.loyalty_program_dependencies(_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.loyalty_programs;
BEGIN
 SELECT * INTO p FROM public.loyalty_programs WHERE id=_id;
 IF auth.uid() IS NULL OR p.id IS NULL OR NOT public.has_business_permission(p.business_id,'loyalty.manage',null) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 RETURN jsonb_build_object('status',p.status,
  'stamp_cards',(SELECT count(*) FROM public.loyalty_cards WHERE program_id=_id),
  'balance_cards',(SELECT count(*) FROM public.loyalty_accounts WHERE program_id=_id),
  'visit_packs',(SELECT count(*) FROM public.loyalty_visit_packs WHERE program_id=_id),
  'referrals',(SELECT count(*) FROM public.loyalty_referrals WHERE program_id=_id));
END $$;
REVOKE ALL ON FUNCTION public.loyalty_program_dependencies(uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.loyalty_program_dependencies(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.loyalty_program_set_status(_id uuid,_status text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.loyalty_programs;
BEGIN
 SELECT * INTO p FROM public.loyalty_programs WHERE id=_id FOR UPDATE;
 IF auth.uid() IS NULL OR p.id IS NULL OR NOT public.has_business_permission(p.business_id,'loyalty.manage',null) OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 IF _status NOT IN ('active','inactive','archived') THEN RAISE EXCEPTION 'invalid_status'; END IF;
 UPDATE public.loyalty_programs SET status=_status, updated_at=now() WHERE id=_id;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),p.business_id,'loyalty.program_'||_status,jsonb_build_object('program_id',_id,'name',p.name,'before',p.status));
 RETURN _status;
END $$;
REVOKE ALL ON FUNCTION public.loyalty_program_set_status(uuid,text) FROM public,anon; GRANT EXECUTE ON FUNCTION public.loyalty_program_set_status(uuid,text) TO authenticated,service_role;

-- Delete: archives when any customer record depends on it, otherwise deletes permanently.
CREATE OR REPLACE FUNCTION public.loyalty_program_delete(_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.loyalty_programs; deps jsonb;
BEGIN
 SELECT * INTO p FROM public.loyalty_programs WHERE id=_id FOR UPDATE;
 IF auth.uid() IS NULL OR p.id IS NULL OR NOT public.has_business_permission(p.business_id,'loyalty.manage',null) OR public.view_as_active_for(p.business_id) THEN RAISE EXCEPTION 'not_allowed'; END IF;
 deps := public.loyalty_program_dependencies(_id);
 IF (deps->>'stamp_cards')::int+(deps->>'balance_cards')::int+(deps->>'visit_packs')::int+(deps->>'referrals')::int > 0 THEN
  UPDATE public.loyalty_programs SET status='archived', updated_at=now() WHERE id=_id;
  INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),p.business_id,'loyalty.program_archived',jsonb_build_object('program_id',_id,'name',p.name,'reason','delete_with_customers','dependencies',deps));
  RETURN 'archived';
 END IF;
 DELETE FROM public.loyalty_programs WHERE id=_id;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),p.business_id,'loyalty.program_deleted',jsonb_build_object('program_id',_id,'name',p.name,'card_type',p.card_type));
 RETURN 'deleted';
END $$;
REVOKE ALL ON FUNCTION public.loyalty_program_delete(uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.loyalty_program_delete(uuid) TO authenticated,service_role;