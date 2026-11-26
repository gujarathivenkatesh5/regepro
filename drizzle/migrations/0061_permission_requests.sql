create table public.permission_requests (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  requested_by uuid not null default auth.uid(),
  requester_email text not null default '' check (char_length(requester_email) <= 320),
  permission_key text not null check (permission_key ~ '^[a-z0-9_.]{2,60}$'),
  reason text not null default '' check (char_length(reason) <= 500),
  requested_days integer check (requested_days is null or requested_days between 1 and 365),
  status text not null default 'pending' check (status in ('pending','approved','denied','cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 300),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index permission_requests_one_pending on public.permission_requests (business_id, permission_key) where status = 'pending';
create index permission_requests_status_idx on public.permission_requests (status, created_at desc);
grant select, insert, update on public.permission_requests to authenticated;
grant all on public.permission_requests to service_role;
alter table public.permission_requests enable row level security;

create policy "permission requests read" on public.permission_requests for select to authenticated
  using (requested_by = auth.uid() or public.can_manage_business(business_id) or public.has_platform_permission('access.manage'));
create policy "permission requests create" on public.permission_requests for insert to authenticated
  with check (requested_by = auth.uid() and public.can_manage_business(business_id) and status = 'pending' and decided_by is null and decided_at is null and expires_at is null);
create policy "permission requests cancel own" on public.permission_requests for update to authenticated
  using (requested_by = auth.uid() and status = 'pending')
  with check (requested_by = auth.uid() and status = 'cancelled' and decided_by is null);
create policy "permission requests decide" on public.permission_requests for update to authenticated
  using (public.has_platform_permission('access.manage'))
  with check (public.has_platform_permission('access.manage'));

create or replace function public.log_permission_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), new.business_id,
    case when tg_op = 'INSERT' then 'permission_request.created' else 'permission_request.' || new.status end,
    jsonb_build_object('key', new.permission_key, 'days', new.requested_days, 'expires_at', new.expires_at, 'request_id', new.id));
  return new;
end $$;
revoke execute on function public.log_permission_request() from public, anon, authenticated;
create trigger permission_requests_audit after insert or update of status on public.permission_requests
  for each row execute function public.log_permission_request();