-- =============================================================================
-- 27-reallocate-business-id.sql
-- Idempotent patch allowing Master Admin (has_role(..., 'admin')) to deliberately
-- reallocate a previously purged/retired Business ID (and its original BIZ-... code)
-- when an inactive/unpaid removed business returns later.
-- Normal business creation continues rejecting retired IDs and generating random BIDs.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.assign_business_bid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tries int := 0;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.bid IS DISTINCT FROM OLD.bid THEN
      RAISE EXCEPTION 'The business ID (BID) is permanent and cannot be changed';
    END IF;
    RETURN NEW;
  END IF;

  -- Preserve the requested BID ONLY when explicitly enabled inside admin_reallocate_business_id().
  IF current_setting('app.reallocate_bid', true) = 'on'
     AND NEW.bid IS NOT NULL
     AND NEW.bid ~ '^BIZ-[A-HJ-NP-Z2-9]{8}$'
     AND NOT EXISTS (SELECT 1 FROM public.businesses WHERE bid = NEW.bid)
     AND NOT EXISTS (SELECT 1 FROM public.retired_bids WHERE bid = NEW.bid) THEN
    RETURN NEW;
  END IF;

  NEW.bid := public.random_bid();
  WHILE EXISTS (SELECT 1 FROM public.businesses WHERE bid = NEW.bid)
     OR EXISTS (SELECT 1 FROM public.retired_bids WHERE bid = NEW.bid) LOOP
    tries := tries + 1;
    IF tries > 20 THEN
      RAISE EXCEPTION 'Could not generate a unique business ID';
    END IF;
    NEW.bid := public.random_bid();
  END LOOP;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.assign_business_bid() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_reallocate_business_id(
  _business_id text,
  _bid text DEFAULT '',
  _name text DEFAULT '',
  _owner_email text DEFAULT '',
  _business_type text DEFAULT 'custom',
  _start_trial boolean DEFAULT false,
  _reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id text := upper(trim(coalesce(_business_id, '')));
  v_bid text := upper(trim(coalesce(_bid, '')));
  v_name text := trim(coalesce(_name, ''));
  v_email text := lower(trim(coalesce(_owner_email, '')));
  v_type text := coalesce(nullif(trim(_business_type), ''), 'custom');
  v_reason text := left(trim(coalesce(_reason, '')), 500);
  v_log record;
  v_final_bid text;
  v_sub_status text;
  v_demo_end date;
  v_was_retired boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only Master Admin can reallocate a removed Business ID';
  END IF;

  IF v_id !~ '^(?:[A-Z0-9]{10}|[A-Z0-9]{6})$' THEN
    RAISE EXCEPTION 'Enter a valid 10-character (or legacy 6-character) Business ID';
  END IF;

  IF char_length(v_reason) < 5 THEN
    RAISE EXCEPTION 'Give a reason (at least 5 characters) for reallocating this Business ID';
  END IF;

  IF EXISTS (SELECT 1 FROM public.businesses WHERE id = v_id) THEN
    RAISE EXCEPTION 'This Business ID is already present. Check active or Deleted items to restore it instead.';
  END IF;

  -- Recover last known public BID and name from deletion_audit_logs when not supplied.
  SELECT entity_public_id, entity_name
    INTO v_log
    FROM public.deletion_audit_logs
   WHERE entity_type = 'business'
     AND upper(entity_id) = v_id
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_bid = '' AND v_log.entity_public_id IS NOT NULL AND upper(v_log.entity_public_id) ~ '^BIZ-[A-HJ-NP-Z2-9]{8}$' THEN
    v_bid := upper(v_log.entity_public_id);
  END IF;

  IF v_bid <> '' AND v_bid !~ '^BIZ-[A-HJ-NP-Z2-9]{8}$' THEN
    RAISE EXCEPTION 'Public BID must match BIZ-XXXXXXXX format (or leave blank to generate/auto-restore).';
  END IF;

  IF v_bid <> '' AND EXISTS (SELECT 1 FROM public.businesses WHERE bid = v_bid) THEN
    RAISE EXCEPTION 'That BIZ code (%) is already in use by another active business.', v_bid;
  END IF;

  IF v_name = '' THEN
    v_name := coalesce(nullif(trim(v_log.entity_name), ''), 'Restored Business ' || v_id);
  END IF;

  IF v_email <> '' AND v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'Enter a valid owner email address or leave it blank.';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.retired_business_ids WHERE id = v_id) INTO v_was_retired;

  DELETE FROM public.retired_business_ids WHERE id = v_id;
  IF v_bid <> '' THEN
    DELETE FROM public.retired_bids WHERE bid = v_bid;
  END IF;

  v_sub_status := CASE WHEN _start_trial THEN 'demo' ELSE 'inactive' END;
  v_demo_end := CASE WHEN _start_trial THEN (current_date + 7) ELSE NULL END;

  PERFORM set_config('app.reallocate_bid', 'on', true);

  IF v_bid <> '' THEN
    INSERT INTO public.businesses (
      id, bid, name, business_type, account_status, subscription_status, demo_end_date, setup_completed
    ) VALUES (
      v_id, v_bid, left(v_name, 120), v_type, 'active', v_sub_status, v_demo_end, false
    )
    RETURNING bid INTO v_final_bid;
  ELSE
    INSERT INTO public.businesses (
      id, name, business_type, account_status, subscription_status, demo_end_date, setup_completed
    ) VALUES (
      v_id, left(v_name, 120), v_type, 'active', v_sub_status, v_demo_end, false
    )
    RETURNING bid INTO v_final_bid;
  END IF;

  PERFORM set_config('app.reallocate_bid', 'off', true);

  IF v_email <> '' THEN
    INSERT INTO public.business_owners (business_id, email)
    VALUES (v_id, v_email)
    ON CONFLICT DO NOTHING;
  END IF;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (
    auth.uid(),
    v_id,
    'business.id_reallocated',
    jsonb_build_object(
      'id', v_id,
      'bid', v_final_bid,
      'name', v_name,
      'owner_email', NULLIF(v_email, ''),
      'business_type', v_type,
      'start_trial', _start_trial,
      'was_retired', v_was_retired,
      'reason', v_reason
    )
  );

  RETURN jsonb_build_object(
    'id', v_id,
    'bid', v_final_bid,
    'name', v_name,
    'owner_email', NULLIF(v_email, ''),
    'subscription_status', v_sub_status,
    'was_retired', v_was_retired
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.admin_reallocate_business_id(text, text, text, text, text, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_reallocate_business_id(text, text, text, text, text, boolean, text) TO authenticated;
