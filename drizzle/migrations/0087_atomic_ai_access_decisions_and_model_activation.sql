create or replace function public.notify_permission_request() returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid; label text; biz text;
begin
 select name into biz from public.businesses where id=new.business_id;
 label:=case new.permission_key when 'ai.platform_usage' then 'Platform-funded AI' when 'ai.own_keys' then 'Own AI keys' else new.permission_key end;
 if tg_op='INSERT' and new.status='pending' then
  for recipient in select user_id from public.user_roles where role='admin' union select user_id from public.platform_admins where active loop
   if public.has_platform_permission_for(recipient,'access.manage') then perform public.notify_users(new.business_id,null,'access_request','Access request: '||label,coalesce(biz,new.business_id)||' — '||new.reason,'/admin?tab=requests',recipient); end if;
  end loop;
 elsif tg_op='UPDATE' and new.status is distinct from old.status and new.status in ('approved','denied') then
  perform public.notify_users(new.business_id,null,'access_request',label||' request '||new.status,coalesce(new.decision_note,''),'/manage/'||new.business_id||'?tab=access',new.requested_by);
 end if;
 return new;
end $$;
create or replace function public.decide_permission_request(_id uuid,_approve boolean,_days int,_note text) returns void language plpgsql security definer set search_path=public as $$
declare req public.permission_requests; expiry timestamptz; perms text[]; actor uuid:=auth.uid();
begin
 if not public.has_platform_permission_for(actor,'access.manage') then raise exception 'Access Control permission is required'; end if;
 if (_days is not null and (_days<1 or _days>365)) or length(coalesce(_note,''))>300 then raise exception 'Invalid decision'; end if;
 select * into req from public.permission_requests where id=_id for update;
 if req.id is null or req.status<>'pending' then raise exception 'This request is unavailable or already decided'; end if;
 expiry:=case when _approve and _days is not null then now()+make_interval(days=>_days) else null end;
 if _approve then
  if req.permission_key='ai.platform_usage' then
   insert into public.business_ai_access(business_id,allow_platform,platform_approved_by,platform_approved_at,platform_approval_expires_at,updated_by) values(req.business_id,true,actor,now(),expiry,actor)
   on conflict(business_id) do update set allow_platform=true,platform_approved_by=actor,platform_approved_at=now(),platform_approval_expires_at=expiry,updated_by=actor,updated_at=now();
  elsif req.permission_key='ai.own_keys' then
   select hub_permissions into perms from public.business_ai_access where business_id=req.business_id;
   perms:=coalesce(perms,array['view','providers','keys','models','routes','limits','tasks','usage','logs','bulk_import']);
   select array_agg(distinct p) into perms from unnest(perms||array['view','keys']) p;
   insert into public.business_ai_access(business_id,allow_byok,hub_permissions,updated_by) values(req.business_id,true,perms,actor) on conflict(business_id) do update set allow_byok=true,hub_permissions=excluded.hub_permissions,updated_by=actor,updated_at=now();
   expiry:=null;
  else
   if not exists(select 1 from public.access_permissions where key=req.permission_key) then raise exception 'Unknown permission'; end if;
   insert into public.business_overrides(business_id,kind,key,mode,enabled,reason,expires_at,created_by) values(req.business_id,'feature',req.permission_key,'enable',true,left('Approved request: '||coalesce(_note,''),300),expiry,actor)
   on conflict(business_id,kind,key) do update set mode='enable',enabled=true,reason=excluded.reason,expires_at=expiry,created_by=actor;
  end if;
 end if;
 update public.permission_requests set status=case when _approve then 'approved' else 'denied' end,decided_by=actor,decided_at=now(),decision_note=btrim(coalesce(_note,'')),expires_at=expiry where id=_id;
end $$;
revoke all on function public.decide_permission_request(uuid,boolean,int,text) from public,anon;
grant execute on function public.decide_permission_request(uuid,boolean,int,text) to authenticated,service_role;
create or replace function public.refresh_model_activation() returns trigger language plpgsql security definer set search_path=public as $$
declare target uuid; responding boolean;
begin
 target:=case when tg_op='DELETE' then old.model_id else new.model_id end;
 select exists(select 1 from public.ai_model_key_tests t join public.ai_provider_keys k on k.id=t.key_id where t.model_id=target and t.test_status='ok' and k.active and k.last_test_ok=true and t.key_version is not distinct from k.rotated_at) into responding;
 update public.ai_models set status=case when responding then 'enabled' else 'pending' end where id=target and status in ('pending','discovered','enabled');
 return null;
end $$;
create trigger verified_model_activation after insert or update or delete on public.ai_model_key_tests for each row execute function public.refresh_model_activation();
revoke all on function public.refresh_model_activation() from public,anon,authenticated;