-- lovable-cron-fallback-reviewed: SQL-only encrypted key insertion needs bounded continuation after the page closes; one per-job minute check is armed only on confirmation and unscheduled after drain, cancellation or permission pause.
CREATE TABLE public.ai_key_batch_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),scope text NOT NULL CHECK(scope IN('platform','business')),business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,created_by uuid NOT NULL,status text NOT NULL DEFAULT 'uploading' CHECK(status IN('uploading','queued','processing','completed','partial','cancelled','paused')),expected_count bigint NOT NULL CHECK(expected_count>0),file_name text NOT NULL DEFAULT '',lease_until timestamptz,safe_error text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,CHECK((scope='business')=(business_id IS NOT NULL)));
GRANT ALL ON public.ai_key_batch_jobs TO service_role;
ALTER TABLE public.ai_key_batch_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_key_batch_jobs_server ON public.ai_key_batch_jobs FOR ALL TO service_role USING(true) WITH CHECK(true);
CREATE TABLE public.ai_key_batch_records(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES public.ai_key_batch_jobs(id) ON DELETE CASCADE,row_number bigint NOT NULL,provider_id uuid NOT NULL REFERENCES public.ai_providers(id),label text NOT NULL CHECK(char_length(label) BETWEEN 1 AND 80),ciphertext text,iv text,last4 text NOT NULL,fingerprint text NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','imported','duplicate','failed','cancelled')),safe_error text NOT NULL DEFAULT '',key_id uuid REFERENCES public.ai_provider_keys(id) ON DELETE SET NULL,UNIQUE(job_id,row_number));
GRANT ALL ON public.ai_key_batch_records TO service_role;
ALTER TABLE public.ai_key_batch_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_key_batch_records_server ON public.ai_key_batch_records FOR ALL TO service_role USING(true) WITH CHECK(true);
CREATE INDEX ai_key_batch_records_pending ON public.ai_key_batch_records(job_id,row_number) WHERE status='pending';
CREATE OR REPLACE FUNCTION public.process_ai_key_batch(_job uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.ai_key_batch_jobs; r public.ai_key_batch_records; kid uuid; processed integer:=0; sn text:='ai-key-import-'||_job::text;
BEGIN
 SELECT * INTO j FROM public.ai_key_batch_jobs WHERE id=_job FOR UPDATE SKIP LOCKED;
 IF NOT FOUND OR j.status NOT IN('queued','processing') OR j.lease_until>now() THEN RETURN 0; END IF;
 PERFORM set_config('request.jwt.claim.sub',j.created_by::text,true);
 IF (j.scope='platform' AND NOT public.has_platform_permission('ai.manage')) OR (j.scope='business' AND (NOT public.can_manage_business(j.business_id) OR NOT public.business_ai_hub_allowed(j.business_id,'keys') OR NOT public.business_ai_hub_allowed(j.business_id,'bulk_import') OR NOT coalesce((SELECT allow_byok FROM public.business_ai_access WHERE business_id=j.business_id),false))) THEN
 UPDATE public.ai_key_batch_jobs SET status='paused',safe_error='Import permissions were revoked.',lease_until=NULL WHERE id=_job; PERFORM cron.unschedule(sn); RETURN 0; END IF;
 UPDATE public.ai_key_batch_jobs SET status='processing',lease_until=now()+interval '2 minutes' WHERE id=_job;
 FOR r IN SELECT * FROM public.ai_key_batch_records WHERE job_id=_job AND status='pending' ORDER BY row_number LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
 BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ai_providers WHERE id=r.provider_id AND active AND NOT catalogue_only AND deleted_at IS NULL AND (NOT business_owned OR business_id=j.business_id)) THEN RAISE EXCEPTION 'Unavailable provider'; END IF;
 INSERT INTO public.ai_provider_keys(provider_id,label,ciphertext,iv,last4,fingerprint,scope,business_id,active,last_test_ok) VALUES(r.provider_id,r.label,r.ciphertext,r.iv,r.last4,r.fingerprint,j.scope,j.business_id,false,false) ON CONFLICT DO NOTHING RETURNING id INTO kid;
 UPDATE public.ai_key_batch_records SET status=CASE WHEN kid IS NULL THEN 'duplicate' ELSE 'imported' END,key_id=kid,ciphertext=NULL,iv=NULL WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN UPDATE public.ai_key_batch_records SET status='failed',safe_error='The encrypted key could not be imported.' WHERE id=r.id;
 END; processed:=processed+1; END LOOP;
 UPDATE public.ai_key_batch_jobs SET lease_until=NULL WHERE id=_job;
 IF NOT EXISTS(SELECT 1 FROM public.ai_key_batch_records WHERE job_id=_job AND status='pending') THEN
 UPDATE public.ai_key_batch_jobs SET status=CASE WHEN EXISTS(SELECT 1 FROM public.ai_key_batch_records WHERE job_id=_job AND status='failed') THEN 'partial' ELSE 'completed' END,completed_at=now() WHERE id=_job;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(j.created_by,j.business_id,'ai_key.bulk_import_completed',jsonb_build_object('job_id',_job)); PERFORM cron.unschedule(sn); END IF;
 RETURN processed; END $$;
REVOKE ALL ON FUNCTION public.process_ai_key_batch(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_ai_key_batch(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.confirm_ai_key_batch(_job uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.ai_key_batch_jobs; n bigint;
BEGIN
 SELECT * INTO j FROM public.ai_key_batch_jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR j.status NOT IN('uploading','paused','partial') THEN RAISE EXCEPTION 'Import is not ready'; END IF;
 SELECT count(*) INTO n FROM public.ai_key_batch_records WHERE job_id=_job;
 IF n<>j.expected_count THEN RAISE EXCEPTION 'Upload is incomplete'; END IF;
 UPDATE public.ai_key_batch_records SET status='pending',safe_error='' WHERE job_id=_job AND status='failed';
 UPDATE public.ai_key_batch_jobs SET status='queued',safe_error='',completed_at=NULL WHERE id=_job;
 PERFORM cron.schedule('ai-key-import-'||_job::text,'* * * * *',format('SELECT public.process_ai_key_batch(%L::uuid)',_job));
 PERFORM public.process_ai_key_batch(_job); END $$;
REVOKE ALL ON FUNCTION public.confirm_ai_key_batch(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_ai_key_batch(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.cancel_ai_key_batch(_job uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE old_status text;
BEGIN
 SELECT status INTO old_status FROM public.ai_key_batch_jobs WHERE id=_job FOR UPDATE;
 UPDATE public.ai_key_batch_jobs SET status='cancelled',completed_at=now(),lease_until=NULL WHERE id=_job;
 UPDATE public.ai_key_batch_records SET status='cancelled',ciphertext=NULL,iv=NULL WHERE job_id=_job AND status IN('pending','failed');
 IF old_status IN('queued','processing') THEN PERFORM cron.unschedule('ai-key-import-'||_job::text); END IF; END $$;
REVOKE ALL ON FUNCTION public.cancel_ai_key_batch(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ai_key_batch(uuid) TO service_role;