
alter table public.quotations
  add column if not exists share_token text unique default encode(gen_random_bytes(16), 'hex'),
  add column if not exists discount_type text not null default 'amount' check (discount_type in ('amount','percent')),
  add column if not exists discount_value numeric(14,2) not null default 0 check (discount_value >= 0),
  add column if not exists viewed_at timestamptz,
  add column if not exists decided_at timestamptz,
  add column if not exists decided_name text not null default '',
  add column if not exists decided_comment text not null default '',
  add column if not exists invoice_id uuid;
update public.quotations set share_token = encode(gen_random_bytes(16), 'hex') where share_token is null;
update public.quotations set discount_value = discount where discount_value = 0 and discount > 0;

alter table public.invoices add column if not exists quotation_id uuid unique references public.quotations(id) on delete set null;

create table public.quote_events (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  event text not null,
  actor text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index quote_events_q_idx on public.quote_events (quotation_id, created_at);
grant select on public.quote_events to authenticated;
grant all on public.quote_events to service_role;
alter table public.quote_events enable row level security;
create policy "quote events visible with quote" on public.quote_events for select to authenticated
  using (exists (select 1 from public.quotations q where q.id = quotation_id));
select public.apply_view_as_policies('quote_events', true);

create or replace function public.quotations_calc() returns trigger
language plpgsql security definer set search_path = public as $$
declare it jsonb; q numeric; p numeric; t numeric; line numeric; sub numeric := 0; tax_raw numeric := 0; clean jsonb := '[]'::jsonb; biz text; pid text;
begin
  if jsonb_array_length(new.items) > 100 then raise exception 'A quotation can have at most 100 items'; end if;
  for it in select * from jsonb_array_elements(new.items) loop
    if jsonb_typeof(it) <> 'object' or coalesce(btrim(it->>'name'), '') = '' then raise exception 'Every item needs a name'; end if;
    begin
      q := coalesce((it->>'qty')::numeric, 1); p := coalesce((it->>'price')::numeric, 0); t := coalesce((it->>'tax')::numeric, 0);
    exception when others then raise exception 'Item quantity, price and tax must be numbers'; end;
    if q <= 0 or q > 100000 then raise exception 'Item quantity must be between 0 and 100000'; end if;
    if p < 0 or p >= 10000000000 then raise exception 'Item price is out of range'; end if;
    if t < 0 or t > 100 then raise exception 'Item tax must be between 0 and 100 percent'; end if;
    pid := it->>'product_id';
    if pid is not null and (pid !~ '^[0-9a-f-]{36}$' or not exists (select 1 from public.products where id = pid::uuid and business_id = new.business_id)) then pid := null; end if;
    line := round(q * p, 2);
    sub := sub + line;
    tax_raw := tax_raw + line * t / 100;
    clean := clean || jsonb_build_object('name', left(btrim(it->>'name'), 160), 'description', left(coalesce(it->>'description', ''), 300),
      'qty', q, 'price', p, 'tax', t, 'unit', left(coalesce(it->>'unit', ''), 20), 'product_id', pid);
  end loop;
  if new.discount_type = 'percent' then
    if new.discount_value > 100 then raise exception 'Discount percentage cannot be more than 100'; end if;
    new.discount := round(sub * new.discount_value / 100, 2);
  else
    new.discount_value := new.discount;
  end if;
  if new.discount > sub then raise exception 'Discount cannot be more than the subtotal'; end if;
  new.items := clean;
  new.subtotal := sub;
  new.tax_total := case when sub > 0 then round(tax_raw * (sub - new.discount) / sub, 2) else 0 end;
  new.total := sub - new.discount + new.tax_total;
  if new.customer_id is not null then
    select business_id into biz from public.customers where id = new.customer_id;
    if biz is distinct from new.business_id then raise exception 'Customer belongs to another business'; end if;
  end if;
  if new.lead_id is not null then
    select business_id into biz from public.leads where id = new.lead_id;
    if biz is distinct from new.business_id then raise exception 'Lead belongs to another business'; end if;
  end if;
  if tg_op = 'INSERT' then
    new.number := 'Q-' || extract(year from now())::int || '-' ||
      lpad(public.next_crm_number(new.business_id, 'quotation', extract(year from now())::int)::text, 4, '0');
  else
    new.number := old.number;
    new.share_token := old.share_token;
  end if;
  return new;
end $$;

create or replace function public.quote_events_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.quote_events (quotation_id, business_id, event, actor) values (new.id, new.business_id, 'created', coalesce(auth.uid()::text, ''));
  elsif old.status is distinct from new.status then
    insert into public.quote_events (quotation_id, business_id, event, actor, details)
      values (new.id, new.business_id, 'status.' || new.status, coalesce(auth.uid()::text, case when new.decided_name <> '' then 'customer: ' || new.decided_name else 'system' end),
        jsonb_build_object('from', old.status, 'comment', nullif(new.decided_comment, '')));
  end if;
  return null;
end $$;
create trigger quotations_events after insert or update of status on public.quotations for each row execute function public.quote_events_log();

create or replace function public.expire_quotations(_business_id text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (public.can_manage_business(_business_id) or public.is_business_staff(_business_id)) then return 0; end if;
  update public.quotations set status = 'expired', updated_at = now()
    where business_id = _business_id and status in ('draft','sent') and valid_until is not null and valid_until < current_date;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.expire_quotations(text) to authenticated;

create or replace function public.quote_public(_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.quotations; b public.businesses;
begin
  if _token !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into q from public.quotations where share_token = _token;
  if not found or q.status = 'draft' then return null; end if;
  if q.status = 'sent' and q.valid_until is not null and q.valid_until < current_date then
    update public.quotations set status = 'expired', updated_at = now() where id = q.id;
    q.status := 'expired';
  end if;
  if q.viewed_at is null then
    update public.quotations set viewed_at = now() where id = q.id;
    insert into public.quote_events (quotation_id, business_id, event, actor) values (q.id, q.business_id, 'viewed', 'customer');
  end if;
  select * into b from public.businesses where id = q.business_id;
  if b.account_status in ('suspended','archived') or b.deleted_at is not null then return null; end if;
  return jsonb_build_object('number', q.number, 'title', q.title, 'items', q.items, 'subtotal', q.subtotal, 'discount', q.discount,
    'tax_total', q.tax_total, 'total', q.total, 'currency', q.currency, 'status', q.status, 'valid_until', q.valid_until,
    'notes', q.notes, 'terms', q.terms, 'created_at', q.created_at, 'decided_at', q.decided_at,
    'business', jsonb_build_object('name', b.name, 'phone', b.phone, 'email', b.contact_email, 'address', b.address, 'logo_url', b.logo_url));
end $$;
grant execute on function public.quote_public(text) to anon, authenticated;

create or replace function public.decide_quote(_token text, _accept boolean, _name text, _comment text) returns text
language plpgsql security definer set search_path = public as $$
declare q public.quotations;
begin
  if _token !~ '^[0-9a-f]{32}$' then raise exception 'Quote not found'; end if;
  if coalesce(btrim(_name), '') = '' or char_length(_name) > 120 then raise exception 'Please enter your name'; end if;
  select * into q from public.quotations where share_token = _token for update;
  if not found or q.status = 'draft' then raise exception 'Quote not found'; end if;
  if q.status <> 'sent' then raise exception 'This quote can no longer be answered (it is %).', q.status; end if;
  if q.valid_until is not null and q.valid_until < current_date then
    update public.quotations set status = 'expired', updated_at = now() where id = q.id;
    raise exception 'This quote has expired. Please ask the business for a new one.';
  end if;
  update public.quotations set status = case when _accept then 'accepted' else 'rejected' end, decided_at = now(),
    decided_name = left(btrim(_name), 120), decided_comment = left(coalesce(_comment, ''), 1000), updated_at = now() where id = q.id;
  return case when _accept then 'accepted' else 'rejected' end;
end $$;
grant execute on function public.decide_quote(text, boolean, text, text) to anon, authenticated;

create or replace function public.convert_quote_to_invoice(_quote uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q public.quotations; cname text := ''; inv uuid;
begin
  select * into q from public.quotations where id = _quote for update;
  if not found or not public.can_manage_business(q.business_id) then raise exception 'Quote not found'; end if;
  if not public.has_feature(q.business_id, 'finance') then raise exception 'Invoices are not included in the current plan.'; end if;
  if q.status <> 'accepted' then raise exception 'Only accepted quotes can become invoices'; end if;
  if q.invoice_id is not null then return q.invoice_id; end if;
  if q.customer_id is not null then select coalesce(name, '') into cname from public.customers where id = q.customer_id; end if;
  insert into public.invoices (business_id, customer_id, customer_name, branch_id, items, discount, currency, notes, terms, quotation_id, due_date)
  values (q.business_id, q.customer_id, cname, q.branch_id,
    coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'description', i->>'description', 'qty', (i->>'qty')::numeric,
      'price', (i->>'price')::numeric, 'tax', (i->>'tax')::numeric, 'product_id', i->>'product_id', 'hsn', '')) from jsonb_array_elements(q.items) i), '[]'::jsonb),
    q.discount, q.currency, q.notes, q.terms, q.id, current_date + 15)
  returning id into inv;
  update public.quotations set invoice_id = inv, updated_at = now() where id = q.id;
  insert into public.quote_events (quotation_id, business_id, event, actor, details) values (q.id, q.business_id, 'converted', coalesce(auth.uid()::text, ''), jsonb_build_object('invoice_id', inv));
  return inv;
end $$;
grant execute on function public.convert_quote_to_invoice(uuid) to authenticated;
