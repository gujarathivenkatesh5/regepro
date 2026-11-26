DROP POLICY "Visitors view public business details" ON public.businesses;

CREATE POLICY "Visitors view public business details"
ON public.businesses
FOR SELECT
TO anon
USING (
  setup_completed IS TRUE
  AND deleted_at IS NULL
  AND account_status NOT IN ('suspended', 'archived', 'inactive')
);