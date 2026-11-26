alter table public.ai_feature_routes add column model_pool jsonb not null default '[]'::jsonb check(jsonb_typeof(model_pool)='array');
insert into public.ai_model_key_tests(key_id,model_id,scope,business_id,test_status,test_error,tested_at)
select k.id,m.id,k.scope,k.business_id,m.test_status,m.test_error,m.last_tested_at from public.ai_models m join public.ai_provider_keys k on k.id=m.tested_key_id where m.test_status in ('ok','failed','unsupported','unavailable') and ((k.scope='business' and k.business_id is not null) or (k.scope='platform' and k.business_id is null)) on conflict(key_id,model_id) do nothing;
create or replace function public.save_ai_feature_route(_business text,_feature text,_provider uuid,_model text,_backup uuid,_backup_model text) returns void
language plpgsql security definer set search_path=public as $$
begin
 if _feature not in ('review','review_reply','growth','insights','crm','staff','studio','seo','support') then raise exception 'Unsupported AI task'; end if;
 if _provider is null and _backup is null then
  delete from public.ai_feature_routes where business_id is not distinct from _business and feature=_feature;
 else
  insert into public.ai_feature_routes(business_id,feature,provider_id,model,backup_provider_id,backup_model,model_pool)
  values(_business,_feature,_provider,case when _provider is null then '' else _model end,_backup,case when _backup is null then '' else _backup_model end,'[]'::jsonb)
  on conflict(feature,(coalesce(business_id,''))) do update set provider_id=excluded.provider_id,model=excluded.model,backup_provider_id=excluded.backup_provider_id,backup_model=excluded.backup_model,model_pool='[]'::jsonb,updated_at=now();
 end if;
end $$;
revoke all on function public.save_ai_feature_route(text,text,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.save_ai_feature_route(text,text,uuid,text,uuid,text) to service_role;
create or replace function public.assign_ai_model_test_run(_run uuid,_actor uuid,_assignments jsonb,_working int) returns void
language plpgsql security definer set search_path=public as $$
declare j public.ai_model_test_runs; a jsonb; entry jsonb; p uuid; b uuid; pool jsonb;
begin
 select * into j from public.ai_model_test_runs where id=_run and created_by=_actor for update;
 if not found or j.status<>'pending' or j.next_offset<>jsonb_array_length(j.items) then raise exception 'Finish the model tests before assigning tasks'; end if;
 if jsonb_typeof(_assignments)<>'array' or jsonb_array_length(_assignments)>9 then raise exception 'Invalid task assignments'; end if;
 for a in select value from jsonb_array_elements(_assignments) loop
  if a->>'feature' not in ('review','review_reply','growth','insights','crm','staff','studio','seo','support') then raise exception 'Unsupported AI task'; end if;
  p:=(a->>'provider_id')::uuid; b:=nullif(a->>'backup_provider_id','')::uuid;
  pool:=coalesce(a->'model_pool','[]'::jsonb);
  if jsonb_typeof(pool)<>'array' then raise exception 'Invalid model pool'; end if;
  for entry in select value from jsonb_array_elements(pool || jsonb_build_array(jsonb_build_object('provider_id',p,'model_id',a->>'model')) || case when b is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('provider_id',b,'model_id',a->>'backup_model')) end) loop
   if not exists(select 1 from public.ai_models m join public.ai_model_key_tests t on t.model_id=m.id join public.ai_provider_keys k on k.id=t.key_id join public.ai_providers v on v.id=m.provider_id where m.provider_id=(entry->>'provider_id')::uuid and m.model_id=entry->>'model_id' and m.status='enabled' and m.model_type in ('text','reasoning','code') and t.test_status='ok' and k.active and k.last_test_ok=true and k.business_id is not distinct from j.business_id and t.business_id is not distinct from j.business_id and k.scope=case when j.business_id is null then 'platform' else 'business' end and v.deleted_at is null and not v.catalogue_only and (not v.business_owned or v.business_id=j.business_id) and (j.business_id is not null or v.active) and (cardinality(k.allowed_models)=0 or m.model_id=any(k.allowed_models))) then raise exception 'Model has no working allowed key in this scope'; end if;
  end loop;
  insert into public.ai_feature_routes(business_id,feature,provider_id,model,backup_provider_id,backup_model,model_pool)
  values(j.business_id,a->>'feature',p,a->>'model',b,coalesce(a->>'backup_model',''),pool)
  on conflict(feature,(coalesce(business_id,''))) do update set provider_id=excluded.provider_id,model=excluded.model,backup_provider_id=excluded.backup_provider_id,backup_model=excluded.backup_model,model_pool=excluded.model_pool,updated_at=now();
 end loop;
 update public.ai_model_test_runs set status='completed',working=_working,assigned=jsonb_array_length(_assignments),updated_at=now() where id=_run;
 insert into public.audit_logs(actor_id,business_id,action,details) values(_actor,j.business_id,'ai.models_tested_and_allotted',jsonb_build_object('run_id',_run,'tested',j.tested,'passed',j.passed,'failed',j.failed,'working',_working,'assigned',jsonb_array_length(_assignments)));
end $$;
revoke all on function public.assign_ai_model_test_run(uuid,uuid,jsonb,int) from public,anon,authenticated;
grant execute on function public.assign_ai_model_test_run(uuid,uuid,jsonb,int) to service_role;