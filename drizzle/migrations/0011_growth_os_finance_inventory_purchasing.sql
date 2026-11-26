
-- Shared line-item maths: {product_id?, name, hsn?, qty, price, tax}
create or replace function public.calc_line_items(_items jsonb, out items jsonb, out subtotal numeric, out tax numeric)
language plpgsql immutable set search_path = public as $$
declare it jsonb; q numeric; p numeric; t numeric; line numeric;
begin
  items := '[]'::jsonb; subtotal := 0; tax := 0;
  if jsonb_typeof(_items) <> 'array' then raise exception 'Items must be a list'; end if;
  if jsonb_array_length(_items) > 200 then raise exception 'At most 200 items'; end if;
  for it in select * from jsonb_array_elements(_items) loop
    if jsonb_typeof(it) <> 'object' or coalesce(btrim(it->>'name'), '') = '' then raise exception 'Every item needs a name'; end if;
    begin
      q := coalesce((it->>'qty')::numeric, 1); p := coalesce((it->>'price')::numeric, 0); t := coalesce((it->>'tax')::numeric, 0);
    exception when others then raise exception 'Item quantity, price and tax must be numbers'; end;
    if q <= 0 or q > 1000000 then raise exception 'Item quantity must be more than 0'; end if;
    if p < 0 or p >= 10000000000 then raise exception 'Item price is out of range'; end if;
    if t < 0 or t > 100 then raise exception 'Item tax must be between 0 and 100 percent'; end if;
    line := round(q * p, 2);
    subtotal := subtotal + line;
    tax := tax + line * t / 100;
    items := items || jsonb_strip_nulls(jsonb_build_object('product_id', nullif(it->>'product_id', ''), 'name', left(btrim(it->>'name'), 160),
      'hsn', nullif(left(coalesce(it->>'hsn', ''), 20), ''), 'qty', q, 'price', p, 'tax', t, 'amount', line));
  end loop;
  tax := round(tax, 2);
end $$;

-- ===== Products, warehouses, stock =====
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  sku text not null default '' check (char_length(sku) <= 60),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null default 'product' check (kind in ('product','service')),
  category text not null default '' check (char_length(category) <= 80),
  description text not null default '' check (char_length(description) <= 2000),
  unit text not null default 'pcs' check (char_length(unit) <= 20),
  hsn text not null default '' check (char_length(hsn) <= 20),
  price numeric not null default 0 check (price >= 0),
  cost numeric not null default 0 check (cost >= 0),
  tax_rate numeric not null default 18 check (tax_rate between 0 and 100),
  track_stock boolean not null default false,
  stock_qty numeric not null default 0,
  reorder_level numeric not null default 0 check (reorder_level >= 0),
  barcode text not null default '' check (char_length(barcode) <= 60),
  variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  image_url text not null default '' check (char_length(image_url) <= 400000),
  show_in_shop boolean not null default false,
  active boolean not null default true,
  custom jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('products', 'inventory.view', 'inventory.manage');
create unique index products_sku_key on public.products(business_id, lower(sku)) where sku <> '';
create policy "products read for sales staff" on public.products for select to authenticated
  using (public.has_any_business_permission(business_id, array['finance.view','finance.manage','bookings.manage','shop.manage','purchasing.manage','crm.manage','crm.own']));

create or replace function public.products_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.stock_sync', true), '') <> '1' then new.stock_qty := 0; end if;
  elsif new.stock_qty is distinct from old.stock_qty and coalesce(current_setting('app.stock_sync', true), '') <> '1' then
    new.stock_qty := old.stock_qty;
  end if;
  return new;
end $$;
create trigger products_guard before insert or update on public.products for each row execute function public.products_guard();

create table public.product_branch_prices (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  price numeric not null check (price >= 0),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (product_id, branch_id)
);
select public.setup_module_table('product_branch_prices', 'inventory.view', 'inventory.manage');

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  branch_id uuid references public.branches(id) on delete set null,
  address text not null default '' check (char_length(address) <= 300),
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('warehouses', 'inventory.view', 'inventory.manage');

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  qty numeric not null check (qty <> 0 and abs(qty) <= 10000000),
  kind text not null check (kind in ('in','out','adjust','transfer_in','transfer_out','sale','purchase','return','opening')),
  unit_cost numeric check (unit_cost is null or unit_cost >= 0),
  batch text not null default '' check (char_length(batch) <= 60),
  expiry_date date,
  reference text not null default '' check (char_length(reference) <= 120),
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index stock_movements_business_idx on public.stock_movements(business_id);
create index stock_movements_product_idx on public.stock_movements(product_id, created_at desc);
grant select, insert on public.stock_movements to authenticated;
grant all on public.stock_movements to service_role;
alter table public.stock_movements enable row level security;
create policy "stock read" on public.stock_movements for select to authenticated using (public.has_any_business_permission(business_id, array['inventory.view','inventory.manage']));
create policy "stock add" on public.stock_movements for insert to authenticated with check (public.has_business_permission(business_id, 'inventory.manage') and kind in ('in','out','adjust','opening'));
create trigger stock_movements_audit after insert on public.stock_movements for each row execute function public.log_module_change();

create or replace function public.stock_movement_apply() returns trigger language plpgsql security definer set search_path = public as $$
declare p public.products; before_qty numeric;
begin
  select * into p from public.products where id = new.product_id for update;
  if p.business_id <> new.business_id then raise exception 'Product belongs to another business'; end if;
  before_qty := p.stock_qty;
  perform set_config('app.stock_sync', '1', true);
  update public.products set stock_qty = stock_qty + new.qty where id = new.product_id;
  perform set_config('app.stock_sync', '', true);
  if p.reorder_level > 0 and before_qty >= p.reorder_level and before_qty + new.qty < p.reorder_level then
    perform public.notify_users(new.business_id, array['inventory.manage'], 'stock', 'Low stock: ' || p.name, 'Only ' || (before_qty + new.qty) || ' ' || p.unit || ' left', '/manage/' || new.business_id || '?tab=inventory');
  end if;
  return new;
end $$;
create trigger stock_movement_apply after insert on public.stock_movements for each row execute function public.stock_movement_apply();

create or replace function public.transfer_stock(_product uuid, _from uuid, _to uuid, _qty numeric, _note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare biz text;
begin
  select business_id into biz from public.products where id = _product;
  if biz is null or not public.has_business_permission(biz, 'inventory.manage') then raise exception 'You cannot move stock here'; end if;
  if _from = _to then raise exception 'Choose two different warehouses'; end if;
  if _qty is null or _qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  if not exists (select 1 from public.warehouses where id = _from and business_id = biz) or not exists (select 1 from public.warehouses where id = _to and business_id = biz) then raise exception 'Unknown warehouse'; end if;
  insert into public.stock_movements (business_id, product_id, warehouse_id, qty, kind, note) values (biz, _product, _from, -_qty, 'transfer_out', left(coalesce(_note, ''), 500));
  insert into public.stock_movements (business_id, product_id, warehouse_id, qty, kind, note) values (biz, _product, _to, _qty, 'transfer_in', left(coalesce(_note, ''), 500));
end $$;
grant execute on function public.transfer_stock(uuid, uuid, uuid, numeric, text) to authenticated;

create view public.stock_levels with (security_invoker = true) as
  select business_id, product_id, warehouse_id, sum(qty) as qty from public.stock_movements group by business_id, product_id, warehouse_id;
grant select on public.stock_levels to authenticated;

-- Shared: move tracked products for a document (sign -1 takes out, +1 puts back)
create or replace function public.stock_for_items(_business_id text, _items jsonb, _warehouse uuid, _sign int, _kind text, _ref text)
returns void language plpgsql security definer set search_path = public as $$
declare it jsonb;
begin
  for it in select * from jsonb_array_elements(_items) loop
    if it ? 'product_id' and exists (select 1 from public.products where id = (it->>'product_id')::uuid and business_id = _business_id and track_stock) then
      insert into public.stock_movements (business_id, product_id, warehouse_id, qty, kind, reference)
      values (_business_id, (it->>'product_id')::uuid, _warehouse, _sign * (it->>'qty')::numeric, _kind, left(_ref, 120));
    end if;
  end loop;
end $$;
revoke execute on function public.stock_for_items(text, jsonb, uuid, int, text, text) from public, anon, authenticated;

-- ===== Suppliers & purchase orders =====
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  contact_person text not null default '' check (char_length(contact_person) <= 120),
  phone text not null default '' check (char_length(phone) <= 30),
  email text not null default '' check (char_length(email) <= 200),
  gstin text not null default '' check (char_length(gstin) <= 20),
  address text not null default '' check (char_length(address) <= 400),
  payment_terms text not null default '' check (char_length(payment_terms) <= 120),
  notes text not null default '' check (char_length(notes) <= 1000),
  active boolean not null default true,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('suppliers', 'inventory.view', 'purchasing.manage');

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  supplier_id uuid references public.suppliers(id) on delete set null,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  branch_id uuid references public.branches(id) on delete set null,
  items jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0, tax_total numeric not null default 0, total numeric not null default 0,
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','ordered','received','cancelled')),
  expected_date date, received_at timestamptz,
  bill_number text not null default '' check (char_length(bill_number) <= 60),
  bill_date date,
  amount_paid numeric not null default 0 check (amount_paid >= 0),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, number)
);
select public.setup_module_table('purchase_orders', 'inventory.view', 'purchasing.manage', 'purchase_order', 'PO');
create policy "purchase_orders finance read" on public.purchase_orders for select to authenticated using (public.has_any_business_permission(business_id, array['finance.view','finance.manage']));

create or replace function public.purchase_orders_calc() returns trigger language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if tg_op = 'UPDATE' and old.status in ('ordered','received','cancelled') and (new.items is distinct from old.items) then
    raise exception 'Items cannot change after the order is placed';
  end if;
  c := public.calc_line_items(new.items);
  new.items := c.items; new.subtotal := c.subtotal; new.tax_total := c.tax; new.total := c.subtotal + c.tax;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'approved' and coalesce(current_setting('app.approval_apply', true), '') <> '1' then raise exception 'Use the approval request to approve'; end if;
    if new.status = 'ordered' and old.status not in ('draft','approved') then raise exception 'Only a draft or approved order can be placed'; end if;
    if new.status = 'ordered' and old.status = 'draft' and public.approval_needed(new.business_id, 'purchase_order', new.total) then
      raise exception 'This order needs approval first — use "Request approval"';
    end if;
    if new.status = 'received' and old.status <> 'ordered' then raise exception 'Only a placed order can be received'; end if;
    if old.status = 'received' then raise exception 'A received order cannot change status'; end if;
    if new.status = 'received' then new.received_at := now(); end if;
  elsif tg_op = 'INSERT' and new.status not in ('draft','ordered') then
    new.status := 'draft';
  end if;
  if tg_op = 'INSERT' and new.status = 'ordered' and public.approval_needed(new.business_id, 'purchase_order', new.total) then new.status := 'draft'; end if;
  if new.amount_paid > new.total + 0.005 then raise exception 'Amount paid cannot be more than the order total'; end if;
  return new;
end $$;
create trigger purchase_orders_calc before insert or update on public.purchase_orders for each row execute function public.purchase_orders_calc();

create or replace function public.purchase_orders_receive() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'received' and old.status = 'ordered' then
    perform public.stock_for_items(new.business_id, new.items, new.warehouse_id, 1, 'purchase', new.number);
  end if;
  return new;
end $$;
create trigger purchase_orders_receive after update of status on public.purchase_orders for each row execute function public.purchase_orders_receive();

create or replace function public.request_po_approval(_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare po public.purchase_orders;
begin
  select * into po from public.purchase_orders where id = _id for update;
  if not found or not public.has_business_permission(po.business_id, 'purchasing.manage') then raise exception 'Order not found'; end if;
  if po.status <> 'draft' then raise exception 'Only a draft order can be sent for approval'; end if;
  insert into public.approval_requests (business_id, kind, ref_table, ref_id, title, amount, created_by)
  values (po.business_id, 'purchase_order', 'purchase_orders', po.id, 'Purchase order ' || po.number, po.total, auth.uid());
  perform set_config('app.approval_apply', '1', true);
  update public.purchase_orders set status = 'pending_approval' where id = _id;
  perform set_config('app.approval_apply', '', true);
end $$;
grant execute on function public.request_po_approval(uuid) to authenticated;

-- ===== Invoices & payments =====
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  number text not null default '',
  kind text not null default 'invoice' check (kind in ('invoice','credit_note')),
  related_invoice_id uuid references public.invoices(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null default '' check (char_length(customer_name) <= 160),
  customer_gstin text not null default '' check (char_length(customer_gstin) <= 20),
  billing_address text not null default '' check (char_length(billing_address) <= 500),
  branch_id uuid references public.branches(id) on delete set null,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  project_id uuid,
  items jsonb not null default '[]'::jsonb,
  interstate boolean not null default false,
  discount numeric not null default 0 check (discount >= 0),
  subtotal numeric not null default 0, cgst numeric not null default 0, sgst numeric not null default 0, igst numeric not null default 0,
  tax_total numeric not null default 0, total numeric not null default 0,
  amount_paid numeric not null default 0, balance numeric not null default 0,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','void')),
  issue_date date not null default current_date,
  due_date date,
  notes text not null default '' check (char_length(notes) <= 2000),
  terms text not null default '' check (char_length(terms) <= 2000),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, number)
);
select public.setup_module_table('invoices', 'finance.view', 'finance.manage');
create index invoices_customer_idx on public.invoices(customer_id);

create or replace function public.invoices_calc() returns trigger language plpgsql security definer set search_path = public as $$
declare c record; taxable numeric; t numeric; y int := extract(year from now())::int;
begin
  if coalesce(new.number, '') = '' then
    new.number := case new.kind when 'credit_note' then 'CN' else 'INV' end || '-' || y || '-' ||
      lpad(public.next_crm_number(new.business_id, new.kind, y)::text, 4, '0');
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' and (new.items is distinct from old.items or new.discount is distinct from old.discount
      or new.interstate is distinct from old.interstate or new.kind is distinct from old.kind or new.customer_id is distinct from old.customer_id) then
    raise exception 'An issued invoice cannot be edited — void it or raise a credit note';
  end if;
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then raise exception 'A void invoice stays void'; end if;
  if new.status = 'void' and tg_op = 'UPDATE' and old.status <> 'void' and old.amount_paid > 0 then raise exception 'Remove the payments before voiding'; end if;
  c := public.calc_line_items(new.items);
  if new.discount > c.subtotal then raise exception 'Discount cannot be more than the subtotal'; end if;
  taxable := c.subtotal - new.discount;
  t := case when c.subtotal > 0 then round(c.tax * taxable / c.subtotal, 2) else 0 end;
  new.items := c.items; new.subtotal := c.subtotal; new.tax_total := t;
  if new.interstate then new.igst := t; new.cgst := 0; new.sgst := 0;
  else new.cgst := round(t / 2, 2); new.sgst := t - round(t / 2, 2); new.igst := 0; end if;
  new.total := taxable + t;
  if new.status not in ('draft','void') then
    if new.amount_paid >= new.total - 0.005 and new.total > 0 then new.status := 'paid';
    elsif new.amount_paid > 0 then new.status := 'partially_paid';
    else new.status := 'issued'; end if;
  end if;
  new.balance := case when new.status = 'void' then 0 else new.total - new.amount_paid end;
  return new;
end $$;
create trigger invoices_calc before insert or update on public.invoices for each row execute function public.invoices_calc();

create or replace function public.invoices_stock() returns trigger language plpgsql security definer set search_path = public as $$
declare was_open boolean; is_open boolean; sgn int;
begin
  was_open := tg_op = 'UPDATE' and old.status not in ('draft','void');
  is_open := new.status not in ('draft','void');
  sgn := case new.kind when 'credit_note' then 1 else -1 end;
  if is_open and not was_open then
    perform public.stock_for_items(new.business_id, new.items, new.warehouse_id, sgn, case new.kind when 'credit_note' then 'return' else 'sale' end, new.number);
  elsif was_open and new.status = 'void' then
    perform public.stock_for_items(new.business_id, new.items, new.warehouse_id, -sgn, case new.kind when 'credit_note' then 'sale' else 'return' end, new.number || ' void');
  end if;
  return new;
end $$;
create trigger invoices_stock after insert or update of status on public.invoices for each row execute function public.invoices_stock();

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','upi','card','bank','cheque','online','other')),
  paid_on date not null default current_date,
  reference text not null default '' check (char_length(reference) <= 120),
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('invoice_payments', 'finance.view', 'finance.manage');
create index invoice_payments_invoice_idx on public.invoice_payments(invoice_id);

create or replace function public.invoice_payments_check() returns trigger language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = new.invoice_id for update;
  if inv.business_id <> new.business_id then raise exception 'Invoice belongs to another business'; end if;
  if inv.status in ('draft','void') then raise exception 'Issue the invoice before recording payments'; end if;
  if tg_op = 'INSERT' and new.amount > inv.balance + 0.005 then raise exception 'Payment is more than the amount still owed (%)', inv.balance; end if;
  if tg_op = 'UPDATE' and new.amount - old.amount > inv.balance + 0.005 then raise exception 'Payment is more than the amount still owed'; end if;
  return new;
end $$;
create trigger invoice_payments_check before insert or update on public.invoice_payments for each row execute function public.invoice_payments_check();

create or replace function public.invoice_payments_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare iid uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update public.invoices set amount_paid = coalesce((select sum(amount) from public.invoice_payments where invoice_id = iid), 0) where id = iid;
  return null;
end $$;
create trigger invoice_payments_sync after insert or update or delete on public.invoice_payments for each row execute function public.invoice_payments_sync();

-- ===== Expenses, budgets, advances =====
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  expense_date date not null default current_date,
  category text not null default 'other' check (char_length(category) between 1 and 60),
  description text not null default '' check (char_length(description) <= 1000),
  amount numeric not null check (amount > 0 and amount < 10000000000),
  tax_amount numeric not null default 0 check (tax_amount >= 0),
  vendor text not null default '' check (char_length(vendor) <= 160),
  branch_id uuid references public.branches(id) on delete set null,
  staff_id uuid references public.staff_members(id) on delete set null,
  paid_by text not null default 'company' check (paid_by in ('company','employee')),
  payment_method text not null default 'cash' check (char_length(payment_method) <= 30),
  receipt_path text not null default '' check (char_length(receipt_path) <= 300),
  status text not null default 'submitted' check (status in ('submitted','approved','rejected','reimbursed')),
  decided_by uuid, decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('expenses', null, 'finance.manage', null, null, false);
create policy "expenses read" on public.expenses for select to authenticated using (
  public.has_any_business_permission(business_id, array['finance.view','finance.manage','expenses.approve'], branch_id)
  or (staff_id is not null and staff_id = public.my_staff_id(business_id)) or created_by = auth.uid());
create policy "expenses add" on public.expenses for insert to authenticated with check (
  public.has_business_permission(business_id, 'finance.manage')
  or (public.is_business_staff(business_id) and staff_id = public.my_staff_id(business_id) and paid_by = 'employee' and status = 'submitted'));
create policy "expenses edit" on public.expenses for update to authenticated using (
  public.has_any_business_permission(business_id, array['finance.manage','expenses.approve'], branch_id)
  or (created_by = auth.uid() and status = 'submitted'))
  with check (public.has_any_business_permission(business_id, array['finance.manage','expenses.approve'], branch_id) or (created_by = auth.uid() and status = 'submitted'));
create policy "expenses remove" on public.expenses for delete to authenticated using (public.has_business_permission(business_id, 'finance.manage') or (created_by = auth.uid() and status = 'submitted'));

create or replace function public.expenses_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare approver boolean;
begin
  if coalesce(current_setting('app.approval_apply', true), '') = '1' then return new; end if;
  approver := public.has_any_business_permission(new.business_id, array['finance.manage','expenses.approve'], new.branch_id);
  if tg_op = 'INSERT' then
    if not approver then new.status := 'submitted'; end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if not approver then raise exception 'Only an approver can change the status'; end if;
    if old.created_by = auth.uid() and not public.can_manage_business(new.business_id) and new.status in ('approved','reimbursed') then raise exception 'You cannot approve your own claim'; end if;
    if new.status = 'reimbursed' and old.status <> 'approved' then raise exception 'Approve the claim before marking it reimbursed'; end if;
    if new.status = 'reimbursed' and not public.has_business_permission(new.business_id, 'finance.manage', new.branch_id) then raise exception 'Only finance can mark reimbursed'; end if;
    if new.status = 'approved' and public.approval_needed(new.business_id, 'expense', new.amount) and not public.can_manage_business(new.business_id) then
      raise exception 'This amount needs approval through the approvals inbox';
    end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  elsif not approver and (new.amount is distinct from old.amount or new.staff_id is distinct from old.staff_id) and old.status <> 'submitted' then
    raise exception 'A decided claim cannot be changed';
  end if;
  return new;
end $$;
create trigger expenses_guard before insert or update on public.expenses for each row execute function public.expenses_guard();

create or replace function public.expenses_request_approval() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'submitted' and public.approval_needed(new.business_id, 'expense', new.amount) then
    insert into public.approval_requests (business_id, kind, ref_table, ref_id, title, amount, details, created_by)
    values (new.business_id, 'expense', 'expenses', new.id, 'Expense: ' || new.category || coalesce(' — ' || nullif(new.vendor, ''), ''), new.amount, left(new.description, 2000), coalesce(auth.uid(), new.created_by));
  elsif new.status = 'submitted' then
    perform public.notify_users(new.business_id, array['expenses.approve'], 'approval', 'Expense claim: ' || new.category, new.amount::text, '/manage/' || new.business_id || '?tab=expenses');
  end if;
  return new;
end $$;
create trigger expenses_request_approval after insert on public.expenses for each row execute function public.expenses_request_approval();

-- Approval decisions flow back into the document they are about
create or replace function public.approval_requests_apply() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.ref_id is not null and new.status in ('approved','rejected') then
    perform set_config('app.approval_apply', '1', true);
    if new.ref_table = 'purchase_orders' then
      update public.purchase_orders set status = case when new.status = 'approved' then 'approved' else 'draft' end where id = new.ref_id and status = 'pending_approval';
    elsif new.ref_table = 'expenses' then
      update public.expenses set status = new.status, decided_by = new.decided_by, decided_at = now(), decision_note = new.decision_note where id = new.ref_id and status = 'submitted';
    end if;
    perform set_config('app.approval_apply', '', true);
  end if;
  return new;
end $$;
create trigger approval_requests_apply after update of status on public.approval_requests for each row execute function public.approval_requests_apply();

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  category text not null check (char_length(category) between 1 and 60),
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount numeric not null check (amount >= 0),
  branch_id uuid references public.branches(id) on delete set null,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
select public.setup_module_table('budgets', 'finance.view', 'finance.manage');

create table public.staff_advances (
  id uuid primary key default gen_random_uuid(),
  business_id text not null references public.businesses(id) on delete cascade,
  staff_id uuid not null references public.staff_members(id) on delete cascade,
  kind text not null default 'advance' check (kind in ('advance','loan')),
  amount numeric not null check (amount > 0),
  given_on date not null default current_date,
  monthly_deduction numeric not null default 0 check (monthly_deduction >= 0),
  recovered numeric not null default 0 check (recovered >= 0),
  status text not null default 'open' check (status in ('open','closed')),
  note text not null default '' check (char_length(note) <= 500),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (recovered <= amount)
);
select public.setup_module_table('staff_advances', null, 'payroll.manage');
create policy "staff_advances own read" on public.staff_advances for select to authenticated using (staff_id = public.my_staff_id(business_id));

-- Receipts: private folder per business
create policy "receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'finance-receipts' and public.in_business((storage.foldername(name))[1]));
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'finance-receipts' and (owner = auth.uid() or public.has_any_business_permission((storage.foldername(name))[1], array['finance.view','finance.manage','expenses.approve'])));
create policy "receipts delete" on storage.objects for delete to authenticated
  using (bucket_id = 'finance-receipts' and (owner = auth.uid() or public.has_business_permission((storage.foldername(name))[1], 'finance.manage')));
