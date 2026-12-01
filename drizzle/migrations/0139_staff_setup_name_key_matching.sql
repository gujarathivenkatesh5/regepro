ALTER TABLE public.staff_members ADD COLUMN IF NOT EXISTS setup_name_key text;

UPDATE public.staff_members s SET setup_name_key = k.key
FROM (
  select s2.id, lower(regexp_replace(trim(t.name),'\s+',' ','g')) key,
         row_number() over (partition by s2.business_id, lower(regexp_replace(trim(t.name),'\s+',' ','g')) order by s2.created_at) rn
  from public.staff_members s2 join public.business_team t on t.id = s2.team_member_id
) k WHERE k.id = s.id AND k.rn = 1;

CREATE UNIQUE INDEX IF NOT EXISTS staff_members_setup_name_key ON public.staff_members (business_id, setup_name_key) WHERE setup_name_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_team_member_to_staff()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
declare sid uuid; k text;
begin
  if coalesce(trim(new.name),'') = '' then return new; end if;
  if exists (select 1 from public.staff_members where team_member_id = new.id) then return new; end if;
  k := lower(regexp_replace(trim(new.name),'\s+',' ','g'));
  begin
    -- 1) staff created from this Setup name before (any later Staff edits kept)
    select id into sid from public.staff_members
     where business_id = new.business_id and setup_name_key = k limit 1;
    -- 2) an unlinked staff record with the same name
    if sid is null then
      select s.id into sid from public.staff_members s
       where s.business_id = new.business_id and s.deleted_at is null and s.setup_name_key is null
         and (s.team_member_id is null or not exists (select 1 from public.business_team t where t.id = s.team_member_id))
         and lower(regexp_replace(trim(s.full_name),'\s+',' ','g')) = k
       order by s.created_at limit 1;
    end if;
    if sid is not null then
      -- link only; never change Staff-owned details
      update public.staff_members set team_member_id = new.id, setup_name_key = k where id = sid;
    else
      insert into public.staff_members (business_id, full_name, job_title, status, team_member_id, setup_name_key)
      values (new.business_id, left(trim(new.name),120), left(coalesce(new.role,''),80), 'active', new.id, k)
      on conflict do nothing;
    end if;
  exception when others then
    raise warning 'team->staff sync skipped for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;