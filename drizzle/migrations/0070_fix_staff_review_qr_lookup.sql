CREATE OR REPLACE FUNCTION public.review_qr_team_staff(_business_id text, _src text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q record; v_name text; v_role text;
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
    SELECT bt.name, bt.role INTO v_name, v_role FROM public.business_team bt
     WHERE bt.id = q.team_member_id AND bt.business_id = _business_id;
  END IF;
  IF v_name IS NULL THEN
    SELECT bt.name, bt.role INTO v_name, v_role FROM public.business_team bt
     WHERE bt.business_id = _business_id AND lower(trim(bt.name)) = lower(trim(q.label))
       AND (SELECT count(*) FROM public.business_team x
             WHERE x.business_id = _business_id AND lower(trim(x.name)) = lower(trim(q.label))) = 1;
  END IF;
  IF v_name IS NULL THEN RETURN jsonb_build_object('state', 'unlinked'); END IF;
  RETURN jsonb_build_object('state', 'ok', 'name', v_name, 'role', coalesce(v_role, ''));
END;
$$;
REVOKE ALL ON FUNCTION public.review_qr_team_staff(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.review_qr_team_staff(text, text) TO anon, authenticated, service_role;

-- Staff QR saved without a team member (older screens, renamed label): link to the one team member with that exact name.
CREATE OR REPLACE FUNCTION public.review_qr_autolink_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NEW.kind = 'staff' AND NEW.team_member_id IS NULL THEN
    SELECT (array_agg(bt.id))[1] INTO v_id FROM public.business_team bt
     WHERE bt.business_id = NEW.business_id AND lower(trim(bt.name)) = lower(trim(NEW.label))
    HAVING count(*) = 1;
    NEW.team_member_id := v_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS review_qr_autolink_team_trigger ON public.review_qr_codes;
CREATE TRIGGER review_qr_autolink_team_trigger
  BEFORE INSERT OR UPDATE OF kind, label, team_member_id ON public.review_qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.review_qr_autolink_team();

UPDATE public.review_qr_codes q
   SET team_member_id = m.id
  FROM (
    SELECT business_id, lower(trim(name)) AS n, (array_agg(id))[1] AS id
      FROM public.business_team GROUP BY business_id, lower(trim(name)) HAVING count(*) = 1
  ) m
 WHERE q.kind = 'staff' AND q.team_member_id IS NULL
   AND m.business_id = q.business_id AND m.n = lower(trim(q.label));