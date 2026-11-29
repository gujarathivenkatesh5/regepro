ALTER TABLE public.smart_codes ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS deleted_by uuid;
ALTER TABLE public.review_qr_codes ADD COLUMN IF NOT EXISTS active_before_delete boolean;
UPDATE public.smart_codes SET deleted_at=removed_at,deleted_by=removed_by WHERE removed_mode='deleted';
UPDATE public.review_qr_codes SET active_before_delete=false WHERE deleted_at IS NOT NULL AND active_before_delete IS NULL;
CREATE INDEX IF NOT EXISTS smart_codes_operational_idx ON public.smart_codes(business_id,created_at,id) WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL;
CREATE INDEX IF NOT EXISTS review_qr_deleted_idx ON public.review_qr_codes(business_id,deleted_at) WHERE deleted_at IS NOT NULL;
CREATE TABLE public.retired_review_qr_sources(business_id text NOT NULL,code text NOT NULL,retired_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(business_id,code));
GRANT SELECT ON public.retired_review_qr_sources TO authenticated;
GRANT ALL ON public.retired_review_qr_sources TO service_role;
ALTER TABLE public.retired_review_qr_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Managers read reserved QR sources" ON public.retired_review_qr_sources FOR SELECT TO authenticated USING(public.can_manage_business(business_id));
CREATE FUNCTION public.qr_retention_delete_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN RAISE EXCEPTION 'Permanent QR deletion is paused until history retention is configured.'; END $$;
CREATE TRIGGER qr_retention_delete_guard BEFORE DELETE ON public.smart_codes FOR EACH ROW EXECUTE FUNCTION public.qr_retention_delete_guard();
CREATE TRIGGER qr_retention_delete_guard BEFORE DELETE ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.qr_retention_delete_guard();
CREATE FUNCTION public.smart_qr_delete_metadata() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF TG_OP='INSERT' AND (NEW.deleted_at IS NOT NULL OR NEW.deleted_by IS NOT NULL) THEN RAISE EXCEPTION 'New QR codes cannot be deleted'; END IF;
 IF TG_OP='UPDATE' AND (NEW.deleted_at,NEW.deleted_by) IS DISTINCT FROM (OLD.deleted_at,OLD.deleted_by) AND coalesce(current_setting('app.smart_lifecycle',true),'')<>'on' THEN RAISE EXCEPTION 'Use QR lifecycle actions'; END IF;
 NEW.deleted_at:=CASE WHEN NEW.removed_mode='deleted' THEN NEW.removed_at ELSE NULL END;
 NEW.deleted_by:=CASE WHEN NEW.removed_mode='deleted' THEN NEW.removed_by ELSE NULL END;
 RETURN NEW; END $$;
CREATE TRIGGER zz_smart_qr_delete_metadata BEFORE INSERT OR UPDATE ON public.smart_codes FOR EACH ROW EXECUTE FUNCTION public.smart_qr_delete_metadata();
CREATE FUNCTION public.review_qr_lifecycle_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT 1 FROM public.retired_review_qr_sources WHERE business_id=NEW.business_id AND code=NEW.code) THEN RAISE EXCEPTION 'This QR identifier is permanently reserved'; END IF;
  IF NEW.deleted_at IS NOT NULL OR NEW.archived_at IS NOT NULL THEN RAISE EXCEPTION 'New QR codes cannot be deleted or archived'; END IF;
 ELSE
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
   NEW.active_before_delete:=OLD.active; NEW.active:=false; NEW.deleted_at:=now(); NEW.deleted_by:=auth.uid();
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
   IF NOT public.can_manage_business(OLD.business_id) THEN RAISE EXCEPTION 'QR restoration permission required'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=OLD.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
   NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; NEW.deleted_by:=NULL;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Restore this QR before editing it';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN NEW.active_before_delete:=OLD.active; NEW.active:=false; END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL AND OLD.deleted_at IS NULL THEN NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; END IF;
 END IF;
 RETURN NEW; END $$;
CREATE TRIGGER review_qr_lifecycle_guard BEFORE INSERT OR UPDATE ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.review_qr_lifecycle_guard();
CREATE FUNCTION public.review_qr_lifecycle_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF TG_OP='INSERT' OR NEW IS DISTINCT FROM OLD THEN
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(auth.uid(),NEW.business_id,'review_qr.'||lower(TG_OP),jsonb_build_object('id',NEW.id,'code',NEW.code,'before',CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,'after',to_jsonb(NEW)));
 END IF; RETURN NEW; END $$;
CREATE TRIGGER review_qr_lifecycle_audit AFTER INSERT OR UPDATE ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.review_qr_lifecycle_audit();
CREATE FUNCTION public.review_qr_lifecycle(_ids uuid[],_action text,_reason text DEFAULT '') RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE r public.review_qr_codes; v_done integer:=0; v_skipped jsonb:='[]'; BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _action NOT IN('soft_delete','restore','archive') THEN RAISE EXCEPTION 'Unsupported QR action'; END IF;
 IF coalesce(array_length(_ids,1),0)=0 OR array_length(_ids,1)>500 THEN RAISE EXCEPTION 'Select between 1 and 500 QR codes'; END IF;
 FOR r IN SELECT * FROM public.review_qr_codes WHERE id=ANY(_ids) ORDER BY id FOR UPDATE LOOP
 IF NOT public.can_manage_business(r.business_id) OR public.view_as_active_for(r.business_id) THEN RAISE EXCEPTION 'QR management permission required'; END IF;
 IF _action='soft_delete' AND r.deleted_at IS NULL THEN UPDATE public.review_qr_codes SET deleted_at=now(),deletion_reason=left(trim(_reason),300) WHERE id=r.id; v_done:=v_done+1;
 ELSIF _action='archive' AND r.deleted_at IS NULL AND r.archived_at IS NULL THEN UPDATE public.review_qr_codes SET archived_at=now(),deletion_reason=left(trim(_reason),300) WHERE id=r.id; v_done:=v_done+1;
 ELSIF _action='restore' AND (r.deleted_at IS NOT NULL OR r.archived_at IS NOT NULL) THEN
  IF (r.team_member_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.business_team t WHERE t.id=r.team_member_id AND t.business_id=r.business_id)) OR (r.staff_member_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_members s WHERE s.id=r.staff_member_id AND s.business_id=r.business_id AND s.status='active' AND s.deleted_at IS NULL)) THEN v_skipped:=v_skipped||jsonb_build_array(jsonb_build_object('id',r.id,'reason','Previous staff assignment is unavailable'));
  ELSE UPDATE public.review_qr_codes SET deleted_at=NULL,archived_at=NULL,deleted_by=NULL,deletion_reason=NULL,recovery_until=NULL WHERE id=r.id; v_done:=v_done+1; END IF;
 ELSE v_skipped:=v_skipped||jsonb_build_array(jsonb_build_object('id',r.id,'reason','Already in requested state')); END IF;
 END LOOP;
 RETURN jsonb_build_object('done',v_done,'skipped',v_skipped); END $$;
REVOKE ALL ON FUNCTION public.review_qr_lifecycle(uuid[],text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.review_qr_lifecycle(uuid[],text,text) TO authenticated;
CREATE FUNCTION public.public_review_qr_available(_business_id text,_source text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT NOT EXISTS(SELECT 1 FROM public.review_qr_codes q WHERE q.business_id=_business_id AND q.code=lower(trim(_source)) AND (q.deleted_at IS NOT NULL OR q.archived_at IS NOT NULL OR NOT q.active))
 AND NOT EXISTS(SELECT 1 FROM public.retired_review_qr_sources r WHERE r.business_id=_business_id AND r.code=lower(trim(_source)))
 AND NOT EXISTS(SELECT 1 FROM public.smart_codes s WHERE 'sc-'||lower(s.code)=lower(trim(_source)) AND (s.deleted_at IS NOT NULL OR s.removed_at IS NOT NULL OR s.retired_at IS NOT NULL OR s.status<>'active'));
$$;
REVOKE ALL ON FUNCTION public.public_review_qr_available(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_review_qr_available(text,text) TO anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.public_review_qr_destination(_business_id text,_code text) RETURNS TABLE(destination_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT q.destination_id FROM public.review_qr_codes q JOIN public.businesses b ON b.id=q.business_id WHERE q.business_id=_business_id AND q.code=_code AND q.active AND q.deleted_at IS NULL AND q.archived_at IS NULL AND q.kind='review_destination' AND b.account_status='active' AND b.deleted_at IS NULL AND b.archived_at IS NULL LIMIT 1; $$;
CREATE OR REPLACE FUNCTION public.smart_batch_stats() RETURNS TABLE(batch_id uuid,total bigint,active bigint,assigned bigint,printed bigint,archived bigint,deleted bigint,retired bigint,purged bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT b.id,
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.status='active' AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.business_id IS NOT NULL AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.printed_at IS NOT NULL AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.removed_mode='archived' AND c.deleted_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.deleted_at IS NOT NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.retired_at IS NOT NULL AND c.deleted_at IS NULL),
 (SELECT count(*) FROM public.retired_smart_codes t WHERE t.batch_id=b.id) FROM public.smart_batches b WHERE public.has_platform_permission('smart_connect.manage'); $$;
CREATE OR REPLACE FUNCTION public.smart_connect_overview(_since timestamptz) RETURNS jsonb LANGUAGE plpgsql SET search_path=public AS $$ DECLARE result jsonb; BEGIN
 IF NOT public.has_platform_permission('smart_connect.manage') THEN RAISE EXCEPTION 'Smart Connect access denied'; END IF;
 WITH operational AS(SELECT * FROM public.smart_codes WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL),statuses AS(SELECT status,count(*) n FROM operational GROUP BY status),visits AS(SELECT e.code_id,count(*) n FROM public.smart_scan_events e JOIN operational c ON c.id=e.code_id WHERE e.created_at>=_since AND e.resolved GROUP BY e.code_id),top_codes AS(SELECT c.id,c.code,c.business_id,v.n FROM visits v JOIN operational c ON c.id=v.code_id ORDER BY v.n DESC,c.id LIMIT 8),per_business AS(SELECT business_id,count(*) n FROM operational WHERE business_id IS NOT NULL GROUP BY business_id ORDER BY n DESC,business_id LIMIT 10)
 SELECT jsonb_build_object('byStatus',coalesce((SELECT jsonb_object_agg(status,n) FROM statuses),'{}'::jsonb),'qrCodes',(SELECT count(*) FROM operational WHERE kind='qr'),'removed',(SELECT count(*) FROM public.smart_codes WHERE removed_at IS NOT NULL AND retired_at IS NULL),'archived',(SELECT count(*) FROM public.smart_codes WHERE removed_mode='archived' AND deleted_at IS NULL AND retired_at IS NULL),'deleted',(SELECT count(*) FROM public.smart_codes WHERE deleted_at IS NOT NULL),'retired',(SELECT count(*) FROM public.smart_codes WHERE retired_at IS NOT NULL AND deleted_at IS NULL),'chips',(SELECT count(*) FROM public.nfc_chips n WHERE n.smart_code_id IS NULL OR EXISTS(SELECT 1 FROM operational c WHERE c.id=n.smart_code_id)),'encoded',(SELECT count(*) FROM public.nfc_chips n WHERE n.status IN('encoded','verified','locked') AND (n.smart_code_id IS NULL OR EXISTS(SELECT 1 FROM operational c WHERE c.id=n.smart_code_id))),'failures',(SELECT count(*) FROM public.nfc_encoding_logs WHERE NOT success),'sum',(SELECT jsonb_build_object('qrVisits',count(*) FILTER(WHERE e.resolved AND e.via='qr'),'nfcVisits',count(*) FILTER(WHERE e.resolved AND e.via='nfc'),'unresolved',count(*) FILTER(WHERE NOT e.resolved)) FROM public.smart_scan_events e JOIN operational c ON c.id=e.code_id WHERE e.created_at>=_since),'openOrders',(SELECT count(*) FROM public.physical_orders WHERE status NOT IN('delivered','cancelled')),'sales',(SELECT coalesce(sum(total),0) FROM public.physical_orders WHERE status<>'cancelled'),'top',coalesce((SELECT jsonb_agg(jsonb_build_object('c',jsonb_build_object('id',id,'code',code,'business_id',business_id),'n',n)) FROM top_codes),'[]'::jsonb),'perBusiness',coalesce((SELECT jsonb_agg(jsonb_build_object('business_id',business_id,'count',n)) FROM per_business),'[]'::jsonb)) INTO result; RETURN result; END $$;
