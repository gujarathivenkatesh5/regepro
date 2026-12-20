-- =============================================================================
-- ReviewGeniePro — Universal Business Operations Engine (Additive, Idempotent)
-- Adds: Individually tracked equipment & assets, asset kits, conflict-checked
--       allocations (checkout/return/maintenance), document & contract vault
--       with expiry tracking, and links studio_shoots -> parent projects and
--       extends resources for capacity/maintenance/cleaning management.
-- =============================================================================

-- 1. Link studio_shoots cleanly to existing projects (parent project per shoot)
ALTER TABLE public.studio_shoots
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS venue text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS call_sheet_note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shot_list jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS idx_studio_shoots_project ON public.studio_shoots(project_id);

-- 2. Extend existing capacity-based resources (rooms, chairs, bays, venues, classrooms)
ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 5000),
  ADD COLUMN IF NOT EXISTS facility_status text NOT NULL DEFAULT 'available' CHECK (
    facility_status IN ('available', 'occupied', 'cleaning', 'maintenance', 'out_of_service')
  ),
  ADD COLUMN IF NOT EXISTS hourly_rate numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS image_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';

-- 3. Universal individually-tracked equipment & assets (cameras, lenses, drones, tools, vehicles, machines)
CREATE TABLE IF NOT EXISTS public.business_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  asset_code text NOT NULL CHECK (char_length(asset_code) BETWEEN 1 AND 40),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  category text NOT NULL DEFAULT 'general',
  serial_number text NOT NULL DEFAULT '',
  brand text NOT NULL DEFAULT '',
  model text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  nfc_tag_id text NOT NULL DEFAULT '',
  purchase_date date,
  purchase_value numeric(12,2) NOT NULL DEFAULT 0,
  warranty_until date,
  storage_location text NOT NULL DEFAULT '',
  responsible_staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN (
    'available', 'reserved', 'allocated', 'in_use', 'returned',
    'under_maintenance', 'damaged', 'missing', 'retired'
  )),
  condition_note text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, asset_code)
);
CREATE INDEX IF NOT EXISTS idx_biz_assets_biz ON public.business_assets(business_id, status, category);

-- 4. Equipment Kits (reserve all component assets together!)
CREATE TABLE IF NOT EXISTS public.asset_kits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  description text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.asset_kit_items (
  kit_id uuid NOT NULL REFERENCES public.asset_kits(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.business_assets(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  PRIMARY KEY (kit_id, asset_id)
);

-- 5. Time-bound Equipment Allocations & Checkout/Return Ledger (overlap-checked on server)
CREATE TABLE IF NOT EXISTS public.asset_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.business_assets(id) ON DELETE CASCADE,
  kit_id uuid REFERENCES public.asset_kits(id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  shoot_id uuid REFERENCES public.studio_shoots(id) ON DELETE SET NULL,
  staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  purpose text NOT NULL DEFAULT '',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'checked_out', 'returned', 'damaged', 'cancelled')),
  checkout_note text NOT NULL DEFAULT '',
  return_note text NOT NULL DEFAULT '',
  checked_out_at timestamptz,
  returned_at timestamptz,
  deposit_amount numeric(12,2) NOT NULL DEFAULT 0,
  late_fee numeric(12,2) NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS idx_asset_alloc_biz_time ON public.asset_allocations(business_id, asset_id, start_at, end_at, status);

-- 6. Maintenance & Inspection Logs
CREATE TABLE IF NOT EXISTS public.asset_maintenance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.business_assets(id) ON DELETE CASCADE,
  log_kind text NOT NULL DEFAULT 'maintenance' CHECK (log_kind IN ('maintenance', 'inspection', 'damage', 'calibration', 'repair')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 240),
  cost numeric(12,2) NOT NULL DEFAULT 0,
  next_due_date date,
  performed_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_asset_maint_biz ON public.asset_maintenance_logs(business_id, asset_id, created_at DESC);

-- 7. Contracts, Agreements, Call Sheets, Warranties & Compliance Documents Vault
CREATE TABLE IF NOT EXISTS public.business_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  doc_kind text NOT NULL CHECK (doc_kind IN (
    'contract', 'agreement', 'quotation', 'work_order', 'job_card',
    'call_sheet', 'shot_list', 'warranty', 'certificate', 'license',
    'service_report', 'delivery_proof', 'design_proof', 'rental_agreement', 'other'
  )),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  media_asset_id uuid REFERENCES public.vps_media_assets(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'approved', 'signed', 'expired', 'archived')),
  expires_on date,
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_biz_docs_biz ON public.business_documents(business_id, doc_kind, status, expires_on);

-- Strict tenant-isolated RLS on all 6 new tables (anon completely revoked)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'business_assets',
    'asset_kits',
    'asset_kit_items',
    'asset_allocations',
    'asset_maintenance_logs',
    'business_documents'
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

NOTIFY pgrst, 'reload schema';
