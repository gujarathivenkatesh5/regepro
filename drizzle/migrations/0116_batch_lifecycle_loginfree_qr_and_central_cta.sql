-- A. Smart Connect batch lifecycle
ALTER TABLE public.smart_batches
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid;
CREATE INDEX IF NOT EXISTS smart_batches_live_idx ON public.smart_batches(created_at DESC, id) WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.smart_batch_manage(_batch uuid, _action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.smart_batches; live int; protected int; total_refs int; ids uuid[]; res jsonb; removed int := 0;
BEGIN
  IF NOT public.has_platform_permission('smart_connect.manage') THEN RAISE EXCEPTION 'Only Smart Connect admins can manage batches'; END IF;
  IF _action NOT IN ('delete','delete_unclaimed','archive','unarchive') THEN RAISE EXCEPTION 'Unknown batch action'; END IF;
  SELECT * INTO b FROM public.smart_batches WHERE id = _batch FOR UPDATE;
  IF NOT FOUND OR b.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This batch has already been deleted.'; END IF;
  SELECT count(*) FILTER (WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL),
         count(*) FILTER (WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL AND (business_id IS NOT NULL OR status = 'active')),
         count(*)
    INTO live, protected, total_refs FROM public.smart_codes WHERE batch_id = _batch;
  IF _action = 'archive' THEN
    IF b.archived_at IS NOT NULL THEN RAISE EXCEPTION 'This batch is already archived.'; END IF;
    UPDATE public.smart_batches SET archived_at = now(), archived_by = auth.uid() WHERE id = _batch;
    res := jsonb_build_object('result','archived','codesKept',live);
  ELSIF _action = 'unarchive' THEN
    IF b.archived_at IS NULL THEN RAISE EXCEPTION 'This batch is not archived.'; END IF;
    UPDATE public.smart_batches SET archived_at = NULL, archived_by = NULL WHERE id = _batch;
    res := jsonb_build_object('result','restored','codesKept',live);
  ELSIF _action = 'delete_unclaimed' THEN
    IF protected > 0 THEN
      RAISE EXCEPTION '% QR code(s) in this batch are live or assigned to a business, so they are protected. Use "Delete batch only" to keep every code, or unassign them first.', protected;
    END IF;
    SELECT array_agg(id) INTO ids FROM public.smart_codes WHERE batch_id = _batch AND deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL;
    IF ids IS NOT NULL THEN
      PERFORM public.smart_codes_bulk(ids, 'soft_delete', left('Deleted with batch ' || b.name, 300));
      removed := array_length(ids, 1);
    END IF;
    UPDATE public.smart_batches SET deleted_at = now(), deleted_by = auth.uid() WHERE id = _batch;
    res := jsonb_build_object('result','deleted','codesDeleted',removed,'codesKept',0);
  ELSE
    IF total_refs = 0 AND NOT EXISTS (SELECT 1 FROM public.retired_smart_codes WHERE batch_id = _batch) THEN
      DELETE FROM public.smart_batches WHERE id = _batch;
      res := jsonb_build_object('result','deleted','codesKept',0,'recordRemoved',true);
    ELSE
      UPDATE public.smart_batches SET deleted_at = now(), deleted_by = auth.uid() WHERE id = _batch;
      res := jsonb_build_object('result','deleted','codesKept',live,'recordRemoved',false);
    END IF;
  END IF;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (auth.uid(), NULL, 'smart_batch.' || _action, jsonb_build_object('batch', _batch, 'name', b.name) || res);
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.smart_batch_manage(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.smart_batch_manage(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.smart_batch_stats()
 RETURNS TABLE(batch_id uuid, total bigint, active bigint, assigned bigint, printed bigint, archived bigint, deleted bigint, retired bigint, purged bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT b.id,
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.status='active' AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.business_id IS NOT NULL AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.printed_at IS NOT NULL AND c.deleted_at IS NULL AND c.removed_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.removed_mode='archived' AND c.deleted_at IS NULL AND c.retired_at IS NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.deleted_at IS NOT NULL),
 (SELECT count(*) FROM public.smart_codes c WHERE c.batch_id=b.id AND c.retired_at IS NOT NULL AND c.deleted_at IS NULL),
 (SELECT count(*) FROM public.retired_smart_codes t WHERE t.batch_id=b.id) FROM public.smart_batches b WHERE b.deleted_at IS NULL AND public.has_platform_permission('smart_connect.manage'); $function$;

-- B. Login-free activation and private management links
ALTER TABLE public.bulk_qr_settings ADD COLUMN IF NOT EXISTS manage_days integer NOT NULL DEFAULT 180 CHECK (manage_days BETWEEN 7 AND 730);

CREATE TABLE public.bulk_qr_manage_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES public.bulk_qr_inventory(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  origin text NOT NULL CHECK (origin IN ('registration','rotation','admin')),
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_used_at timestamptz
);
CREATE INDEX bulk_qr_manage_links_inventory ON public.bulk_qr_manage_links(inventory_id);
GRANT ALL ON public.bulk_qr_manage_links TO service_role;
ALTER TABLE public.bulk_qr_manage_links ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.bulk_qr_attempts (
  id bigserial PRIMARY KEY,
  visitor text NOT NULL,
  action text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bulk_qr_attempts_lookup ON public.bulk_qr_attempts(visitor, action, at);
GRANT ALL ON public.bulk_qr_attempts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.bulk_qr_attempts_id_seq TO service_role;
ALTER TABLE public.bulk_qr_attempts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.bulk_qr_allow(_visitor text, _action text, _limit int, _minutes int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('bulk-qr-rate:' || _visitor || ':' || _action, 0));
  DELETE FROM public.bulk_qr_attempts WHERE visitor = _visitor AND action = _action AND at < now() - interval '1 day';
  SELECT count(*) INTO n FROM public.bulk_qr_attempts WHERE visitor = _visitor AND action = _action AND at > now() - make_interval(mins => _minutes);
  IF n >= _limit THEN RETURN false; END IF;
  INSERT INTO public.bulk_qr_attempts(visitor, action) VALUES (_visitor, _action);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_allow(text, text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_allow(text, text, int, int) TO service_role;

CREATE OR REPLACE FUNCTION public.bulk_qr_activate_public(_qr text, _hash text, _data jsonb, _manage_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions' AS $$
DECLARE q public.bulk_qr_inventory; c public.bulk_qr_campaigns; s public.bulk_qr_settings; business_key text; v_bid text;
  v_trial boolean := coalesce((_data->>'trialConsent')::boolean, false); v_product text := _data->>'product'; v_dest text := _data->>'destination';
  v_mobile text := coalesce(_data->>'mobile',''); v_email text := lower(trim(coalesce(_data->>'email',''))); n int; v_expires timestamptz;
BEGIN
  IF _manage_hash IS NULL OR _manage_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid management key'; END IF;
  IF v_product IS NULL OR v_product NOT IN ('basic','smart') OR v_dest IS NULL OR v_dest NOT IN ('webpage','google')
     OR length(trim(coalesce(_data->>'name',''))) < 2 OR v_mobile !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Invalid registration details'; END IF;
  IF coalesce((_data->>'consent')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'Accept the terms and privacy notice to continue'; END IF;
  IF v_product = 'smart' AND v_dest <> 'webpage' THEN RAISE EXCEPTION 'Smart AI uses its branded review experience'; END IF;
  IF v_dest = 'google' AND coalesce(_data->>'googleReview','') !~ '^https://(search\.google\.com/local/writereview\?|g\.page/r/[^/]+/review)' THEN RAISE EXCEPTION 'Enter a Google review invitation link'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bulk-qr-mobile:' || v_mobile, 0));
  SELECT count(*) INTO n FROM public.bulk_qr_inventory WHERE business_id IS NOT NULL AND draft->>'mobile' = v_mobile;
  IF n >= 5 THEN RAISE EXCEPTION 'Contact support to register additional businesses'; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE qr_id = _qr AND token_hash = _hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
  IF q.business_id IS NOT NULL OR q.status NOT IN ('available','shared','opened','registration_started') OR q.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This QR is already claimed or unavailable'; END IF;
  SELECT ca.* INTO c FROM public.bulk_qr_batches ba JOIN public.bulk_qr_campaigns ca ON ca.id = ba.campaign_id WHERE ba.id = q.batch_id;
  IF c.status <> 'active' OR (c.expires_at IS NOT NULL AND c.expires_at <= now()) THEN RAISE EXCEPTION 'Invitation paused or expired'; END IF;
  SELECT * INTO s FROM public.bulk_qr_settings WHERE id = 1;
  IF v_trial AND (v_product <> 'smart' OR s.trial_days = 0 OR EXISTS (SELECT 1 FROM public.bulk_qr_inventory WHERE trial_started_at IS NOT NULL AND draft->>'mobile' = v_mobile)) THEN
    RAISE EXCEPTION 'Free trial unavailable for this mobile number';
  END IF;
  LOOP business_key := upper(substr(encode(gen_random_bytes(8),'hex'),1,10));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = business_key) AND NOT EXISTS (SELECT 1 FROM public.retired_business_ids WHERE id = business_key);
  END LOOP;
  INSERT INTO public.businesses(id,name,business_type,owner_name,phone,whatsapp,business_email,city,location,state,district,address,description,website,maps_direction_link,manual_review_url,logo_url,account_status,subscription_status,demo_end_date,setup_completed)
  VALUES (business_key,left(trim(_data->>'name'),200),left(_data->>'category',60),left(coalesce(_data->>'owner',''),100),v_mobile,coalesce(_data->>'whatsapp',''),v_email,left(_data->>'city',100),left(_data->>'city',100),left(_data->>'state',100),left(_data->>'district',100),left(_data->>'address',300),left(coalesce(_data->>'description',''),1000),coalesce(_data->>'website',''),coalesce(_data->>'maps',''),coalesce(_data->>'googleReview',''),coalesce(_data->>'logo',''),'active',
    CASE WHEN v_trial THEN 'demo'::public.subscription_status WHEN v_product = 'basic' THEN 'active'::public.subscription_status ELSE 'inactive'::public.subscription_status END,
    CASE WHEN v_trial THEN current_date + s.trial_days ELSE NULL END, true)
  RETURNING businesses.bid INTO v_bid;
  IF v_email <> '' THEN INSERT INTO public.business_owners(business_id, email) VALUES (business_key, v_email); END IF;
  INSERT INTO public.business_plans(business_id, plan_id, updated_by) VALUES (business_key, CASE WHEN v_trial THEN 'trial' ELSE 'qr_basic' END, NULL);
  UPDATE public.bulk_qr_inventory SET business_id = business_key, owner_id = NULL, product = v_product, destination = v_dest, google_url = coalesce(_data->>'googleReview',''),
    status = 'activated', claimed_at = now(), activated_at = now(), trial_started_at = CASE WHEN v_trial THEN now() END, draft = _data, draft_owner = NULL, draft_until = NULL WHERE id = q.id;
  v_expires := now() + make_interval(days => s.manage_days);
  INSERT INTO public.bulk_qr_manage_links(inventory_id, token_hash, origin, expires_at) VALUES (q.id, _manage_hash, 'registration', v_expires);
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (q.id, 'activated', NULL, jsonb_build_object('product', v_product, 'trial', v_trial, 'bid', v_bid, 'loginFree', true));
  INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (NULL, business_key, 'bulk_qr.activated', jsonb_build_object('qrId', q.qr_id, 'product', v_product, 'trial', v_trial, 'loginFree', true));
  RETURN jsonb_build_object('qrId', q.qr_id, 'businessBid', v_bid, 'product', v_product, 'destination', v_dest, 'googleUrl', coalesce(_data->>'googleReview',''), 'trial', v_trial, 'trialEnds', CASE WHEN v_trial THEN current_date + s.trial_days END, 'manageExpires', v_expires);
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_activate_public(text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_activate_public(text, text, jsonb, text) TO service_role;

CREATE OR REPLACE FUNCTION public.bulk_qr_manage_get(_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.bulk_qr_manage_links; q public.bulk_qr_inventory; b public.businesses;
BEGIN
  SELECT * INTO l FROM public.bulk_qr_manage_links WHERE token_hash = _hash AND revoked_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = l.inventory_id AND deleted_at IS NULL;
  IF NOT FOUND OR q.business_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO b FROM public.businesses WHERE id = q.business_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.bulk_qr_manage_links SET last_used_at = now() WHERE id = l.id;
  RETURN jsonb_build_object('expiresAt', l.expires_at, 'qrId', q.qr_id, 'status', q.status, 'product', q.product, 'destination', q.destination, 'googleUrl', q.google_url,
    'trialStarted', q.trial_started_at, 'activatedAt', q.activated_at,
    'business', jsonb_build_object('bid', b.bid, 'name', b.name, 'description', b.description, 'phone', b.phone, 'whatsapp', b.whatsapp, 'address', b.address, 'website', b.website, 'logo', b.logo_url,
      'accountStatus', b.account_status, 'subscription', b.subscription_status, 'trialEnds', b.demo_end_date));
END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_manage_save(_hash text, _data jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.bulk_qr_manage_links; q public.bulk_qr_inventory; n int;
BEGIN
  SELECT * INTO l FROM public.bulk_qr_manage_links WHERE token_hash = _hash AND revoked_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN RAISE EXCEPTION 'This management link has expired or was switched off'; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = l.inventory_id AND deleted_at IS NULL AND status = 'activated' FOR UPDATE;
  IF NOT FOUND OR q.business_id IS NULL THEN RAISE EXCEPTION 'This QR is not active'; END IF;
  IF length(trim(coalesce(_data->>'name',''))) < 2 OR coalesce(_data->>'phone','') !~ '^[6-9][0-9]{9}$' OR length(trim(coalesce(_data->>'address',''))) < 5
     OR (coalesce(_data->>'website','') <> '' AND _data->>'website' !~ '^https://') THEN RAISE EXCEPTION 'Check the business details'; END IF;
  UPDATE public.businesses SET name = left(trim(_data->>'name'),200), description = left(coalesce(_data->>'description',''),1000), phone = _data->>'phone',
    address = left(trim(_data->>'address'),300), website = left(coalesce(_data->>'website',''),500), whatsapp = left(coalesce(_data->>'whatsapp',''),15)
   WHERE id = q.business_id AND deleted_at IS NULL AND account_status = 'active';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Business could not be updated'; END IF;
  UPDATE public.bulk_qr_manage_links SET last_used_at = now() WHERE id = l.id;
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (q.id, 'webpage_edited', NULL, jsonb_build_object('via', 'management_link'));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_manage_rotate(_hash text, _new_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.bulk_qr_manage_links; s public.bulk_qr_settings; v_expires timestamptz;
BEGIN
  IF _new_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid management key'; END IF;
  SELECT * INTO l FROM public.bulk_qr_manage_links WHERE token_hash = _hash AND revoked_at IS NULL AND expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This management link has expired or was switched off'; END IF;
  SELECT * INTO s FROM public.bulk_qr_settings WHERE id = 1;
  UPDATE public.bulk_qr_manage_links SET revoked_at = now() WHERE id = l.id;
  v_expires := now() + make_interval(days => s.manage_days);
  INSERT INTO public.bulk_qr_manage_links(inventory_id, token_hash, origin, expires_at) VALUES (l.inventory_id, _new_hash, 'rotation', v_expires);
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (l.inventory_id, 'manage_link_rotated', NULL, '{}'::jsonb);
  RETURN jsonb_build_object('expiresAt', v_expires);
END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_manage_revoke(_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.bulk_qr_manage_links;
BEGIN
  UPDATE public.bulk_qr_manage_links SET revoked_at = now() WHERE token_hash = _hash AND revoked_at IS NULL RETURNING * INTO l;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (l.inventory_id, 'manage_link_revoked', NULL, '{}'::jsonb);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_admin_manage_link(_inventory uuid, _new_hash text, _actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.bulk_qr_inventory; s public.bulk_qr_settings; v_expires timestamptz; n int;
BEGIN
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = _inventory AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR q.business_id IS NULL THEN RAISE EXCEPTION 'Only activated QR codes have management links'; END IF;
  UPDATE public.bulk_qr_manage_links SET revoked_at = now() WHERE inventory_id = _inventory AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF _new_hash IS NOT NULL THEN
    IF _new_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid management key'; END IF;
    SELECT * INTO s FROM public.bulk_qr_settings WHERE id = 1;
    v_expires := now() + make_interval(days => s.manage_days);
    INSERT INTO public.bulk_qr_manage_links(inventory_id, token_hash, origin, actor_id, expires_at) VALUES (_inventory, _new_hash, 'admin', _actor, v_expires);
  END IF;
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (_inventory, CASE WHEN _new_hash IS NULL THEN 'manage_links_revoked' ELSE 'manage_link_issued' END, _actor, jsonb_build_object('revoked', n));
  INSERT INTO public.audit_logs(actor_id, business_id, action, details) VALUES (_actor, q.business_id, CASE WHEN _new_hash IS NULL THEN 'bulk_qr.manage_links_revoked' ELSE 'bulk_qr.manage_link_issued' END, jsonb_build_object('qrId', q.qr_id, 'revoked', n));
  RETURN jsonb_build_object('expiresAt', v_expires, 'revoked', n);
END $$;

REVOKE ALL ON FUNCTION public.bulk_qr_manage_get(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_manage_save(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_manage_rotate(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_manage_revoke(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_admin_manage_link(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_manage_get(text), public.bulk_qr_manage_save(text, jsonb), public.bulk_qr_manage_rotate(text, text), public.bulk_qr_manage_revoke(text), public.bulk_qr_admin_manage_link(uuid, text, uuid) TO service_role;

-- C. One central platform support CTA
ALTER TABLE public.brand_settings
  ADD COLUMN IF NOT EXISTS cta_text text NOT NULL DEFAULT 'Need business growth support? Call 8885288817',
  ADD COLUMN IF NOT EXISTS cta_attribution text NOT NULL DEFAULT 'Powered by Business Growth OS',
  ADD COLUMN IF NOT EXISTS cta_style text NOT NULL DEFAULT 'compact',
  ADD COLUMN IF NOT EXISTS cta_placement text NOT NULL DEFAULT 'footer',
  ADD COLUMN IF NOT EXISTS cta_show_mobile boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cta_show_desktop boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS cta_version integer NOT NULL DEFAULT 1;

UPDATE public.brand_settings SET brand_name = 'Business Growth OS', show_on_customer_pages = true,
  whatsapp_message = replace(whatsapp_message, 'ReviewGeniePro', 'Business Growth OS') WHERE id = 1;

ALTER TABLE public.brand_settings ADD CONSTRAINT brand_settings_cta_style_check CHECK (cta_style IN ('compact','card'));
ALTER TABLE public.brand_settings ADD CONSTRAINT brand_settings_cta_placement_check CHECK (cta_placement IN ('footer','after_content'));

CREATE OR REPLACE FUNCTION public.brand_settings_cta_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.primary_phone !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Platform support number must be a 10-digit Indian mobile number'; END IF;
  IF length(trim(NEW.brand_name)) < 2 THEN RAISE EXCEPTION 'Platform name is required'; END IF;
  IF length(trim(NEW.cta_text)) NOT BETWEEN 10 AND 200 OR position(NEW.primary_phone IN NEW.cta_text) = 0 THEN
    RAISE EXCEPTION 'The support message must include the support number %', NEW.primary_phone;
  END IF;
  IF length(trim(NEW.cta_attribution)) NOT BETWEEN 5 AND 100 THEN RAISE EXCEPTION 'Footer attribution must be 5–100 characters'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.cta_text, NEW.cta_attribution, NEW.cta_style, NEW.cta_placement, NEW.cta_show_mobile, NEW.cta_show_desktop, NEW.primary_phone, NEW.brand_name, NEW.show_on_customer_pages)
     IS DISTINCT FROM (OLD.cta_text, OLD.cta_attribution, OLD.cta_style, OLD.cta_placement, OLD.cta_show_mobile, OLD.cta_show_desktop, OLD.primary_phone, OLD.brand_name, OLD.show_on_customer_pages) THEN
    NEW.cta_version := OLD.cta_version + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brand_settings_cta_guard BEFORE INSERT OR UPDATE ON public.brand_settings FOR EACH ROW EXECUTE FUNCTION public.brand_settings_cta_guard();

COMMENT ON COLUMN public.brand_settings.footer_headline IS 'DEPRECATED: replaced by cta_text (single platform support CTA)';
COMMENT ON COLUMN public.brand_settings.footer_text IS 'DEPRECATED: replaced by cta_text (single platform support CTA)';
COMMENT ON COLUMN public.bulk_qr_settings.brand_name IS 'DEPRECATED: platform identity is read from brand_settings';
COMMENT ON COLUMN public.bulk_qr_settings.phone IS 'DEPRECATED: support number is read from brand_settings.primary_phone';
COMMENT ON COLUMN public.bulk_qr_settings.cta IS 'DEPRECATED: support message is read from brand_settings.cta_text';
COMMENT ON COLUMN public.bulk_qr_settings.attribution IS 'DEPRECATED: attribution is read from brand_settings.cta_attribution';

CREATE OR REPLACE FUNCTION public.bulk_qr_brand()
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT jsonb_build_object('name', b.brand_name, 'logo', s.logo_url, 'phone', b.primary_phone, 'cta', b.cta_text, 'attribution', b.cta_attribution, 'version', b.cta_version, 'trialDays', s.trial_days)
  FROM public.bulk_qr_settings s CROSS JOIN public.brand_settings b WHERE s.id = 1 AND b.id = 1 $function$;