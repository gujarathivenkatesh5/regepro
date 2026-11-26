alter table public.business_ai_access add column platform_approved_by uuid, add column platform_approved_at timestamptz, add column platform_approval_expires_at timestamptz;
update public.business_ai_access set platform_approved_by=updated_by, platform_approved_at=updated_at where allow_platform and updated_by is not null and (public.has_platform_permission_for(updated_by,'ai.manage') or public.has_platform_permission_for(updated_by,'access.manage'));
alter table public.business_ai_access alter column allow_platform set default false;
alter table public.business_ai_access alter column allow_byok set default true;
alter table public.business_ai_access alter column preferred_mode set default 'byok';
create or replace function public.guard_platform_ai_approval() returns trigger language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); changed boolean;
begin
 changed:=case when tg_op='INSERT' then new.platform_approved_by is not null else new.platform_approved_by is distinct from old.platform_approved_by or new.platform_approved_at is distinct from old.platform_approved_at or new.platform_approval_expires_at is distinct from old.platform_approval_expires_at or new.allow_platform is distinct from old.allow_platform end;
 if changed and new.allow_platform then
  if actor is null and coalesce(auth.role(),'')='service_role' then actor:=new.updated_by; end if;
  if not (public.has_platform_permission_for(actor,'ai.manage') or public.has_platform_permission_for(actor,'access.manage')) then raise exception 'Administrator approval is required for platform AI'; end if;
  new.platform_approved_by:=actor; new.platform_approved_at:=now();
 end if;
 if not new.allow_platform then new.platform_approved_by:=null; new.platform_approved_at:=null; new.platform_approval_expires_at:=null; end if;
 return new;
end $$;
create trigger platform_ai_approval_guard before insert or update on public.business_ai_access for each row execute function public.guard_platform_ai_approval();
revoke all on function public.guard_platform_ai_approval() from public,anon,authenticated;
alter table public.ai_provider_keys add column discovery_status text not null default 'pending', add column last_discovered_at timestamptz, add column discovery_error text, add column discovered_model_count int not null default 0;
create or replace function public.notify_permission_request() returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid; label text; biz text;
begin
 select name into biz from public.businesses where id=new.business_id;
 label:=case new.permission_key when 'ai.platform_usage' then 'Platform-funded AI' when 'ai.own_keys' then 'Own AI keys' else new.permission_key end;
 if tg_op='INSERT' and new.status='pending' then
  for recipient in select user_id from public.user_roles where role='admin' union select user_id from public.platform_admins where active loop
   if public.has_platform_permission_for(recipient,'access.manage') then perform public.notify_users(new.business_id,null,'access_request','Access request: '||label,coalesce(biz,new.business_id)||' — '||new.reason,'/admin?tab=permission_requests',recipient); end if;
  end loop;
 elsif tg_op='UPDATE' and new.status is distinct from old.status and new.status in ('approved','denied') then
  perform public.notify_users(new.business_id,null,'access_request',label||' request '||new.status,coalesce(new.decision_note,''),'/manage/'||new.business_id||'?tab=access',new.requested_by);
 end if;
 return new;
end $$;
create trigger permission_request_notifications after insert or update of status on public.permission_requests for each row execute function public.notify_permission_request();
revoke all on function public.notify_permission_request() from public,anon,authenticated;
create or replace function public.notify_ai_discovery_failure() returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid;
begin
 if new.discovery_status='failed' and (old.discovery_status is distinct from new.discovery_status or old.discovery_error is distinct from new.discovery_error) then
  if new.scope='business' then perform public.notify_users(new.business_id,null,'ai_alert','AI model discovery failed',coalesce(new.discovery_error,''),'/manage/'||new.business_id||'?tab=aiconfig');
  else
   for recipient in select user_id from public.user_roles where role='admin' union select user_id from public.platform_admins where active loop
    if public.has_platform_permission_for(recipient,'ai.manage') then perform public.notify_users(null,null,'ai_alert','AI model discovery failed',coalesce(new.discovery_error,''),'/admin?tab=ai',recipient); end if;
   end loop;
  end if;
 end if;
 return new;
end $$;
create trigger ai_discovery_failure_notifications after update of discovery_status,discovery_error on public.ai_provider_keys for each row execute function public.notify_ai_discovery_failure();
revoke all on function public.notify_ai_discovery_failure() from public,anon,authenticated;