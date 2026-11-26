ALTER TABLE public.business_services
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.business_services_department_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.department_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.departments d
       WHERE d.id = NEW.department_id AND d.business_id = NEW.business_id
    ) THEN
      RAISE EXCEPTION 'Department does not belong to this business';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS business_services_department_guard_trigger ON public.business_services;
CREATE TRIGGER business_services_department_guard_trigger
  BEFORE INSERT OR UPDATE OF department_id, business_id ON public.business_services
  FOR EACH ROW EXECUTE FUNCTION public.business_services_department_guard();

ALTER TABLE public.review_qr_codes
  ADD COLUMN IF NOT EXISTS staff_member_id UUID REFERENCES public.staff_members(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.review_qr_staff_member_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.staff_member_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.staff_members sm
       WHERE sm.id = NEW.staff_member_id AND sm.business_id = NEW.business_id
    ) THEN
      RAISE EXCEPTION 'Staff member does not belong to this business';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS review_qr_staff_member_guard_trigger ON public.review_qr_codes;
CREATE TRIGGER review_qr_staff_member_guard_trigger
  BEFORE INSERT OR UPDATE OF staff_member_id, business_id ON public.review_qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.review_qr_staff_member_guard();

CREATE OR REPLACE FUNCTION public.review_qr_team_staff(_business_id text, _src text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  q record;
  v_name text;
  v_role text;
  v_dept_id uuid;
  v_dept_name text;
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
  IF q.staff_member_id IS NOT NULL THEN
    SELECT sm.full_name, coalesce(nullif(sm.designation, ''), sm.job_title, ''), sm.department_id, coalesce(d.name, '')
      INTO v_name, v_role, v_dept_id, v_dept_name
      FROM public.staff_members sm
      LEFT JOIN public.departments d ON d.id = sm.department_id AND d.business_id = _business_id
     WHERE sm.id = q.staff_member_id AND sm.business_id = _business_id;
  END IF;
  IF v_name IS NULL AND q.team_member_id IS NOT NULL THEN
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
  RETURN jsonb_build_object(
    'state', 'ok',
    'name', v_name,
    'role', coalesce(v_role, ''),
    'department_id', v_dept_id,
    'department_name', coalesce(v_dept_name, '')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.review_qr_team_staff(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.review_qr_team_staff(text, text) TO anon, authenticated, service_role;