create or replace function public.platform_permission_ok(_perm text)
returns boolean language sql immutable set search_path = public as $$
  select _perm in ('businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
    'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage',
    'viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access')
$$;

create or replace function public.my_platform_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)
  when public.has_role(auth.uid(), 'admin') then jsonb_build_object('master', true, 'role', 'Main admin', 'role_key', 'master',
    'permissions', to_jsonb(array['businesses.view','businesses.manage','activity.view','payments.view','payments.manage',
      'support.view','security.manage','templates.manage','ai.manage','smart_connect.manage','viewas.start','viewas.assist','admins.manage',
      'access.manage','growth.manage','accounts.manage','accounts.access']))
  else coalesce((select jsonb_build_object('master', false, 'role', r.name, 'role_key', r.key, 'permissions', to_jsonb(r.permissions))
    from public.platform_admins a join public.platform_admin_roles r on r.id = a.role_id
    where a.user_id = auth.uid() and a.active and r.active),
    jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)) end
$$;
revoke execute on function public.my_platform_access() from public, anon;
grant execute on function public.my_platform_access() to authenticated;