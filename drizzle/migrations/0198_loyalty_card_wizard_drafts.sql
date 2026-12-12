alter table public.loyalty_programs add column if not exists card_type text not null default 'stamp';
alter table public.loyalty_programs add constraint loyalty_programs_card_type_check
  check (card_type in ('stamp','points','prepaid','membership','visit_pack','coupon','gift','rewards'));

create table public.loyalty_program_drafts (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  card_type text not null check (card_type in ('stamp','points','prepaid','membership','visit_pack','coupon','gift','rewards')),
  step int not null default 0 check (step between 0 and 20),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 16000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index loyalty_program_drafts_business_idx on public.loyalty_program_drafts (business_id, updated_at desc);
grant select, insert, update, delete on public.loyalty_program_drafts to authenticated;
grant all on public.loyalty_program_drafts to service_role;
alter table public.loyalty_program_drafts enable row level security;
create policy "loyalty_program_drafts read" on public.loyalty_program_drafts for select to authenticated
  using (public.has_business_permission(business_id, 'loyalty.manage', null));
create policy "loyalty_program_drafts insert" on public.loyalty_program_drafts for insert to authenticated
  with check (public.has_business_permission(business_id, 'loyalty.manage', null));
create policy "loyalty_program_drafts update" on public.loyalty_program_drafts for update to authenticated
  using (public.has_business_permission(business_id, 'loyalty.manage', null))
  with check (public.has_business_permission(business_id, 'loyalty.manage', null));
create policy "loyalty_program_drafts delete" on public.loyalty_program_drafts for delete to authenticated
  using (public.has_business_permission(business_id, 'loyalty.manage', null));
create trigger loyalty_program_drafts_touch before update on public.loyalty_program_drafts
  for each row execute function public.touch_updated_at();

-- Publish a stamp-card draft: create the programme and remove the draft together.
-- SECURITY INVOKER so the caller's RLS and the loyalty limit triggers apply exactly as for a manual save.
create or replace function public.publish_loyalty_draft(_draft_id uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare d public.loyalty_program_drafts; v jsonb; new_id uuid;
begin
  select * into d from public.loyalty_program_drafts where id = _draft_id for update;
  if d.id is null then raise exception 'draft_not_found'; end if;
  if d.card_type <> 'stamp' then raise exception 'card_type_unavailable'; end if;
  v := d.data;
  insert into public.loyalty_programs (business_id, card_type, name, reward, description, stamps_required, cooldown_minutes, color, active,
    referral_enabled, referrer_bonus_stamps, friend_bonus_stamps, referral_monthly_limit)
  values (d.business_id, 'stamp', btrim(coalesce(v->>'name', '')), btrim(coalesce(v->>'reward', '')), btrim(coalesce(v->>'terms', '')),
    coalesce((v->>'stamps_required')::int, 10), coalesce((v->>'cooldown_minutes')::int, 60), coalesce(v->>'color', '#5574FF'), true,
    coalesce((v->>'referral_enabled')::boolean, false), coalesce((v->>'referrer_bonus_stamps')::int, 1),
    coalesce((v->>'friend_bonus_stamps')::int, 1), coalesce((v->>'referral_monthly_limit')::int, 10))
  returning id into new_id;
  delete from public.loyalty_program_drafts where id = d.id;
  return new_id;
end $$;
revoke all on function public.publish_loyalty_draft(uuid) from public, anon;
grant execute on function public.publish_loyalty_draft(uuid) to authenticated, service_role;