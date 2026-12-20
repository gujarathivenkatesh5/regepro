-- =============================================================================
-- ReviewGeniePro — Smart NFC Attendance, Location Restriction & Anti-Fraud System
-- Additive, idempotent. Reuses businesses, branches, staff_members, shifts,
-- attendance_records, attendance_corrections, and nfc_chips.
-- =============================================================================

-- 1. Strict per-branch attendance geofence & verification rules
CREATE TABLE IF NOT EXISTS public.attendance_location_rules (
  branch_id uuid PRIMARY KEY REFERENCES public.branches(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  radius_meters integer NOT NULL DEFAULT 50 CHECK (radius_meters BETWEEN 10 AND 5000),
  max_gps_accuracy_m integer NOT NULL DEFAULT 30 CHECK (max_gps_accuracy_m BETWEEN 5 AND 200),
  max_reading_age_sec integer NOT NULL DEFAULT 120 CHECK (max_reading_age_sec BETWEEN 10 AND 600),
  require_nfc boolean NOT NULL DEFAULT true,
  require_gps boolean NOT NULL DEFAULT true,
  is_field_zone boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_att_loc_rules_biz ON public.attendance_location_rules(business_id);

-- 2. Registered NFC attendance tags (stores SHA-256 hash only — never plaintext secret!)
CREATE TABLE IF NOT EXISTS public.attendance_nfc_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  tag_kind text NOT NULL DEFAULT 'sticker' CHECK (tag_kind IN ('sticker', 'card', 'keychain', 'reader')),
  tag_uid text NOT NULL CHECK (char_length(tag_uid) BETWEEN 4 AND 64),
  token_prefix text NOT NULL,
  token_secret_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  rotation_days integer NOT NULL DEFAULT 90 CHECK (rotation_days BETWEEN 1 AND 365),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, tag_uid)
);
CREATE INDEX IF NOT EXISTS idx_att_nfc_tags_biz ON public.attendance_nfc_tags(business_id, branch_id, status);

-- 3. Explicit employee-to-branch authorization assignments
CREATE TABLE IF NOT EXISTS public.employee_location_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.staff_members(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  assignment_kind text NOT NULL DEFAULT 'primary' CHECK (assignment_kind IN ('primary', 'secondary', 'temporary', 'field_zone')),
  valid_from date,
  valid_until date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, staff_id, branch_id)
);
CREATE INDEX IF NOT EXISTS idx_emp_loc_assign_biz ON public.employee_location_assignments(business_id, staff_id);

-- 4. One-time short-lived attendance challenges / dynamic QR tokens (replay-proof!)
CREATE TABLE IF NOT EXISTS public.attendance_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  staff_id uuid REFERENCES public.staff_members(id) ON DELETE CASCADE,
  nfc_tag_id uuid REFERENCES public.attendance_nfc_tags(id) ON DELETE SET NULL,
  token_type text NOT NULL CHECK (token_type IN ('nfc_challenge', 'dynamic_qr')),
  nonce_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'consumed', 'expired', 'revoked')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_att_tokens_biz ON public.attendance_tokens(business_id, status, expires_at);

-- 5. Immutable verification events (combined NFC + GPS + clock-in/out ledger)
CREATE TABLE IF NOT EXISTS public.attendance_verification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  nfc_tag_id uuid REFERENCES public.attendance_nfc_tags(id) ON DELETE SET NULL,
  token_id uuid REFERENCES public.attendance_tokens(id) ON DELETE SET NULL,
  action_kind text NOT NULL CHECK (action_kind IN ('clock_in', 'clock_out', 'break_start', 'break_end')),
  verification_method text NOT NULL CHECK (verification_method IN ('nfc_and_gps', 'dynamic_qr_and_gps', 'gps_field_only', 'manager_override')),
  decision text NOT NULL CHECK (decision IN ('accepted', 'rejected', 'flagged')),
  rejection_reason text NOT NULL DEFAULT '',
  distance_meters integer,
  gps_accuracy_m integer,
  nfc_verified boolean NOT NULL DEFAULT false,
  gps_verified boolean NOT NULL DEFAULT false,
  latitude double precision,
  longitude double precision,
  risk_flags text[] NOT NULL DEFAULT '{}'::text[],
  idempotency_key text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_att_verify_biz_time ON public.attendance_verification_events(business_id, occurred_at DESC);

-- 6. Anti-spoofing & attendance fraud risk review queue (never auto-penalizes!)
CREATE TABLE IF NOT EXISTS public.attendance_risk_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  staff_id uuid REFERENCES public.staff_members(id) ON DELETE SET NULL,
  flag_type text NOT NULL CHECK (flag_type IN (
    'mock_gps_indicator', 'stale_gps', 'insufficient_accuracy', 'implausible_travel',
    'unregistered_nfc', 'replayed_token', 'unauthorized_branch', 'outside_geofence', 'revoked_nfc'
  )),
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high')),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 300),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'dismissed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_att_risk_biz ON public.attendance_risk_events(business_id, review_status, created_at DESC);

-- Enable strict tenant-isolated RLS on all 6 tables (anon completely revoked)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'attendance_location_rules',
    'attendance_nfc_tags',
    'employee_location_assignments',
    'attendance_tokens',
    'attendance_verification_events',
    'attendance_risk_events'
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
