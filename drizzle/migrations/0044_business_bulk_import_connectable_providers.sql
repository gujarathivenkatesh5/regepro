CREATE OR REPLACE FUNCTION public.process_ai_key_batch(_job uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
 IF NOT EXISTS(SELECT 1 FROM public.ai_providers WHERE id=r.provider_id AND NOT catalogue_only AND deleted_at IS NULL AND (CASE WHEN business_owned THEN business_id=j.business_id AND active WHEN j.business_id IS NOT NULL THEN true ELSE active END)) THEN RAISE EXCEPTION 'Unavailable provider'; END IF;
 INSERT INTO public.ai_provider_keys(provider_id,label,ciphertext,iv,last4,fingerprint,scope,business_id,active,last_test_ok) VALUES(r.provider_id,r.label,r.ciphertext,r.iv,r.last4,r.fingerprint,j.scope,j.business_id,false,false) ON CONFLICT DO NOTHING RETURNING id INTO kid;
 UPDATE public.ai_key_batch_records SET status=CASE WHEN kid IS NULL THEN 'duplicate' ELSE 'imported' END,key_id=kid,ciphertext=NULL,iv=NULL WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN UPDATE public.ai_key_batch_records SET status='failed',safe_error='The encrypted key could not be imported.' WHERE id=r.id;
 END; processed:=processed+1; END LOOP;
 UPDATE public.ai_key_batch_jobs SET lease_until=NULL WHERE id=_job;
 IF NOT EXISTS(SELECT 1 FROM public.ai_key_batch_records WHERE job_id=_job AND status='pending') THEN
 UPDATE public.ai_key_batch_jobs SET status=CASE WHEN EXISTS(SELECT 1 FROM public.ai_key_batch_records WHERE job_id=_job AND status='failed') THEN 'partial' ELSE 'completed' END,completed_at=now() WHERE id=_job;
 INSERT INTO public.audit_logs(actor_id,business_id,action,details) VALUES(j.created_by,j.business_id,'ai_key.bulk_import_completed',jsonb_build_object('job_id',_job)); PERFORM cron.unschedule(sn); END IF;
 RETURN processed; END $function$;