ALTER TABLE public.staff_members ADD COLUMN IF NOT EXISTS team_member_id uuid;
CREATE INDEX IF NOT EXISTS staff_members_team_member_idx ON public.staff_members (team_member_id);

CREATE OR REPLACE FUNCTION public.sync_team_member_to_staff()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare sid uuid;
begin
  if coalesce(trim(new.name),'') = '' then return new; end if;
  select id into sid from public.staff_members
   where business_id = new.business_id and deleted_at is null
     and (team_member_id = new.id or lower(trim(full_name)) = lower(trim(new.name))
          or (tg_op = 'UPDATE' and lower(trim(full_name)) = lower(trim(old.name))))
   order by (team_member_id = new.id) desc nulls last limit 1;
  begin
    if sid is null then
      insert into public.staff_members (business_id, full_name, job_title, status, team_member_id)
      values (new.business_id, left(trim(new.name),120), left(coalesce(new.role,''),80), 'active', new.id);
    else
      update public.staff_members set team_member_id = new.id,
        full_name = left(trim(new.name),120),
        job_title = case when job_title = '' then left(coalesce(new.role,''),80) else job_title end
       where id = sid;
    end if;
  exception when others then
    raise warning 'team->staff sync skipped for %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
REVOKE EXECUTE ON FUNCTION public.sync_team_member_to_staff() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS business_team_sync_staff ON public.business_team;
CREATE TRIGGER business_team_sync_staff AFTER INSERT OR UPDATE OF name, role ON public.business_team
FOR EACH ROW EXECUTE FUNCTION public.sync_team_member_to_staff();

UPDATE public.business_team SET name = name;