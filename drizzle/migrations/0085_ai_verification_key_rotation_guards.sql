alter table public.ai_model_key_tests add column key_version timestamptz;
update public.ai_model_key_tests t set key_version=k.rotated_at from public.ai_provider_keys k where k.id=t.key_id;
create or replace function public.guard_ai_model_key_test() returns trigger language plpgsql security definer set search_path=public as $$
declare k public.ai_provider_keys; m public.ai_models;
begin
 select * into k from public.ai_provider_keys where id=new.key_id;
 select * into m from public.ai_models where id=new.model_id;
 if k.id is null or m.id is null or k.provider_id<>m.provider_id or k.scope<>new.scope or k.business_id is distinct from new.business_id or k.rotated_at is distinct from new.key_version then raise exception 'Model test does not match the current key and business scope'; end if;
 return new;
end $$;
create trigger ai_model_key_tests_scope_guard before insert or update on public.ai_model_key_tests for each row execute function public.guard_ai_model_key_test();
create or replace function public.invalidate_rotated_ai_key_tests() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.ciphertext is distinct from old.ciphertext or new.iv is distinct from old.iv then
  new.rotated_at:=now();
  delete from public.ai_model_key_tests where key_id=old.id;
 end if;
 return new;
end $$;
create trigger ai_provider_key_tests_invalidate before update of ciphertext,iv on public.ai_provider_keys for each row execute function public.invalidate_rotated_ai_key_tests();
create or replace function public.save_ai_platform_feature_route(_feature text,_provider uuid,_model text,_backup uuid,_backup_model text,_byok text,_fallback boolean) returns void language plpgsql security definer set search_path=public as $$
begin
 if _feature not in ('review','review_reply','growth','insights','crm','staff','studio','seo','support') or _byok not in ('off','optional','preferred','required') then raise exception 'Invalid task settings'; end if;
 insert into public.ai_feature_routes(business_id,feature,provider_id,model,backup_provider_id,backup_model,byok_policy,fallback_to_builtin,model_pool)
 values(null,_feature,_provider,case when _provider is null then '' else _model end,_backup,case when _backup is null then '' else _backup_model end,_byok,_fallback,'[]'::jsonb)
 on conflict(feature,(coalesce(business_id,''))) do update set provider_id=excluded.provider_id,model=excluded.model,backup_provider_id=excluded.backup_provider_id,backup_model=excluded.backup_model,byok_policy=excluded.byok_policy,fallback_to_builtin=excluded.fallback_to_builtin,model_pool='[]'::jsonb,updated_at=now();
end $$;
revoke all on function public.save_ai_platform_feature_route(text,uuid,text,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_ai_platform_feature_route(text,uuid,text,uuid,text,text,boolean) to service_role;
revoke all on function public.guard_ai_model_key_test() from public,anon,authenticated;
revoke all on function public.invalidate_rotated_ai_key_tests() from public,anon,authenticated;