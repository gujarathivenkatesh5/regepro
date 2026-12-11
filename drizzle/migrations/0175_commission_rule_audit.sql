create or replace function public.commission_rule_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs (actor_id, action, details)
  values (auth.uid(), 'commission_rule.' || lower(tg_op),
    jsonb_build_object('old', case when tg_op <> 'INSERT' then to_jsonb(old) end, 'new', case when tg_op <> 'DELETE' then to_jsonb(new) end));
  return coalesce(new, old);
end $$;
create trigger commission_rule_audit after insert or update or delete on public.affiliate_commission_rules
  for each row execute function public.commission_rule_audit();