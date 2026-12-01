CREATE UNIQUE INDEX IF NOT EXISTS staff_members_team_member_key ON public.staff_members (team_member_id) WHERE team_member_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_team_member_to_staff()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
declare sid uuid;
begin
  if coalesce(trim(new.name),'') = '' then return new; end if;
  -- Already linked: Staff owns the record; Setup never overwrites it.
  if exists (select 1 from public.staff_members where team_member_id = new.id) then return new; end if;
  begin
    -- Link an existing unlinked staff record with the same name (no field changes).
    select id into sid from public.staff_members
     where business_id = new.business_id and deleted_at is null and team_member_id is null
       and lower(regexp_replace(trim(full_name),'\s+',' ','g')) = lower(regexp_replace(trim(new.name),'\s+',' ','g'))
     order by created_at limit 1;
    if sid is not null then
      update public.staff_members set team_member_id = new.id where id = sid;
    else
      insert into public.staff_members (business_id, full_name, job_title, status, team_member_id)
      values (new.business_id, left(trim(new.name),120), left(coalesce(new.role,''),80), 'active', new.id)
      on conflict do nothing;
    end if;
  exception when others then
    raise warning 'team->staff sync skipped for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;

DROP TRIGGER IF EXISTS business_team_sync_staff ON public.business_team;
CREATE TRIGGER business_team_sync_staff AFTER INSERT OR UPDATE OF name ON public.business_team
FOR EACH ROW EXECUTE FUNCTION public.sync_team_member_to_staff();

CREATE OR REPLACE FUNCTION public.public_review_staff(_business_id text)
RETURNS TABLE(name text, gender text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  select coalesce(nullif(trim(s.display_name),''), s.full_name)::text,
         coalesce(t.gender,'')::text,
         coalesce(nullif(s.job_title,''), nullif(s.designation,''), t.role, '')::text
  from public.staff_members s
  left join public.business_team t on t.id = s.team_member_id
  where s.business_id = _business_id and public.business_publicly_listed(_business_id)
    and s.deleted_at is null and s.archived_at is null and coalesce(s.status,'active') = 'active'
    and coalesce(trim(s.full_name),'') <> ''
  order by t.position nulls last, s.created_at;
$$;
REVOKE ALL ON FUNCTION public.public_review_staff(text) FROM public;
GRANT EXECUTE ON FUNCTION public.public_review_staff(text) TO anon, authenticated, service_role;