-- =============================================================================
-- ReviewGeniePro — Loyalty Counter Live Rotating QR Terminals
-- Enables counter tablets/TVs to display auto-rotating HMAC-signed QR codes
-- so customers earn stamps/visits/challenge check-ins by scanning with their
-- phone camera — preventing screenshot reuse and duplicate check-ins.
-- Zero anon direct table access (public display & claim go through server fns).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.loyalty_counter_terminals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  program_kind text NOT NULL DEFAULT 'stamp' CHECK (program_kind IN ('stamp', 'spin', 'challenge')),
  program_id uuid,
  display_key text NOT NULL UNIQUE,
  display_key_hash text NOT NULL UNIQUE,
  signing_secret text NOT NULL DEFAULT encode(gen_random_bytes(32), 'hex'),
  rotation_seconds integer NOT NULL DEFAULT 30 CHECK (rotation_seconds IN (15, 30, 60)),
  cooldown_hours integer NOT NULL DEFAULT 6 CHECK (cooldown_hours BETWEEN 0 AND 168),
  is_active boolean NOT NULL DEFAULT true,
  archived_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_counter_term_biz ON public.loyalty_counter_terminals(business_id, archived_at);
CREATE INDEX IF NOT EXISTS idx_loyalty_counter_term_hash ON public.loyalty_counter_terminals(display_key_hash);

CREATE TABLE IF NOT EXISTS public.loyalty_counter_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  terminal_id uuid NOT NULL REFERENCES public.loyalty_counter_terminals(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  phone_key text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  program_kind text NOT NULL CHECK (program_kind IN ('stamp', 'spin', 'challenge')),
  program_id uuid,
  token_bucket bigint NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted', 'rejected', 'duplicate')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_counter_scans_biz ON public.loyalty_counter_scans(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loyalty_counter_scans_dedup ON public.loyalty_counter_scans(terminal_id, phone_key, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_counter_bucket_claim
  ON public.loyalty_counter_scans(terminal_id, phone_key, token_bucket)
  WHERE outcome = 'accepted';

ALTER TABLE public.loyalty_counter_terminals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_counter_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "loyalty_counter_term_manage" ON public.loyalty_counter_terminals;
CREATE POLICY "loyalty_counter_term_manage" ON public.loyalty_counter_terminals
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.can_manage_business(business_id)
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.can_manage_business(business_id)
  );

DROP POLICY IF EXISTS "loyalty_counter_scans_read" ON public.loyalty_counter_scans;
CREATE POLICY "loyalty_counter_scans_read" ON public.loyalty_counter_scans
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.can_manage_business(business_id)
  );

REVOKE ALL ON public.loyalty_counter_terminals FROM anon;
REVOKE ALL ON public.loyalty_counter_scans FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.loyalty_counter_terminals TO authenticated;
GRANT SELECT ON public.loyalty_counter_scans TO authenticated;
GRANT ALL ON public.loyalty_counter_terminals TO service_role;
GRANT ALL ON public.loyalty_counter_scans TO service_role;

NOTIFY pgrst, 'reload schema';
