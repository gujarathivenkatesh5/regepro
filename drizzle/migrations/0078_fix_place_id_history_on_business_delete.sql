create or replace function public.place_id_record_after()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r public.place_id_records;
begin
  if tg_op = 'DELETE' then
    -- When the whole business is being deleted its history goes too; writing a new history row would break the delete.
    if exists (select 1 from public.businesses where id = old.business_id) then
      insert into public.place_id_history (record_id, business_id, action, before, actor_id) values (old.id, old.business_id, 'deleted', to_jsonb(old), auth.uid());
    end if;
    return old;
  end if;
  r := new;
  insert into public.place_id_history (record_id, business_id, action, before, after, actor_id)
    values (r.id, r.business_id, lower(tg_op), case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(r), auth.uid());
  if r.is_primary and (tg_op = 'INSERT' or not old.is_primary) then
    update public.place_id_records set is_primary = false
      where business_id = r.business_id and id <> r.id and is_primary
        and coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(r.branch_id, '00000000-0000-0000-0000-000000000000'::uuid);
    if r.branch_id is null then update public.businesses set google_place_id = r.place_id where id = r.business_id and google_place_id is distinct from r.place_id; end if;
  end if;
  return r;
end
$function$;