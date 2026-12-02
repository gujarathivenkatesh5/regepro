CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
     and not exists (select 1 from public.account_controls c where c.user_id = _user_id and c.status <> 'active')
$f$;

DO $d$
declare def text;
begin
  select pg_get_functiondef('public.has_feature_for(text,text,uuid)'::regprocedure) into def;
  def := replace(def,
    'if st is null or st in (''suspended'',''archived'') then return false; end if;',
    'if st is null or st in (''suspended'',''archived'') then return false; end if;
   if exists (select 1 from public.businesses b where b.id = _business_id and (b.subscription_status = ''expired'' or (b.paid_until is not null and b.paid_until < now()))) then return false; end if;');
  execute def;

  select pg_get_functiondef('public.org_portfolio(uuid)'::regprocedure) into def;
  def := replace(def,
    'if me is null and not public.has_platform_permission(''businesses.view'') then raise exception ''Not allowed''; end if;',
    'if me is null and not public.has_platform_permission(''businesses.view'') then raise exception ''Not allowed''; end if;
  if not public.has_platform_permission(''businesses.view'') and not exists (select 1 from public.business_groups g where g.id = _group_id and g.status = ''active'') then raise exception ''This organization is suspended''; end if;');
  execute def;
end $d$;