alter table public.ai_models drop constraint if exists ai_models_test_status_check;
alter table public.ai_models add constraint ai_models_test_status_check check (test_status = any (array['untested','testing','ok','failed','unsupported','unavailable']));

alter table public.subscription_payments drop constraint if exists subscription_payments_plan_id_check;
alter table public.subscription_payments add constraint subscription_payments_plan_id_len check (char_length(plan_id) between 2 and 30);
alter table public.subscription_payments add column if not exists method text;
alter table public.subscription_payments add column if not exists fee_paise integer;
alter table public.subscription_payments add column if not exists tax_paise integer;

create table if not exists public.finance_ledger (
  id uuid primary key default gen_random_uuid(),
  business_id text not null,
  kind text not null check (kind in ('payment','refund')),
  source text not null default 'subscription' check (source in ('subscription')),
  source_id uuid not null,
  external_id text not null unique,
  amount_paise integer not null,
  fee_paise integer not null default 0,
  method text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists finance_ledger_business_idx on public.finance_ledger (business_id, occurred_at desc);
create index if not exists finance_ledger_time_idx on public.finance_ledger (occurred_at desc);
grant select on public.finance_ledger to authenticated;
grant all on public.finance_ledger to service_role;
alter table public.finance_ledger enable row level security;
create policy "ledger read platform" on public.finance_ledger for select to authenticated using (public.has_platform_permission('payments.view'));
create policy "ledger read own business" on public.finance_ledger for select to authenticated using (public.can_manage_business(business_id));

create or replace function public.finance_ledger_immutable() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'Finance ledger entries cannot be changed or deleted'; end $$;
drop trigger if exists finance_ledger_no_change on public.finance_ledger;
create trigger finance_ledger_no_change before update or delete on public.finance_ledger for each row execute function public.finance_ledger_immutable();

create or replace function public.ledger_from_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    insert into public.finance_ledger (business_id, kind, source, source_id, external_id, amount_paise, fee_paise, method, occurred_at)
    values (new.business_id, 'payment', 'subscription', new.id, 'pay:' || coalesce(nullif(new.rzp_payment_id, ''), new.id::text), new.amount_paise, coalesce(new.fee_paise, 0), new.method, coalesce(new.paid_at, now()))
    on conflict (external_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists subscription_payments_ledger on public.subscription_payments;
create trigger subscription_payments_ledger after insert or update of status on public.subscription_payments for each row execute function public.ledger_from_payment();

create or replace function public.ledger_from_refund() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'processed' and (tg_op = 'INSERT' or old.status is distinct from 'processed') then
    insert into public.finance_ledger (business_id, kind, source, source_id, external_id, amount_paise, occurred_at)
    values (new.business_id, 'refund', 'subscription', new.payment_id, 'rfnd:' || coalesce(nullif(new.rzp_refund_id, ''), new.id::text), -new.amount_paise, now())
    on conflict (external_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists payment_refunds_ledger on public.payment_refunds;
create trigger payment_refunds_ledger after insert or update of status on public.payment_refunds for each row execute function public.ledger_from_refund();
revoke execute on function public.ledger_from_payment() from public, anon, authenticated;
revoke execute on function public.ledger_from_refund() from public, anon, authenticated;

insert into public.finance_ledger (business_id, kind, source, source_id, external_id, amount_paise, fee_paise, method, occurred_at)
select business_id, 'payment', 'subscription', id, 'pay:' || coalesce(nullif(rzp_payment_id, ''), id::text), amount_paise, coalesce(fee_paise, 0), method, coalesce(paid_at, created_at)
from public.subscription_payments where status = 'paid'
on conflict (external_id) do nothing;
insert into public.finance_ledger (business_id, kind, source, source_id, external_id, amount_paise, occurred_at)
select business_id, 'refund', 'subscription', payment_id, 'rfnd:' || coalesce(nullif(rzp_refund_id, ''), id::text), -amount_paise, updated_at
from public.payment_refunds where status = 'processed'
on conflict (external_id) do nothing;

select public.apply_view_as_policies('finance_ledger', true);