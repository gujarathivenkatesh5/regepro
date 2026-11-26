-- 1. Additive archive/soft-delete/recovery columns on businesses, business_groups, branches, staff_members, organization_departments
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_type text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_reference_id text;

ALTER TABLE public.business_groups
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS deletion_type text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz,
  ADD COLUMN IF NOT EXISTS status_before_delete text,
  ADD COLUMN IF NOT EXISTS deletion_reference_id text;

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_reference_id text;

ALTER TABLE public.staff_members
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  ADD COLUMN IF NOT EXISTS recovery_until timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_reference_id text;

ALTER TABLE public.organization_departments
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text;

-- 2. Immutable deletion_audit_logs table
CREATE TABLE IF NOT EXISTS public.deletion_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id text NOT NULL UNIQUE DEFAULT ('DEL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  entity_public_id text,
  entity_name text NOT NULL,
  action text NOT NULL,
  reason text NOT NULL DEFAULT '',
  previous_status text,
  actor_id uuid,
  actor_email text,
  impact_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.deletion_audit_logs TO authenticated;
GRANT ALL ON public.deletion_audit_logs TO service_role;

ALTER TABLE public.deletion_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read deletion audit logs" ON public.deletion_audit_logs;
CREATE POLICY "Admins can read deletion audit logs"
  ON public.deletion_audit_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can insert deletion audit logs" ON public.deletion_audit_logs;
CREATE POLICY "Admins can insert deletion audit logs"
  ON public.deletion_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 3. Custom SVG icon registry table
CREATE TABLE IF NOT EXISTS public.svg_icon_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  icon_key text NOT NULL UNIQUE,
  label text NOT NULL,
  category text NOT NULL DEFAULT 'business',
  style text NOT NULL DEFAULT 'outline',
  svg_markup text NOT NULL,
  mapped_targets text[] NOT NULL DEFAULT '{}',
  version integer NOT NULL DEFAULT 1,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.svg_icon_assets TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.svg_icon_assets TO authenticated;
GRANT ALL ON public.svg_icon_assets TO service_role;

ALTER TABLE public.svg_icon_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read svg icon assets" ON public.svg_icon_assets;
CREATE POLICY "Anyone can read svg icon assets"
  ON public.svg_icon_assets FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can manage svg icon assets" ON public.svg_icon_assets;
CREATE POLICY "Admins can manage svg icon assets"
  ON public.svg_icon_assets FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));