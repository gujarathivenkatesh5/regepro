CREATE OR REPLACE FUNCTION public.enforce_branch_type_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE lim int; cnt int;
BEGIN
  IF OLD.location_type IN ('service_area','online') AND NEW.location_type NOT IN ('service_area','online') THEN
    lim := public.business_limit(NEW.business_id, 'branches');
    SELECT count(*) INTO cnt FROM public.branches WHERE business_id = NEW.business_id AND id <> NEW.id AND location_type NOT IN ('service_area','online');
    IF lim IS NOT NULL AND cnt >= lim THEN
      RAISE EXCEPTION 'Plan limit reached for branches: your plan allows %. Ask your admin to upgrade.', lim;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS branches_plan_limit_type ON public.branches;
CREATE TRIGGER branches_plan_limit_type BEFORE UPDATE OF location_type ON public.branches FOR EACH ROW EXECUTE FUNCTION public.enforce_branch_type_limit();