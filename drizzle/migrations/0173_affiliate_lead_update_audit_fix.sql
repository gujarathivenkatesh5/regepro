create or replace function public.update_affiliate_lead(_id uuid, _status text, _admin_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_platform_permission('growth.manage') then raise exception 'Not allowed'; end if;
  if _status not in ('new','contacted','demo_scheduled','interested','registered','converted','rejected') then raise exception 'Unknown status'; end if;
  update public.affiliate_leads set status = _status, admin_note = left(coalesce(_admin_note,''),1000), updated_at = now() where id = _id;
  if not found then raise exception 'Lead not found'; end if;
  insert into public.audit_logs (actor_id, action, details)
  values (auth.uid(), 'affiliate_lead.update', jsonb_build_object('lead_id', _id, 'status', _status));
end $$;