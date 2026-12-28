-- Additive, idempotent VPS Postgres overlay for CRM Lead Soft-Delete, DNC holds,
-- draft history, saved mixes, custom actions, and exact hourly AI remaining count.
-- NOTE: Do NOT edit supabase/migrations/ or drizzle/ (Lovable manages those).
-- Apply this overlay manually on VPS or request the equivalent additive migration in Lovable.

BEGIN;

-- 1) Optional native soft-delete columns on public.leads (existing rows stay NULL = active).
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS deleted_by uuid NULL,
  ADD COLUMN IF NOT EXISTS deleted_reason text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_leads_business_active
  ON public.leads (business_id, status, created_at DESC)
  WHERE deleted_at IS NULL;

-- 2) Persistent DNC hash table so delete + re-add cannot clear Do Not Contact even across DB triggers/imports.
CREATE TABLE IF NOT EXISTS public.crm_lead_dnc_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  contact_hash text NOT NULL,
  reason text NOT NULL DEFAULT 'Do Not Contact preserved across lead deletion',
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, contact_hash)
);

ALTER TABLE public.crm_lead_dnc_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_lead_dnc_keys_service_all ON public.crm_lead_dnc_keys;
CREATE POLICY crm_lead_dnc_keys_service_all
  ON public.crm_lead_dnc_keys
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3) Ensure permanent delete of a lead detaches shared customer activities and quotations.
--    (App server function permanentDeleteLeads already performs this explicitly.)
ALTER TABLE public.crm_activities
  DROP CONSTRAINT IF EXISTS crm_activities_lead_id_fkey;
ALTER TABLE public.crm_activities
  ADD CONSTRAINT crm_activities_lead_id_fkey
  FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE SET NULL;

ALTER TABLE public.quotations
  DROP CONSTRAINT IF EXISTS quotations_lead_id_fkey;
ALTER TABLE public.quotations
  ADD CONSTRAINT quotations_lead_id_fkey
  FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE SET NULL;

-- 4) Optional read helper for exact per-user hourly CRM AI quota remaining (40/user/hour).
CREATE OR REPLACE FUNCTION public.crm_ai_remaining(_business_id text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT GREATEST(
    0,
    40 - COALESCE((
      SELECT count(*)::integer
      FROM public.audit_logs
      WHERE actor_id = auth.uid()
        AND action = 'crm.ai.request'
        AND created_at >= now() - interval '60 minutes'
    ), 0)
  );
$$;

REVOKE ALL ON FUNCTION public.crm_ai_remaining(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_ai_remaining(text) TO authenticated, service_role;

COMMIT;
