-- =============================================================================
-- ReviewGeniePro — Universal Business Feature Customisation Engine
-- Dynamic Feature Packages, Contextual Category & Subcategory Builder,
-- Category-Scoped Workflow Builder, Conditional Custom Fields (extends existing
-- custom_fields), and Universal Multi-Day / Multi-Session Engine (extends
-- existing projects).
-- Additive, idempotent, RLS tenant-isolated.
-- =============================================================================

-- 1. Per-business dynamic feature configuration & smart dashboard layout
CREATE TABLE IF NOT EXISTS public.business_feature_configs (
  business_id text PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  operational_models text[] NOT NULL DEFAULT '{}'::text[],
  enabled_widgets text[] NOT NULL DEFAULT '{}'::text[],
  completed_wizard_steps integer[] NOT NULL DEFAULT '{}'::integer[],
  custom_terminology jsonb NOT NULL DEFAULT '{}'::jsonb,
  active_package_keys text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.business_feature_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "bfc_manage" ON public.business_feature_configs;
CREATE POLICY "bfc_manage" ON public.business_feature_configs
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 2. Dynamic Feature Packages (Master Admin-editable, kept separate from user permissions)
CREATE TABLE IF NOT EXISTS public.feature_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_key text NOT NULL UNIQUE,
  name text NOT NULL,
  industry_group text NOT NULL DEFAULT 'general',
  description text NOT NULL DEFAULT '',
  modules text[] NOT NULL DEFAULT '{}'::text[],
  default_widgets text[] NOT NULL DEFAULT '{}'::text[],
  recommended_models text[] NOT NULL DEFAULT '{}'::text[],
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_addon boolean NOT NULL DEFAULT false,
  monthly_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (monthly_price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.feature_packages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fp_read_auth" ON public.feature_packages;
CREATE POLICY "fp_read_auth" ON public.feature_packages
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "fp_admin_write" ON public.feature_packages;
CREATE POLICY "fp_admin_write" ON public.feature_packages
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

INSERT INTO public.feature_packages (package_key, name, industry_group, description, modules, default_widgets, recommended_models, sort_order)
VALUES
  ('photography', 'Photography & Creative Studio', 'creative', 'Multi-day weddings, event sessions, crew/camera allocation, editing, album proofs & deliverables.', ARRAY['projects','appointments','crm','quotations','invoices','equipment','gallery','universal_workspace','worldwide_hub'], ARRAY['upcoming_shoots','events_today','equipment_availability','editing_pending','deliverables_pending','project_revenue'], ARRAY['multi_day_projects','multi_session','resource_allocation','client_approvals'], 10),
  ('restaurant', 'Restaurant, Cafe & Cloud Kitchen', 'food_beverage', 'Food categories, menu variants, table management, reservations, KOT/BOT, recipes, inventory & loyalty.', ARRAY['pos_floor','pos_billing','kds_kot','kds_bot','reservations','recipes_reports','products','stock','loyalty','invoices'], ARRAY['live_orders','kot_queue','tables_occupied','reservations_today','inventory_alerts','daily_sales'], ARRAY['dine_in_tables','kitchen_kot','takeaway_delivery','inventory_stock'], 20),
  ('salon_spa', 'Salon, Spa & Wellness', 'beauty', 'Service categories, treatment sessions, staff/chair allocation, memberships, packages & commissions.', ARRAY['appointments','calendars','queue','loyalty','products','invoices','staff','commissions'], ARRAY['appointments_today','staff_availability','services_completed','pending_customers','commissions_due','daily_sales'], ARRAY['bookings','multi_session','resource_allocation','memberships'], 30),
  ('healthcare', 'Hospital, Clinic & Lab', 'healthcare', 'Departments, doctors, consultations, follow-ups, rooms, pharmacy stock & patient billing.', ARRAY['appointments','calendars','queue','products','stock','invoices','crm','universal_workspace'], ARRAY['appointments_today','followups_due','rooms_in_use','inventory_alerts','pending_bills'], ARRAY['bookings','multi_session','resource_allocation','inventory_stock'], 40),
  ('education', 'Education & Coaching', 'education', 'Courses, batches, semesters, class schedules, attendance, assignments, exams & fee collection.', ARRAY['projects','calendars','appointments','invoices','crm','staff','worldwide_hub'], ARRAY['classes_today','attendance_rate','pending_assignments','upcoming_exams','fees_collected'], ARRAY['multi_day_projects','multi_session','recurring_billing'], 50),
  ('retail', 'Retail & Supermarket', 'retail', 'Product categories, SKUs, barcodes, stock, suppliers, purchase orders, warehouses, POS & loyalty.', ARRAY['products','stock','warehouses','suppliers','purchase_orders','pos_billing','invoices','loyalty','shop'], ARRAY['daily_sales','inventory_alerts','low_stock_items','top_products','loyalty_members'], ARRAY['pos_counter','inventory_stock','online_store'], 60),
  ('automotive', 'Automobile Sales & Workshop', 'automotive', 'Vehicle job cards, inspections, mechanics, spare parts, service bays, repair stages & warranties.', ARRAY['projects','appointments','products','stock','invoices','crm','universal_workspace'], ARRAY['active_job_cards','bays_occupied','parts_low_stock','ready_for_delivery','daily_sales'], ARRAY['job_cards','resource_allocation','inventory_stock'], 70),
  ('hospitality', 'Hotel, Resort & Lodging', 'hospitality', 'Room categories, availability, reservations, check-in/out, housekeeping, maintenance & billing.', ARRAY['reservations','appointments','invoices','crm','products','stock','loyalty'], ARRAY['occupancy_rate','checkins_today','checkouts_today','housekeeping_queue','daily_sales'], ARRAY['room_stays','multi_day_projects','inventory_stock'], 80),
  ('construction', 'Construction & Interior Design', 'construction', 'Multi-phase projects, sites, contractors, labour, materials, equipment, work orders & milestones.', ARRAY['projects','suppliers','purchase_orders','stock','invoices','expenses','budgets','universal_workspace'], ARRAY['active_projects','milestones_due','site_attendance','material_alerts','project_budget'], ARRAY['multi_day_projects','resource_allocation','client_approvals','inventory_stock'], 90),
  ('professional', 'Professional & Agency Services', 'services', 'Client projects, retainers, meetings, contracts/e-signatures, deadlines, invoices & payments.', ARRAY['projects','appointments','crm','quotations','invoices','expenses','worldwide_hub'], ARRAY['active_projects','upcoming_meetings','pending_approvals','overdue_invoices','retainer_mrr'], ARRAY['multi_day_projects','recurring_billing','client_approvals'], 100)
ON CONFLICT (package_key) DO NOTHING;

-- 3. Contextual Custom Category & Subcategory Builder (strictly scoped by business_id + module_key)
CREATE TABLE IF NOT EXISTS public.module_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  parent_id uuid REFERENCES public.module_categories(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'Tag',
  color text NOT NULL DEFAULT '#26D9E8',
  image_url text NOT NULL DEFAULT '',
  default_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (default_price >= 0),
  default_duration_min integer NOT NULL DEFAULT 0 CHECK (default_duration_min >= 0 AND default_duration_min <= 10080),
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  custom_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mod_cat_biz_mod ON public.module_categories (business_id, module_key, sort_order);
ALTER TABLE public.module_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mod_cat_manage" ON public.module_categories;
CREATE POLICY "mod_cat_manage" ON public.module_categories
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 4. Dynamic Workflow Builder (stages & transitions per module or category)
CREATE TABLE IF NOT EXISTS public.category_workflow_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  module_key text NOT NULL,
  category_id uuid REFERENCES public.module_categories(id) ON DELETE CASCADE,
  stage_key text NOT NULL,
  label text NOT NULL,
  color text NOT NULL DEFAULT '#64748b',
  sort_order integer NOT NULL DEFAULT 0,
  requires_approval boolean NOT NULL DEFAULT false,
  notify_customer boolean NOT NULL DEFAULT false,
  allowed_next_stages text[] NOT NULL DEFAULT '{}'::text[],
  is_terminal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cwf_biz_mod ON public.category_workflow_stages (business_id, module_key, sort_order);
ALTER TABLE public.category_workflow_stages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cwf_manage" ON public.category_workflow_stages;
CREATE POLICY "cwf_manage" ON public.category_workflow_stages
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- 5. Additive extensions to existing custom_fields (supports conditional fields & category scoping)
ALTER TABLE public.custom_fields
  ADD COLUMN IF NOT EXISTS module_key text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.module_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS condition_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS condition_value text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS placeholder text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS default_value text NOT NULL DEFAULT '';

-- 6. Universal Multi-Day & Multi-Session Engine (extends existing public.projects)
CREATE TABLE IF NOT EXISTS public.universal_project_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  day_number integer NOT NULL CHECK (day_number >= 1),
  day_date date,
  label text NOT NULL,
  location text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, day_number)
);
CREATE INDEX IF NOT EXISTS idx_upd_biz_proj ON public.universal_project_days (business_id, project_id, day_number);
ALTER TABLE public.universal_project_days ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "upd_manage" ON public.universal_project_days;
CREATE POLICY "upd_manage" ON public.universal_project_days
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

CREATE TABLE IF NOT EXISTS public.universal_project_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  day_id uuid REFERENCES public.universal_project_days(id) ON DELETE CASCADE,
  session_number integer NOT NULL DEFAULT 1,
  session_name text NOT NULL,
  session_type text NOT NULL DEFAULT '',
  start_time time,
  end_time time,
  location text NOT NULL DEFAULT '',
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'scheduled',
  budget numeric(12,2) NOT NULL DEFAULT 0 CHECK (budget >= 0),
  estimated_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  actual_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (actual_cost >= 0),
  categories text[] NOT NULL DEFAULT '{}'::text[],
  assigned_staff text[] NOT NULL DEFAULT '{}'::text[],
  assigned_resources text[] NOT NULL DEFAULT '{}'::text[],
  deliverables text[] NOT NULL DEFAULT '{}'::text[],
  notes text NOT NULL DEFAULT '',
  custom_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ups_biz_proj ON public.universal_project_sessions (business_id, project_id, session_number);
ALTER TABLE public.universal_project_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ups_manage" ON public.universal_project_sessions;
CREATE POLICY "ups_manage" ON public.universal_project_sessions
  FOR ALL TO authenticated
  USING (public.can_manage_business(business_id))
  WITH CHECK (public.can_manage_business(business_id));

-- Conflict check RPC: returns overlapping staff or resources across sessions on the same date
CREATE OR REPLACE FUNCTION public.check_session_conflicts(
  _business_id text,
  _day_date date,
  _start_time time,
  _end_time time,
  _staff text[],
  _resources text[],
  _exclude_session_id uuid DEFAULT NULL
)
RETURNS TABLE (
  conflict_session_id uuid,
  conflict_session_name text,
  overlapping_staff text[],
  overlapping_resources text[]
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    s.id,
    s.session_name,
    ARRAY(SELECT unnest(s.assigned_staff) INTERSECT SELECT unnest(COALESCE(_staff, ARRAY[]::text[]))),
    ARRAY(SELECT unnest(s.assigned_resources) INTERSECT SELECT unnest(COALESCE(_resources, ARRAY[]::text[])))
  FROM public.universal_project_sessions s
  JOIN public.universal_project_days d ON d.id = s.day_id
  WHERE s.business_id = _business_id
    AND public.can_manage_business(_business_id)
    AND d.day_date = _day_date
    AND s.status NOT IN ('cancelled','completed','delivered')
    AND (_exclude_session_id IS NULL OR s.id <> _exclude_session_id)
    AND s.start_time IS NOT NULL AND s.end_time IS NOT NULL
    AND _start_time IS NOT NULL AND _end_time IS NOT NULL
    AND s.start_time < _end_time AND _start_time < s.end_time
    AND (
      s.assigned_staff && COALESCE(_staff, ARRAY[]::text[])
      OR s.assigned_resources && COALESCE(_resources, ARRAY[]::text[])
    );
$$;
REVOKE ALL ON FUNCTION public.check_session_conflicts(text, date, time, time, text[], text[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_session_conflicts(text, date, time, time, text[], text[], uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
