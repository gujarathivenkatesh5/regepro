
alter table public.ai_platform_settings
  add column if not exists platform_fallback_enabled boolean not null default true,
  add column if not exists fallback_provider_id uuid references public.ai_providers(id) on delete set null,
  add column if not exists fallback_model text;

alter table public.ai_call_logs
  add column if not exists source text check (source is null or source in ('byok','platform','builtin')),
  add column if not exists fallback_reason text,
  add column if not exists request_id text;
create index if not exists ai_call_logs_biz_time_idx on public.ai_call_logs (business_id, created_at desc);

alter table public.ai_models
  add column if not exists test_status text not null default 'untested' check (test_status in ('untested','ok','failed','unsupported')),
  add column if not exists test_error text,
  add column if not exists tested_key_id uuid;
update public.ai_models set test_status = case when test_ok then 'ok' else 'failed' end where test_ok is not null and test_status = 'untested';

create table public.ai_idempotency (
  request_key text primary key check (char_length(request_key) between 16 and 128),
  business_id text,
  feature text not null default '',
  status text not null default 'running' check (status in ('running','done')),
  result text,
  created_at timestamptz not null default now()
);
create index ai_idempotency_time_idx on public.ai_idempotency (created_at);
grant all on public.ai_idempotency to service_role;
alter table public.ai_idempotency enable row level security;

create table public.razorpay_webhook_events (
  id text primary key check (char_length(id) between 4 and 100),
  event text not null default '',
  order_id text,
  payment_id text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text not null default ''
);
create index rzp_webhook_events_time_idx on public.razorpay_webhook_events (received_at desc);
grant select on public.razorpay_webhook_events to authenticated;
grant all on public.razorpay_webhook_events to service_role;
alter table public.razorpay_webhook_events enable row level security;
create policy "webhook events admin read" on public.razorpay_webhook_events for select to authenticated using (public.has_platform_permission('payments.view'));

alter table public.subscription_payments add column if not exists refunded_paise int not null default 0 check (refunded_paise >= 0);

create table public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.subscription_payments(id) on delete cascade,
  business_id text not null,
  rzp_payment_id text not null,
  rzp_refund_id text unique,
  amount_paise int not null check (amount_paise >= 100),
  status text not null default 'requested' check (status in ('requested','pending','processed','failed')),
  reason text not null default '' check (char_length(reason) <= 300),
  error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_refunds_payment_idx on public.payment_refunds (payment_id);
grant select on public.payment_refunds to authenticated;
grant all on public.payment_refunds to service_role;
alter table public.payment_refunds enable row level security;
create policy "refunds admin read" on public.payment_refunds for select to authenticated using (public.has_platform_permission('payments.view'));

create or replace function public.quote_public(_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.quotations; b public.businesses;
begin
  if _token !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into q from public.quotations where share_token = _token;
  if not found or q.status = 'draft' then return null; end if;
  select * into b from public.businesses where id = q.business_id;
  if b.account_status in ('suspended','archived') or b.deleted_at is not null then return null; end if;
  if q.status = 'sent' and q.valid_until is not null and q.valid_until < current_date then
    update public.quotations set status = 'expired', updated_at = now() where id = q.id;
    q.status := 'expired';
  end if;
  if q.viewed_at is null then
    update public.quotations set viewed_at = now() where id = q.id;
    insert into public.quote_events (quotation_id, business_id, event, actor) values (q.id, q.business_id, 'viewed', 'customer');
  end if;
  return jsonb_build_object('number', q.number, 'title', q.title, 'items', q.items, 'subtotal', q.subtotal, 'discount', q.discount,
    'tax_total', q.tax_total, 'total', q.total, 'currency', q.currency, 'status', q.status, 'valid_until', q.valid_until,
    'notes', q.notes, 'terms', q.terms, 'created_at', q.created_at, 'decided_at', q.decided_at,
    'business', jsonb_build_object('name', b.name, 'phone', b.phone, 'email', b.business_email, 'address', b.address, 'logo_url', b.logo_url));
end $$;
