-- =============================================================================
-- ReviewGeniePro — Complete Business Operations Suite (Additive, Idempotent)
-- Extends existing dining_tables, customer_orders, catalog_items, invoices,
-- stock_movements, products, suppliers, purchase_orders, branches, staff_members.
-- Zero duplicate business/customer/staff/role tables.
-- =============================================================================

-- 1. Floors & dining areas
CREATE TABLE IF NOT EXISTS public.restaurant_floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  section_kind text NOT NULL DEFAULT 'indoor' CHECK (section_kind IN (
    'indoor', 'outdoor', 'rooftop', 'family', 'private', 'bar', 'takeaway', 'custom'
  )),
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rest_floors_biz ON public.restaurant_floors(business_id, sort_order);

-- 2. Extend existing dining_tables with floor, layout, status, capacity, waiter & merge support
ALTER TABLE public.dining_tables
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS floor_id uuid REFERENCES public.restaurant_floors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS section_name text NOT NULL DEFAULT 'Main',
  ADD COLUMN IF NOT EXISTS shape text NOT NULL DEFAULT 'square' CHECK (shape IN ('square', 'round', 'rect', 'combined')),
  ADD COLUMN IF NOT EXISTS capacity integer NOT NULL DEFAULT 4 CHECK (capacity BETWEEN 1 AND 40),
  ADD COLUMN IF NOT EXISTS pos_x integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pos_y integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'available' CHECK (status IN (
    'available', 'reserved', 'occupied', 'order_placed', 'preparing',
    'ready_to_serve', 'bill_requested', 'payment_pending', 'paid', 'cleaning', 'out_of_service'
  )),
  ADD COLUMN IF NOT EXISTS current_guests integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assigned_staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS service_charge_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (service_charge_pct BETWEEN 0 AND 25),
  ADD COLUMN IF NOT EXISTS merged_into_id uuid REFERENCES public.dining_tables(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 3. Dining table sessions
CREATE TABLE IF NOT EXISTS public.table_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  table_id uuid NOT NULL REFERENCES public.dining_tables(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL DEFAULT '',
  waiter_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  guest_count integer NOT NULL DEFAULT 1 CHECK (guest_count BETWEEN 1 AND 100),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'bill_requested', 'paid', 'closed')),
  split_mode text NOT NULL DEFAULT 'none' CHECK (split_mode IN ('none', 'by_item', 'by_amount', 'equal')),
  note text NOT NULL DEFAULT '',
  opened_at timestamptz NOT NULL DEFAULT now(),
  bill_requested_at timestamptz,
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_table_sessions_biz ON public.table_sessions(business_id, status, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_table_sessions_table ON public.table_sessions(table_id, status);

-- 4. Reservations & Waitlist
CREATE TABLE IF NOT EXISTS public.restaurant_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  table_id uuid REFERENCES public.dining_tables(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 100),
  customer_phone text NOT NULL DEFAULT '',
  customer_email text NOT NULL DEFAULT '',
  reservation_date date NOT NULL,
  reservation_time text NOT NULL,
  party_size integer NOT NULL DEFAULT 2 CHECK (party_size BETWEEN 1 AND 100),
  special_request text NOT NULL DEFAULT '' CHECK (char_length(special_request) <= 400),
  deposit_amount numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rest_res_biz_date ON public.restaurant_reservations(business_id, reservation_date, status);

CREATE TABLE IF NOT EXISTS public.restaurant_waitlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  queue_no integer NOT NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 100),
  customer_phone text NOT NULL DEFAULT '',
  party_size integer NOT NULL DEFAULT 2 CHECK (party_size BETWEEN 1 AND 100),
  estimated_wait_min integer NOT NULL DEFAULT 15,
  assigned_table_id uuid REFERENCES public.dining_tables(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'notified', 'seated', 'abandoned')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz,
  seated_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_rest_wait_biz ON public.restaurant_waitlists(business_id, status, joined_at DESC);

-- 5. Kitchen & Bar Preparation Stations (KOT / BOT)
CREATE TABLE IF NOT EXISTS public.kitchen_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  station_kind text NOT NULL DEFAULT 'kot' CHECK (station_kind IN ('kot', 'bot')),
  target_prep_min integer NOT NULL DEFAULT 15 CHECK (target_prep_min BETWEEN 1 AND 180),
  printer_name text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kitchen_stations_biz ON public.kitchen_stations(business_id, station_kind, active);

-- 6. Extend existing catalog_items with rich menu & station routing fields
ALTER TABLE public.catalog_items
  ADD COLUMN IF NOT EXISTS subcategory text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS addons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS allergens text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS spice_level text NOT NULL DEFAULT 'none' CHECK (spice_level IN ('none', 'mild', 'medium', 'hot', 'extra_hot')),
  ADD COLUMN IF NOT EXISTS prep_time_min integer NOT NULL DEFAULT 15 CHECK (prep_time_min BETWEEN 1 AND 180),
  ADD COLUMN IF NOT EXISTS menu_window text NOT NULL DEFAULT 'all_day' CHECK (menu_window IN ('all_day', 'breakfast', 'lunch', 'dinner', 'happy_hour')),
  ADD COLUMN IF NOT EXISTS kot_station_id uuid REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 5 CHECK (tax_rate BETWEEN 0 AND 40),
  ADD COLUMN IF NOT EXISTS hsn_sac text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_combo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sku text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE SET NULL;

-- 7. Extend existing customer_orders for full POS, billing, tax, idempotency & inventory/loyalty locks
ALTER TABLE public.customer_orders
  ADD COLUMN IF NOT EXISTS branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES public.table_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS order_type text NOT NULL DEFAULT 'dine_in' CHECK (order_type IN (
    'dine_in', 'takeaway', 'pickup', 'delivery', 'online', 'room_service', 'counter'
  )),
  ADD COLUMN IF NOT EXISTS discount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS service_charge numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cgst numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sgst numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS igst numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_total numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grand_total numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded', 'voided')),
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS inventory_deducted_at timestamptz,
  ADD COLUMN IF NOT EXISTS loyalty_awarded_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_cust_orders_idem
  ON public.customer_orders(business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 8. Immutable KOT & BOT Tickets
CREATE TABLE IF NOT EXISTS public.kot_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  order_id uuid NOT NULL REFERENCES public.customer_orders(id) ON DELETE CASCADE,
  station_id uuid REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  station_name text NOT NULL,
  ticket_kind text NOT NULL DEFAULT 'kot' CHECK (ticket_kind IN ('kot', 'bot')),
  ticket_no text NOT NULL,
  table_label text NOT NULL DEFAULT '',
  order_type text NOT NULL DEFAULT 'dine_in',
  waiter_name text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'rush', 'vip')),
  is_modification boolean NOT NULL DEFAULT false,
  is_cancellation boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
  target_prep_min integer NOT NULL DEFAULT 15,
  reprint_count integer NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  accepted_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kot_tickets_biz_status ON public.kot_tickets(business_id, ticket_kind, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kot_tickets_order ON public.kot_tickets(order_id);

CREATE TABLE IF NOT EXISTS public.kot_ticket_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.kot_tickets(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  qty integer NOT NULL CHECK (qty >= 1),
  customizations text NOT NULL DEFAULT '',
  special_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'served', 'rejected', 'cancelled')),
  reject_reason text NOT NULL DEFAULT '',
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_kot_items_ticket ON public.kot_ticket_items(ticket_id);

CREATE TABLE IF NOT EXISTS public.order_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.customer_orders(id) ON DELETE CASCADE,
  ticket_id uuid REFERENCES public.kot_tickets(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  from_status text NOT NULL DEFAULT '',
  to_status text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_events_biz ON public.order_status_events(business_id, order_id, created_at DESC);

-- 9. POS Terminals, Split Payments & Cash Drawer Shifts
CREATE TABLE IF NOT EXISTS public.pos_terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  code text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  last_z_report_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);

CREATE TABLE IF NOT EXISTS public.pos_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.customer_orders(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL,
  method text NOT NULL CHECK (method IN ('cash', 'upi', 'card', 'gateway', 'bank', 'wallet', 'credit')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reference_no text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'verified' CHECK (status IN ('pending', 'verified', 'refunded', 'voided')),
  reason text NOT NULL DEFAULT '',
  staff_id uuid,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_pos_payments_biz ON public.pos_payments(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_payments_order ON public.pos_payments(order_id);

CREATE TABLE IF NOT EXISTS public.cash_drawer_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  terminal_id uuid REFERENCES public.pos_terminals(id) ON DELETE SET NULL,
  opened_by uuid,
  closed_by uuid,
  opening_cash numeric(12,2) NOT NULL DEFAULT 0,
  expected_cash numeric(12,2) NOT NULL DEFAULT 0,
  counted_cash numeric(12,2),
  variance numeric(12,2),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  note text NOT NULL DEFAULT '',
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_cash_shifts_biz ON public.cash_drawer_shifts(business_id, status, opened_at DESC);

-- 10. Recipes & Auto Inventory Deduction (reuses existing products & stock_movements)
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_idem
  ON public.stock_movements(business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  yield_qty numeric(10,3) NOT NULL DEFAULT 1 CHECK (yield_qty > 0),
  wastage_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (wastage_pct BETWEEN 0 AND 50),
  estimated_cost numeric(12,2) NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, catalog_item_id)
);

CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  qty_per_serving numeric(12,4) NOT NULL CHECK (qty_per_serving > 0),
  unit text NOT NULL DEFAULT 'unit',
  cost_per_unit numeric(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_recipe_ing_recipe ON public.recipe_ingredients(recipe_id);

-- 11. Tax Configuration (configurable GST — never hardcoded) & Hardware Printers
CREATE TABLE IF NOT EXISTS public.tax_configurations (
  business_id text PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  legal_name text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '',
  state_code text NOT NULL DEFAULT '',
  default_tax_rate numeric(5,2) NOT NULL DEFAULT 5 CHECK (default_tax_rate BETWEEN 0 AND 40),
  prices_include_tax boolean NOT NULL DEFAULT false,
  interstate_mode boolean NOT NULL DEFAULT false,
  service_charge_enabled boolean NOT NULL DEFAULT false,
  service_charge_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (service_charge_pct BETWEEN 0 AND 25),
  invoice_prefix text NOT NULL DEFAULT 'INV',
  e_invoice_provider text NOT NULL DEFAULT 'none',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hardware_printers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  role text NOT NULL DEFAULT 'receipt' CHECK (role IN ('receipt', 'kitchen', 'bar', 'invoice_a4', 'label')),
  paper_width text NOT NULL DEFAULT '80mm' CHECK (paper_width IN ('58mm', '80mm', 'A4')),
  connection_mode text NOT NULL DEFAULT 'browser_print' CHECK (connection_mode IN ('browser_print', 'local_bridge', 'network_escpos')),
  endpoint text NOT NULL DEFAULT '',
  station_id uuid REFERENCES public.kitchen_stations(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  last_test_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hw_printers_biz ON public.hardware_printers(business_id, active);

-- 12. Industry Business Modules Configuration & Records (all 10 industries, single reusable layer)
CREATE TABLE IF NOT EXISTS public.business_module_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, module_key)
);

CREATE TABLE IF NOT EXISTS public.platform_ops_modules (
  module_key text PRIMARY KEY,
  label text NOT NULL,
  enabled_globally boolean NOT NULL DEFAULT true,
  min_plan text NOT NULL DEFAULT 'trial',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.industry_module_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  industry_key text NOT NULL CHECK (industry_key IN (
    'retail', 'supermarket', 'salon', 'clinic', 'gym', 'hotel',
    'education', 'jewellery', 'automobile', 'services'
  )),
  record_type text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open',
  amount numeric(12,2) NOT NULL DEFAULT 0,
  due_date date,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_industry_rec_biz ON public.industry_module_records(business_id, industry_key, status, created_at DESC);

-- 13. Strict tenant-isolated RLS on all new tables (anon completely revoked)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'restaurant_floors',
    'table_sessions',
    'restaurant_reservations',
    'restaurant_waitlists',
    'kitchen_stations',
    'kot_tickets',
    'kot_ticket_items',
    'order_status_events',
    'pos_terminals',
    'pos_payments',
    'cash_drawer_shifts',
    'recipes',
    'recipe_ingredients',
    'tax_configurations',
    'hardware_printers',
    'business_module_flags',
    'industry_module_records'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_manage', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role)) WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role))',
      t || '_manage', t
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);
  END LOOP;
END $$;

-- platform_ops_modules: readable by authenticated, writable by Master Admin only
ALTER TABLE public.platform_ops_modules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_ops_modules_read ON public.platform_ops_modules;
CREATE POLICY platform_ops_modules_read ON public.platform_ops_modules FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS platform_ops_modules_admin ON public.platform_ops_modules;
CREATE POLICY platform_ops_modules_admin ON public.platform_ops_modules FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE ALL ON public.platform_ops_modules FROM anon;
GRANT SELECT ON public.platform_ops_modules TO authenticated;
GRANT ALL ON public.platform_ops_modules TO service_role;

-- Seed global platform module toggles (idempotent)
INSERT INTO public.platform_ops_modules (module_key, label, enabled_globally, min_plan) VALUES
  ('restaurant_pos', 'Restaurant Floor, POS & QR Ordering', true, 'trial'),
  ('kot_bot', 'KOT & BOT Kitchen/Bar Displays', true, 'trial'),
  ('reservations', 'Reservations & Waitlist', true, 'trial'),
  ('recipes', 'Recipes & Auto Stock Deduction', true, 'starter'),
  ('gst_billing', 'GST Tax & Invoicing Config', true, 'trial'),
  ('retail', 'Retail Shops & Multi-Counter', true, 'trial'),
  ('supermarket', 'Supermarket & Batch Expiry', true, 'starter'),
  ('salon', 'Salons & Spas Operations', true, 'trial'),
  ('clinic', 'Clinics Administrative Suite', true, 'starter'),
  ('gym', 'Gyms & Fitness Memberships', true, 'trial'),
  ('hotel', 'Hotels & Room Folio Ops', true, 'starter'),
  ('education', 'Education & Coaching Batches', true, 'trial'),
  ('jewellery', 'Jewellery Weight & Purity SKU', true, 'growth'),
  ('automobile', 'Automobile Job Cards & Parts', true, 'starter'),
  ('services', 'General Service Work Orders', true, 'trial')
ON CONFLICT (module_key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
