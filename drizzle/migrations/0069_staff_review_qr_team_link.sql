ALTER TABLE public.review_qr_codes
  ADD COLUMN IF NOT EXISTS team_member_id uuid REFERENCES public.business_team(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.review_qr_destination_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.destination_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.review_platforms rp WHERE rp.id = NEW.destination_id AND rp.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'The selected review destination does not belong to this business';
  END IF;
  IF NEW.kind = 'review_destination' AND NEW.destination_id IS NULL AND NEW.label = '' THEN
    RAISE EXCEPTION 'Name this review QR code';
  END IF;
  IF NEW.team_member_id IS NOT NULL AND (NEW.kind <> 'staff' OR NOT EXISTS (
    SELECT 1 FROM public.business_team t WHERE t.id = NEW.team_member_id AND t.business_id = NEW.business_id
  )) THEN
    RAISE EXCEPTION 'The selected staff member does not belong to this business';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS review_qr_destination_guard_trigger ON public.review_qr_codes;
CREATE TRIGGER review_qr_destination_guard_trigger
  BEFORE INSERT OR UPDATE OF business_id, destination_id, kind, label, team_member_id ON public.review_qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.review_qr_destination_guard();

-- Link existing staff QR codes to the one team member with exactly the same name.
UPDATE public.review_qr_codes q
   SET team_member_id = m.id
  FROM (
    SELECT business_id, lower(trim(name)) AS n, (array_agg(id))[1] AS id
      FROM public.business_team GROUP BY business_id, lower(trim(name)) HAVING count(*) = 1
  ) m
 WHERE q.kind = 'staff' AND q.team_member_id IS NULL
   AND m.business_id = q.business_id AND m.n = lower(trim(q.label));

-- Public: which team member a staff review QR (?src=<code>) points to. Returns only name/role (already public).
CREATE OR REPLACE FUNCTION public.review_qr_team_staff(_business_id text, _src text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q record; t record;
BEGIN
  IF _business_id IS NULL OR _src IS NULL OR _src !~ '^[a-z0-9-]{2,40}$' THEN RETURN NULL; END IF;
  SELECT r.* INTO q FROM public.review_qr_codes r
   WHERE r.business_id = _business_id AND r.code = _src AND r.kind = 'staff';
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = _business_id AND b.account_status IN ('suspended','archived')) THEN
    RETURN NULL;
  END IF;
  IF NOT q.active OR q.deleted_at IS NOT NULL OR q.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('state', 'inactive');
  END IF;
  IF q.team_member_id IS NOT NULL THEN
    SELECT bt.name, bt.role INTO t FROM public.business_team bt WHERE bt.id = q.team_member_id AND bt.business_id = _business_id;
  END IF;
  IF t.name IS NULL THEN
    SELECT bt.name, bt.role INTO t FROM public.business_team bt
     WHERE bt.business_id = _business_id AND lower(trim(bt.name)) = lower(trim(q.label))
       AND (SELECT count(*) FROM public.business_team x WHERE x.business_id = _business_id AND lower(trim(x.name)) = lower(trim(q.label))) = 1;
  END IF;
  IF t.name IS NULL THEN RETURN jsonb_build_object('state', 'unlinked'); END IF;
  RETURN jsonb_build_object('state', 'ok', 'name', t.name, 'role', coalesce(t.role, ''));
END;
$$;
REVOKE ALL ON FUNCTION public.review_qr_team_staff(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.review_qr_team_staff(text, text) TO anon, authenticated, service_role;