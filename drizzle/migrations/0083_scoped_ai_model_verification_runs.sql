create table public.ai_model_key_tests (
 key_id uuid not null references public.ai_provider_keys(id) on delete cascade,
 model_id uuid not null references public.ai_models(id) on delete cascade,
 scope text not null check(scope in ('platform','business')),
 business_id text references public.businesses(id),
 test_status text not null default 'untested' check(test_status in ('untested','testing','ok','failed','unsupported','unavailable')),
 test_error text, tested_at timestamptz, primary key(key_id,model_id),
 check ((scope='business' and business_id is not null) or (scope='platform' and business_id is null))
);
grant all on public.ai_model_key_tests to service_role;
alter table public.ai_model_key_tests enable row level security;
create table public.ai_model_test_runs (
 id uuid primary key default gen_random_uuid(), created_by uuid not null,
 business_id text references public.businesses(id), provider_id uuid references public.ai_providers(id),
 status text not null default 'pending' check(status in ('pending','running','completed','paused','failed')),
 items jsonb not null default '[]'::jsonb check(jsonb_typeof(items)='array'),
 next_offset int not null default 0 check(next_offset>=0), tested int not null default 0,
 passed int not null default 0, failed int not null default 0, skipped int not null default 0,
 working int not null default 0, assigned int not null default 0,
 lease uuid, safe_error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
grant all on public.ai_model_test_runs to service_role;
alter table public.ai_model_test_runs enable row level security;
create index ai_model_test_runs_actor_scope on public.ai_model_test_runs(created_by,business_id,created_at desc);
create unique index ai_model_test_runs_one_open on public.ai_model_test_runs(created_by,coalesce(business_id,'')) where status in ('pending','running');
create or replace function public.claim_ai_model_test(_run uuid,_actor uuid,_lease uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare j public.ai_model_test_runs; item jsonb;
begin
 select * into j from public.ai_model_test_runs where id=_run and created_by=_actor for update;
 if not found then raise exception 'Test run not available'; end if;
 if j.status<>'pending' or j.next_offset>=jsonb_array_length(j.items) then return null; end if;
 item:=j.items->j.next_offset;
 if not exists(select 1 from public.ai_provider_keys k join public.ai_models m on m.provider_id=k.provider_id where k.id=(item->>'key_id')::uuid and m.id=(item->>'model_id')::uuid and k.active and k.business_id is not distinct from j.business_id and k.scope=case when j.business_id is null then 'platform' else 'business' end) then raise exception 'Test key is not available in this scope'; end if;
 update public.ai_model_test_runs set status='running',lease=_lease,updated_at=now() where id=_run;
 return item;
end $$;
revoke all on function public.claim_ai_model_test(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_ai_model_test(uuid,uuid,uuid) to service_role;
create or replace function public.finish_ai_model_test(_run uuid,_actor uuid,_lease uuid,_ok boolean,_skip boolean,_stop text default null) returns void
language plpgsql security definer set search_path=public as $$
begin
 update public.ai_model_test_runs set next_offset=next_offset+1,tested=tested+case when _skip then 0 else 1 end,passed=passed+case when _ok and not _skip then 1 else 0 end,failed=failed+case when not _ok and not _skip then 1 else 0 end,skipped=skipped+case when _skip then 1 else 0 end,status=case when _stop is null then 'pending' else 'paused' end,safe_error=left(_stop,500),lease=null,updated_at=now() where id=_run and created_by=_actor and status='running' and lease=_lease;
 if not found then raise exception 'Test run reservation changed; do not repeat the request'; end if;
end $$;
revoke all on function public.finish_ai_model_test(uuid,uuid,uuid,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.finish_ai_model_test(uuid,uuid,uuid,boolean,boolean,text) to service_role;
create or replace function public.assign_ai_model_test_run(_run uuid,_actor uuid,_assignments jsonb,_working int) returns void
language plpgsql security definer set search_path=public as $$
declare j public.ai_model_test_runs; a jsonb; p uuid; b uuid;
begin
 select * into j from public.ai_model_test_runs where id=_run and created_by=_actor for update;
 if not found or j.status<>'pending' or j.next_offset<>jsonb_array_length(j.items) then raise exception 'Finish the model tests before assigning tasks'; end if;
 if jsonb_typeof(_assignments)<>'array' or jsonb_array_length(_assignments)>9 then raise exception 'Invalid task assignments'; end if;
 for a in select value from jsonb_array_elements(_assignments) loop
  if a->>'feature' not in ('review','review_reply','growth','insights','crm','staff','studio','seo','support') then raise exception 'Unsupported AI task'; end if;
  p:=(a->>'provider_id')::uuid; b:=nullif(a->>'backup_provider_id','')::uuid;
  if not exists(select 1 from public.ai_models m join public.ai_model_key_tests t on t.model_id=m.id join public.ai_provider_keys k on k.id=t.key_id where m.provider_id=p and m.model_id=a->>'model' and m.status='enabled' and m.model_type in ('text','reasoning','code') and t.test_status='ok' and k.active and k.last_test_ok=true and k.business_id is not distinct from j.business_id and t.business_id is not distinct from j.business_id and k.scope=case when j.business_id is null then 'platform' else 'business' end) then raise exception 'Primary model has no working key in this scope'; end if;
  if b is not null and not exists(select 1 from public.ai_models m join public.ai_model_key_tests t on t.model_id=m.id join public.ai_provider_keys k on k.id=t.key_id where m.provider_id=b and m.model_id=a->>'backup_model' and m.status='enabled' and m.model_type in ('text','reasoning','code') and t.test_status='ok' and k.active and k.last_test_ok=true and k.business_id is not distinct from j.business_id and t.business_id is not distinct from j.business_id and k.scope=case when j.business_id is null then 'platform' else 'business' end) then raise exception 'Backup model has no working key in this scope'; end if;
  insert into public.ai_feature_routes(business_id,feature,provider_id,model,backup_provider_id,backup_model)
  values(j.business_id,a->>'feature',p,a->>'model',b,coalesce(a->>'backup_model',''))
  on conflict(feature,(coalesce(business_id,''))) do update set provider_id=excluded.provider_id,model=excluded.model,backup_provider_id=excluded.backup_provider_id,backup_model=excluded.backup_model,updated_at=now();
 end loop;
 update public.ai_model_test_runs set status='completed',working=_working,assigned=jsonb_array_length(_assignments),updated_at=now() where id=_run;
 insert into public.audit_logs(actor_id,business_id,action,details) values(_actor,j.business_id,'ai.models_tested_and_allotted',jsonb_build_object('run_id',_run,'tested',j.tested,'passed',j.passed,'failed',j.failed,'working',_working,'assigned',jsonb_array_length(_assignments)));
end $$;
revoke all on function public.assign_ai_model_test_run(uuid,uuid,jsonb,int) from public,anon,authenticated;
grant execute on function public.assign_ai_model_test_run(uuid,uuid,jsonb,int) to service_role;