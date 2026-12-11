create table public.affiliate_referral_corrections (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  referral_id uuid references public.platform_referrals(id) on delete set null,
  action text not null check (action in ('assign','reassign','remove','note')),
  previous_code_id uuid, previous_affiliate_id uuid, new_code_id uuid, new_affiliate_id uuid,
  reason text not null check (char_length(reason) between 5 and 500),
  admin_note text not null default '' check (char_length(admin_note) <= 1000),
  pending_rejected int not null default 0,
  settled_kept int not null default 0,
  commissions_created int not null default 0,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.affiliate_referral_corrections enable row level security;
create policy "admins read referral corrections" on public.affiliate_referral_corrections for select to authenticated using (public.has_role(auth.uid(), 'admin'));
create index on public.affiliate_referral_corrections (business_id, created_at desc);

create or replace function public.admin_correct_referral(_business_id text, _action text, _code text, _reason text, _note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.platform_referrals; old_rc public.referral_codes; new_rc public.referral_codes; rej int := 0; kept int := 0; made int := 0; p record; aff public.affiliates; amt int; ins int;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Only Master Admin can correct referrals'; end if;
  if _action not in ('assign','reassign','remove','note') then raise exception 'Unknown action'; end if;
  if char_length(trim(coalesce(_reason,''))) < 5 then raise exception 'Enter a correction reason (at least 5 characters)'; end if;
  if not exists (select 1 from public.businesses where id = _business_id) then raise exception 'Business not found'; end if;
  select * into r from public.platform_referrals where referred_business_id = _business_id for update;
  if found then select * into old_rc from public.referral_codes where id = r.code_id; end if;
  if _action in ('assign','reassign') then
    select * into new_rc from public.referral_codes where upper(code) = upper(trim(coalesce(_code,''))) and affiliate_id is not null;
    if not found then raise exception 'Partner referral code not found'; end if;
    select * into aff from public.affiliates where id = new_rc.affiliate_id;
    if aff.status <> 'approved' then raise exception 'That partner is not approved'; end if;
    if exists (select 1 from public.business_members m where m.business_id = _business_id and m.user_id = aff.user_id) then raise exception 'Self-referral: that partner owns this business'; end if;
    if r.id is not null and r.code_id = new_rc.id then raise exception 'Already credited to that partner'; end if;
  end if;
  if _action = 'assign' and r.id is not null then raise exception 'This business already has a referral — use reassign'; end if;
  if _action in ('reassign','remove') and r.id is null then raise exception 'This business has no referral to change'; end if;

  if _action in ('reassign','remove') then
    -- Unsettled commissions of the old partner are cancelled; approved/paid ones are kept for a manual financial adjustment.
    update public.affiliate_commissions set status = 'rejected', note = left('Referral corrected: ' || trim(_reason), 300), decided_by = auth.uid(), decided_at = now()
      where referral_id = r.id and status = 'pending' and (old_rc.affiliate_id is null or affiliate_id = old_rc.affiliate_id);
    get diagnostics rej = row_count;
    select count(*) into kept from public.affiliate_commissions where referral_id = r.id and status in ('approved','paid');
  end if;
  if _action = 'remove' then
    update public.platform_referrals set status = 'rejected', reason = left('Removed by admin: ' || trim(_reason), 300), decided_at = now() where id = r.id;
  elsif _action = 'reassign' then
    update public.platform_referrals set code_id = new_rc.id, status = case when status = 'rejected' then 'registered' else status end, decided_at = now() where id = r.id;
  elsif _action = 'assign' then
    insert into public.platform_referrals (code_id, referred_business_id, referred_user_id) values (new_rc.id, _business_id, null) returning * into r;
  end if;
  if _action in ('assign','reassign') then
    -- Past paid payments earn the new partner commission under the normal rules; the unique (partner, payment) key blocks duplicates.
    for p in select * from public.subscription_payments where business_id = _business_id and status = 'paid' order by coalesce(paid_at, created_at) loop
      amt := case when aff.commission_type = 'percent' then floor(p.amount_paise * aff.commission_value / 100) else (aff.commission_value * 100)::int end;
      insert into public.affiliate_commissions (affiliate_id, referral_id, payment_id, amount_paise, note) values (aff.id, r.id, p.id, greatest(0, amt), 'Created by referral correction') on conflict do nothing;
      get diagnostics ins = row_count; made := made + ins;
    end loop;
  end if;
  insert into public.affiliate_referral_corrections (business_id, referral_id, action, previous_code_id, previous_affiliate_id, new_code_id, new_affiliate_id, reason, admin_note, pending_rejected, settled_kept, commissions_created)
    values (_business_id, r.id, _action, old_rc.id, old_rc.affiliate_id, new_rc.id, new_rc.affiliate_id, trim(_reason), left(coalesce(_note,''), 1000), rej, kept, made);
  insert into public.audit_logs (action, entity, entity_id, details) values ('referral_correction', 'business', _business_id,
    jsonb_build_object('action', _action, 'from', old_rc.code, 'to', new_rc.code, 'reason', trim(_reason), 'pending_rejected', rej, 'settled_kept', kept, 'commissions_created', made));
  return jsonb_build_object('pending_rejected', rej, 'settled_kept', kept, 'commissions_created', made);
end $$;
revoke all on function public.admin_correct_referral(text,text,text,text,text) from public, anon;
grant execute on function public.admin_correct_referral(text,text,text,text,text) to authenticated;