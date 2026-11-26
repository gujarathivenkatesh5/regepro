create or replace function public.admin_global_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; util jsonb; storage_bytes bigint := null;
begin
  if not public.has_platform_permission('businesses.view') then raise exception 'Not allowed'; end if;
  util := jsonb_build_object(
    'review_qr_codes', (select count(distinct business_id) from public.review_qr_codes),
    'smart_codes', (select count(distinct business_id) from public.smart_codes),
    'landing_pages', (select count(distinct business_id) from public.landing_pages),
    'staff_members', (select count(distinct business_id) from public.staff_members),
    'customers', (select count(distinct business_id) from public.customers),
    'review_drafts', (select count(distinct business_id) from public.review_drafts),
    'invoices', (select count(distinct business_id) from public.invoices),
    'appointments', (select count(distinct business_id) from public.appointments),
    'products', (select count(distinct business_id) from public.products),
    'leads', (select count(distinct business_id) from public.leads)
  );
  begin
    select sum(coalesce((metadata->>'size')::bigint, 0)) into storage_bytes from storage.objects;
  exception when others then storage_bytes := null;
  end;
  select jsonb_build_object(
    'people', (select coalesce(jsonb_object_agg(account_type, c), '{}'::jsonb) from (select account_type, count(*) c from public.admin_people() group by 1) x),
    'people_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from public.admin_people() group by 1) x),
    'people_total', (select count(*) from auth.users),
    'businesses', (select count(*) from public.businesses where deleted_at is null),
    'businesses_active', (select count(*) from public.businesses where deleted_at is null and account_status = 'active'),
    'businesses_suspended', (select count(*) from public.businesses where deleted_at is null and account_status = 'suspended'),
    'businesses_inactive', (select count(*) from public.businesses where deleted_at is null and account_status not in ('active','suspended')),
    'agencies', (select count(*) from public.business_groups where kind = 'agency' and deleted_at is null),
    'enterprises', (select count(*) from public.business_groups where kind = 'enterprise' and deleted_at is null),
    'orgs_suspended', (select count(*) from public.business_groups where kind in ('agency','enterprise') and deleted_at is null and status = 'suspended'),
    'employees', (select count(*) from public.staff_members where deleted_at is null),
    'org_members', (select count(*) from public.organization_members where status = 'active'),
    'subs_active', (select count(*) from public.businesses where deleted_at is null and subscription_status = 'active' and (paid_until is null or paid_until >= current_date)),
    'subs_trial', (select count(*) from public.businesses where deleted_at is null and subscription_status = 'demo'),
    'subs_expired', (select count(*) from public.businesses where deleted_at is null and (subscription_status in ('expired','inactive') or (subscription_status = 'active' and paid_until < current_date))),
    'revenue_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid'),
    'revenue_30d_paise', (select coalesce(sum(amount_paise - coalesce(refunded_paise, 0)), 0) from public.subscription_payments where status = 'paid' and paid_at > now() - interval '30 days'),
    'top_revenue', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select business_id, max(business_name) as name, sum(amount_paise - coalesce(refunded_paise, 0)) as paise
        from public.subscription_payments where status = 'paid' group by business_id order by 3 desc limit 5) x),
    'ai_calls_30d', (select count(*) from public.ai_call_logs where created_at > now() - interval '30 days' and not coalesce(is_test, false)),
    'ai_cost_30d', (select coalesce(sum(est_cost), 0) from public.ai_call_logs where created_at > now() - interval '30 days'),
    'utilization', util,
    'storage_bytes', storage_bytes,
    'admin_access_open', (select count(*) from public.admin_access_sessions where ended_at is null and expires_at > now()),
    'recent_registrations', (select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
        (select 'business' as kind, name, created_at as at from public.businesses order by created_at desc limit 8)
        union all (select kind, name, created_at from public.business_groups where kind in ('agency','enterprise') order by created_at desc limit 8)
        union all (select 'person', coalesce(email, ''), created_at from auth.users order by created_at desc limit 8)
        order by at desc limit 10) x),
    'recent_admin', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
        select l.action, l.created_at, l.business_id, coalesce(u.email, '') as actor
        from public.audit_logs l left join auth.users u on u.id = l.actor_id
        where l.actor_id in (select user_id from public.user_roles where role = 'admin' union select user_id from public.platform_admins where active)
        order by l.created_at desc limit 10) x)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_global_overview() from public, anon;
grant execute on function public.admin_global_overview() to authenticated;

drop policy if exists "id settings read" on public.id_settings;
create policy "id settings admin read" on public.id_settings for select to authenticated
  using (public.has_role(auth.uid(), 'admin') or public.has_platform_permission('businesses.view'));

drop policy if exists "permission catalogue read" on public.access_permissions;
create policy "permission catalogue read for admins and organizations" on public.access_permissions for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or public.has_platform_permission('access.manage')
    or exists (select 1 from public.organization_members m where m.user_id = auth.uid() and m.status = 'active')
    or exists (select 1 from public.business_groups g where g.owner_user_id = auth.uid() and g.deleted_at is null)
  );