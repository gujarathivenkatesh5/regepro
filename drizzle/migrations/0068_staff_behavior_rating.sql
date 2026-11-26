alter table public.staff_appreciations add column if not exists staff_behavior smallint check (staff_behavior between 1 and 5);

create or replace function public.my_appreciations(_staff_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_business text; v_view boolean := true; v_names boolean := false; rows jsonb;
begin
  select business_id into v_business from public.staff_members where id = _staff_id and user_id = auth.uid() and status = 'active';
  if not found then return jsonb_build_object('allowed', false, 'rows', '[]'::jsonb); end if;
  select a.staff_can_view, a.staff_see_customer_name into v_view, v_names from public.appreciation_settings a where a.business_id = v_business;
  if not found then v_view := true; v_names := false; end if;
  if not v_view then return jsonb_build_object('allowed', false, 'rows', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'created_at', x.created_at, 'rating', x.rating, 'helpfulness', x.helpfulness,
           'service_quality', x.service_quality, 'staff_behavior', x.staff_behavior,
           'professionalism', x.professionalism, 'communication', x.communication, 'satisfaction', x.satisfaction,
           'message', x.message, 'service_comment', x.service_comment, 'designation', x.designation,
           'customer_name', case when v_names then x.customer_name else '' end) order by x.created_at desc), '[]'::jsonb)
    into rows
    from (select * from public.staff_appreciations
           where staff_id = _staff_id and business_id = v_business and status <> 'hidden'
           order by created_at desc limit 500) x;
  return jsonb_build_object('allowed', true, 'rows', rows);
end $$;
revoke execute on function public.my_appreciations(uuid) from public, anon;
grant execute on function public.my_appreciations(uuid) to authenticated;

create or replace function public.submit_staff_appreciation(
  _code text, _entries jsonb, _customer_name text, _customer_phone text, _customer_email text,
  _contact_consent boolean, _share_consent boolean, _reference text, _ai_polished boolean, _visitor_hash text)
returns text language plpgsql volatile security definer set search_path = public as $$
declare
  prim record; e jsonb; m record; exp_id uuid := gen_random_uuid(); n int := 0; recent int;
  v_enabled boolean := true; v_multi boolean := true; seen uuid[] := '{}'; k text; v_qr uuid;
  v_phone text := btrim(coalesce(_customer_phone, '')); v_email text := btrim(coalesce(_customer_email, ''));
begin
  if _code is null or _code !~ '^[a-f0-9]{12}$' then return 'unavailable'; end if;
  select m2.id, m2.business_id, m2.status, m2.appreciation_enabled, b.account_status into prim
    from public.staff_members m2 join public.businesses b on b.id = m2.business_id
   where m2.appreciation_code = _code;
  if not found or prim.status not in ('active','invited') or not prim.appreciation_enabled or prim.account_status in ('suspended','archived') then
    return 'unavailable';
  end if;
  select q.id into v_qr from public.staff_qr_codes q where q.code = _code and q.staff_id = prim.id and q.status = 'active';
  if v_qr is null then return 'unavailable'; end if;
  select a.enabled, a.allow_multiple into v_enabled, v_multi from public.appreciation_settings a where a.business_id = prim.business_id;
  if not found then v_enabled := true; v_multi := true; end if;
  if not v_enabled then return 'unavailable'; end if;

  if _entries is null or jsonb_typeof(_entries) <> 'array' or jsonb_array_length(_entries) < 1 or jsonb_array_length(_entries) > 5 then return 'invalid'; end if;
  if not v_multi and jsonb_array_length(_entries) > 1 then return 'invalid'; end if;
  if (_entries->0->>'code') is distinct from _code then return 'invalid'; end if;
  if char_length(btrim(coalesce(_entries->0->>'message', ''))) < 5 then return 'invalid'; end if;
  if (v_phone <> '' or v_email <> '') and not coalesce(_contact_consent, false) then return 'invalid'; end if;
  if char_length(coalesce(_customer_name, '')) > 120 or char_length(v_phone) > 30 or char_length(v_email) > 255
     or char_length(coalesce(_reference, '')) > 80 or char_length(coalesce(_visitor_hash, '')) > 128 then
    return 'invalid';
  end if;

  select count(distinct experience_id) into recent from public.staff_appreciations
   where business_id = prim.business_id and visitor_hash = coalesce(_visitor_hash, '') and created_at > now() - interval '10 minutes';
  if recent >= 5 then return 'limited'; end if;
  if exists (select 1 from public.staff_appreciations
              where staff_id = prim.id and visitor_hash = coalesce(_visitor_hash, '')
                and message = btrim(coalesce(_entries->0->>'message', '')) and created_at > now() - interval '24 hours') then
    return 'duplicate';
  end if;

  for e in select value from jsonb_array_elements(_entries) loop
    if jsonb_typeof(e) <> 'object' then return 'invalid'; end if;
    select id, status, appreciation_enabled into m from public.staff_members
     where appreciation_code = e->>'code' and business_id = prim.business_id;
    if not found or m.status not in ('active','invited') or not m.appreciation_enabled or m.id = any(seen) then return 'invalid'; end if;
    seen := seen || m.id;
    if coalesce(e->>'rating', '') !~ '^[1-5]$' then return 'invalid'; end if;
    foreach k in array array['helpfulness','service_quality','staff_behavior','professionalism','communication','satisfaction'] loop
      if (e->>k) is not null and (e->>k) !~ '^[1-5]$' then return 'invalid'; end if;
    end loop;
    if char_length(coalesce(e->>'message', '')) > 2000 or char_length(coalesce(e->>'service_comment', '')) > 1000 then return 'invalid'; end if;
  end loop;

  for e in select value from jsonb_array_elements(_entries) loop
    insert into public.staff_appreciations (
      business_id, staff_id, experience_id, is_primary, branch_id, department_id, staff_name, designation, job_title,
      branch_name, department_name, qr_code, qr_code_id, rating, helpfulness, service_quality, staff_behavior, professionalism, communication, satisfaction,
      message, service_comment, service_reference, customer_name, customer_phone, customer_email,
      contact_consent, share_consent, ai_polished, visitor_hash)
    select sm.business_id, sm.id, exp_id, n = 0, sm.branch_id, sm.department_id,
      coalesce(nullif(sm.display_name, ''), sm.full_name), coalesce(nullif(sm.designation, ''), sm.job_title), sm.job_title,
      coalesce(br.name, ''), coalesce(d.name, ''), case when n = 0 then _code else '' end, case when n = 0 then v_qr else null end,
      (e->>'rating')::smallint, (e->>'helpfulness')::smallint, (e->>'service_quality')::smallint, (e->>'staff_behavior')::smallint, (e->>'professionalism')::smallint,
      (e->>'communication')::smallint, (e->>'satisfaction')::smallint,
      btrim(coalesce(e->>'message', '')), btrim(coalesce(e->>'service_comment', '')), btrim(coalesce(_reference, '')),
      btrim(coalesce(_customer_name, '')),
      case when coalesce(_contact_consent, false) then v_phone else '' end,
      case when coalesce(_contact_consent, false) then v_email else '' end,
      coalesce(_contact_consent, false) and (v_phone <> '' or v_email <> ''),
      coalesce(_share_consent, false), coalesce(_ai_polished, false), coalesce(_visitor_hash, '')
    from public.staff_members sm
    left join public.branches br on br.id = sm.branch_id
    left join public.departments d on d.id = sm.department_id
    where sm.appreciation_code = e->>'code' and sm.business_id = prim.business_id;
    n := n + 1;
  end loop;
  return 'ok';
end $$;
revoke execute on function public.submit_staff_appreciation(text, jsonb, text, text, text, boolean, boolean, text, boolean, text) from public;
grant execute on function public.submit_staff_appreciation(text, jsonb, text, text, text, boolean, boolean, text, boolean, text) to anon, authenticated;