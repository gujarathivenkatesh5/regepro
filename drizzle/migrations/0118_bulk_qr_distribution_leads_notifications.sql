
-- ---------- Distribution records ----------
ALTER TABLE public.bulk_qr_recipients
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_to uuid,
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.bulk_qr_campaigns(id),
  ADD COLUMN IF NOT EXISTS contact_id uuid,
  ADD COLUMN IF NOT EXISTS failure_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS send_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS recalled_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.bulk_qr_recipients r SET status = 'shared', send_count = 1,
  last_sent_at = (SELECT min(e.created_at) FROM public.bulk_qr_events e WHERE e.qr_id = r.qr_id AND e.event = 'manual_handoff')
WHERE EXISTS (SELECT 1 FROM public.bulk_qr_events e WHERE e.qr_id = r.qr_id AND e.event = 'manual_handoff');
UPDATE public.bulk_qr_recipients r SET status = 'opened'
WHERE EXISTS (SELECT 1 FROM public.bulk_qr_events e WHERE e.qr_id = r.qr_id AND e.event = 'link_open');

ALTER TABLE public.bulk_qr_recipients ADD CONSTRAINT bulk_qr_recipients_status_check CHECK (status IN ('pending','shared','failed','opened'));
ALTER TABLE public.bulk_qr_recipients DROP CONSTRAINT IF EXISTS bulk_qr_recipients_qr_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS bulk_qr_recipients_live_qr ON public.bulk_qr_recipients(qr_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS bulk_qr_recipients_campaign ON public.bulk_qr_recipients(campaign_id);
CREATE INDEX IF NOT EXISTS bulk_qr_events_qr_time ON public.bulk_qr_events(qr_id, created_at DESC);

ALTER TABLE public.bulk_qr_campaigns
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS templates jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS assigned_to uuid,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.bulk_qr_batches
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- ---------- Recipient directory ----------
CREATE TABLE public.bulk_qr_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 100),
  mobile text NOT NULL DEFAULT '' CHECK (char_length(mobile) <= 20),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 255),
  business_name text NOT NULL DEFAULT '' CHECK (char_length(business_name) <= 200),
  city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 100),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  opted_out boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX bulk_qr_contacts_mobile ON public.bulk_qr_contacts(mobile) WHERE deleted_at IS NULL AND mobile <> '';
GRANT ALL ON public.bulk_qr_contacts TO service_role;
ALTER TABLE public.bulk_qr_contacts ENABLE ROW LEVEL SECURITY;

-- ---------- Leads ----------
CREATE TABLE public.bulk_qr_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_code text NOT NULL UNIQUE DEFAULT ('LEAD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  inventory_id uuid REFERENCES public.bulk_qr_inventory(id) ON DELETE RESTRICT,
  business_id text REFERENCES public.businesses(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES public.bulk_qr_batches(id),
  campaign_id uuid REFERENCES public.bulk_qr_campaigns(id),
  name text NOT NULL DEFAULT '', category text NOT NULL DEFAULT '', owner text NOT NULL DEFAULT '',
  mobile text NOT NULL, whatsapp text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '', district text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '', locality text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '', website text NOT NULL DEFAULT '', google_url text NOT NULL DEFAULT '',
  product text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT 'started' CHECK (stage IN ('started','contact_submitted','enquiry','registered','free_basic','smart_selected','trial','paid')),
  follow_status text NOT NULL DEFAULT 'new' CHECK (follow_status IN ('new','contacted','follow_up','interested','not_interested','converted','lost')),
  assigned_to uuid,
  follow_up_at timestamptz,
  enquiry_notes text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'bulk_qr',
  channel text NOT NULL DEFAULT '',
  consent boolean NOT NULL DEFAULT false,
  possible_duplicate boolean NOT NULL DEFAULT false,
  registered_at timestamptz, activated_at timestamptz, paid_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inventory_id, mobile)
);
CREATE INDEX bulk_qr_leads_mobile ON public.bulk_qr_leads(mobile);
CREATE INDEX bulk_qr_leads_business ON public.bulk_qr_leads(business_id);
CREATE INDEX bulk_qr_leads_campaign ON public.bulk_qr_leads(campaign_id);
CREATE INDEX bulk_qr_leads_created ON public.bulk_qr_leads(created_at DESC);
GRANT ALL ON public.bulk_qr_leads TO service_role;
ALTER TABLE public.bulk_qr_leads ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.bulk_qr_lead_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lead_id uuid NOT NULL REFERENCES public.bulk_qr_leads(id) ON DELETE RESTRICT,
  kind text NOT NULL,
  body text NOT NULL DEFAULT '',
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bulk_qr_lead_activity_lead ON public.bulk_qr_lead_activity(lead_id, created_at DESC);
GRANT ALL ON public.bulk_qr_lead_activity TO service_role;
ALTER TABLE public.bulk_qr_lead_activity ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.bulk_qr_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'History records cannot be changed or removed'; END $$;
CREATE TRIGGER bulk_qr_lead_activity_append_only BEFORE UPDATE OR DELETE ON public.bulk_qr_lead_activity FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_append_only();
CREATE TRIGGER bulk_qr_events_append_only BEFORE UPDATE OR DELETE ON public.bulk_qr_events FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_append_only();

-- ---------- Admin notifications ----------
CREATE TABLE public.admin_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  category text NOT NULL CHECK (category IN ('inventory','leads','registrations','free_basic','smart','trial','paid','enquiries','nfc','distribution','system')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  business_id text, business_name text,
  lead_id uuid, lead_code text,
  inventory_id uuid, qr_id text,
  batch_id uuid, campaign_id uuid,
  status text NOT NULL DEFAULT '',
  link text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_notifications_created ON public.admin_notifications(created_at DESC);
CREATE INDEX admin_notifications_category ON public.admin_notifications(category, created_at DESC);
GRANT ALL ON public.admin_notifications TO service_role;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admin_notification_reads (
  notification_id uuid NOT NULL REFERENCES public.admin_notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);
GRANT ALL ON public.admin_notification_reads TO service_role;
ALTER TABLE public.admin_notification_reads ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admin_notification_prefs (
  user_id uuid PRIMARY KEY,
  muted text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_notification_prefs TO service_role;
ALTER TABLE public.admin_notification_prefs ENABLE ROW LEVEL SECURITY;

-- ---------- Helpers ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_notify(_key text, _category text, _title text, _inventory uuid DEFAULT NULL, _lead uuid DEFAULT NULL,
  _status text DEFAULT '', _body text DEFAULT '', _batch uuid DEFAULT NULL, _campaign uuid DEFAULT NULL, _business text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_qr text; v_batch uuid := _batch; v_campaign uuid := _campaign; v_business text := _business; v_name text; v_lead_code text; v_lead_name text; v_id uuid; v_link text;
BEGIN
  IF _inventory IS NOT NULL THEN
    SELECT i.qr_id, i.batch_id, coalesce(r.campaign_id, b.campaign_id), coalesce(_business, i.business_id)
      INTO v_qr, v_batch, v_campaign, v_business
    FROM public.bulk_qr_inventory i JOIN public.bulk_qr_batches b ON b.id = i.batch_id
    LEFT JOIN public.bulk_qr_recipients r ON r.qr_id = i.id AND r.deleted_at IS NULL
    WHERE i.id = _inventory;
  ELSIF v_batch IS NOT NULL AND v_campaign IS NULL THEN
    SELECT campaign_id INTO v_campaign FROM public.bulk_qr_batches WHERE id = v_batch;
  END IF;
  IF v_business IS NOT NULL THEN SELECT name INTO v_name FROM public.businesses WHERE id = v_business; END IF;
  IF _lead IS NOT NULL THEN SELECT lead_code, nullif(name, '') INTO v_lead_code, v_lead_name FROM public.bulk_qr_leads WHERE id = _lead; END IF;
  v_link := CASE WHEN _lead IS NOT NULL THEN 'lead:' || _lead WHEN _inventory IS NOT NULL THEN 'qr:' || _inventory
                 WHEN v_campaign IS NOT NULL THEN 'campaign:' || v_campaign ELSE NULL END;
  INSERT INTO public.admin_notifications(event_key, category, title, body, business_id, business_name, lead_id, lead_code, inventory_id, qr_id, batch_id, campaign_id, status, link)
  VALUES (_key, _category, _title, left(coalesce(_body, ''), 500), v_business, coalesce(v_name, v_lead_name), _lead, v_lead_code, _inventory, v_qr, v_batch, v_campaign, coalesce(_status, ''), v_link)
  ON CONFLICT (event_key) DO NOTHING RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_notify(text, text, text, uuid, uuid, text, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_notify(text, text, text, uuid, uuid, text, text, uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.bulk_qr_lead_rank(_s text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _s WHEN 'started' THEN 1 WHEN 'contact_submitted' THEN 2 WHEN 'enquiry' THEN 2 WHEN 'registered' THEN 3
    WHEN 'free_basic' THEN 4 WHEN 'smart_selected' THEN 4 WHEN 'trial' THEN 5 WHEN 'paid' THEN 6 ELSE 0 END $$;

CREATE OR REPLACE FUNCTION public.bulk_qr_upsert_lead(_inventory uuid, _data jsonb, _stage text, _source text, _business text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_mobile text := coalesce(_data->>'mobile', ''); l public.bulk_qr_leads; v_batch uuid; v_campaign uuid; v_channel text; v_id uuid; v_name text := left(trim(coalesce(_data->>'name', '')), 200);
BEGIN
  IF v_mobile !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter a 10-digit mobile number'; END IF;
  IF bulk_qr_lead_rank(_stage) = 0 THEN RAISE EXCEPTION 'Invalid lead stage'; END IF;
  SELECT i.batch_id, coalesce(r.campaign_id, b.campaign_id), r.channel INTO v_batch, v_campaign, v_channel
  FROM public.bulk_qr_inventory i JOIN public.bulk_qr_batches b ON b.id = i.batch_id
  LEFT JOIN public.bulk_qr_recipients r ON r.qr_id = i.id AND r.deleted_at IS NULL WHERE i.id = _inventory;
  SELECT * INTO l FROM public.bulk_qr_leads WHERE inventory_id = _inventory AND mobile = v_mobile FOR UPDATE;
  IF FOUND THEN
    UPDATE public.bulk_qr_leads SET
      name = coalesce(nullif(v_name, ''), name),
      category = coalesce(nullif(left(_data->>'category', 60), ''), category),
      owner = coalesce(nullif(left(_data->>'owner', 100), ''), owner),
      whatsapp = coalesce(nullif(left(_data->>'whatsapp', 15), ''), whatsapp),
      email = coalesce(nullif(lower(left(trim(_data->>'email'), 255)), ''), email),
      state = coalesce(nullif(left(_data->>'state', 100), ''), state),
      district = coalesce(nullif(left(_data->>'district', 100), ''), district),
      city = coalesce(nullif(left(_data->>'city', 100), ''), city),
      locality = coalesce(nullif(left(_data->>'locality', 100), ''), locality),
      address = coalesce(nullif(left(_data->>'address', 300), ''), address),
      website = coalesce(nullif(left(_data->>'website', 500), ''), website),
      google_url = coalesce(nullif(left(_data->>'googleReview', 500), ''), google_url),
      product = coalesce(nullif(_data->>'product', ''), product),
      stage = CASE WHEN bulk_qr_lead_rank(_stage) > bulk_qr_lead_rank(stage) THEN _stage ELSE stage END,
      business_id = coalesce(_business, business_id),
      registered_at = CASE WHEN _business IS NOT NULL THEN coalesce(registered_at, now()) ELSE registered_at END,
      updated_at = now()
    WHERE id = l.id;
    v_id := l.id;
    IF bulk_qr_lead_rank(_stage) > bulk_qr_lead_rank(l.stage) THEN
      INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body) VALUES (v_id, 'stage', _stage);
    END IF;
  ELSE
    INSERT INTO public.bulk_qr_leads(inventory_id, business_id, batch_id, campaign_id, name, category, owner, mobile, whatsapp, email, state, district, city, locality, address, website, google_url, product, stage, source, channel, possible_duplicate, registered_at)
    VALUES (_inventory, _business, v_batch, v_campaign, v_name, left(coalesce(_data->>'category', ''), 60), left(coalesce(_data->>'owner', ''), 100), v_mobile,
      left(coalesce(_data->>'whatsapp', ''), 15), lower(left(trim(coalesce(_data->>'email', '')), 255)), left(coalesce(_data->>'state', ''), 100), left(coalesce(_data->>'district', ''), 100),
      left(coalesce(_data->>'city', ''), 100), left(coalesce(_data->>'locality', ''), 100), left(coalesce(_data->>'address', ''), 300), left(coalesce(_data->>'website', ''), 500),
      left(coalesce(_data->>'googleReview', ''), 500), coalesce(_data->>'product', ''), _stage, left(_source, 60), coalesce(v_channel, ''),
      EXISTS (SELECT 1 FROM public.bulk_qr_leads WHERE mobile = v_mobile AND archived_at IS NULL AND lower(name) = lower(v_name)),
      CASE WHEN _business IS NOT NULL THEN now() END)
    RETURNING id INTO v_id;
    INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body) VALUES (v_id, 'created', _stage);
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_upsert_lead(uuid, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_upsert_lead(uuid, jsonb, text, text, text) TO service_role;

-- 'recalled' is a new inventory state: invitation withdrawn before claim.
CREATE OR REPLACE FUNCTION public.bulk_qr_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$ BEGIN
 IF TG_TABLE_NAME='bulk_qr_inventory' THEN
 IF NEW.status NOT IN('available','shared','opened','registration_started','activated','suspended','revoked','deleted','recalled') OR (NEW.product IS NOT NULL AND NEW.product NOT IN('basic','smart')) OR NEW.destination NOT IN('webpage','google') THEN RAISE EXCEPTION 'Invalid QR state'; END IF;
 IF TG_OP='UPDATE' AND (NEW.qr_id<>OLD.qr_id OR NEW.batch_id<>OLD.batch_id OR NEW.token_hash<>OLD.token_hash OR (OLD.business_id IS NOT NULL AND (NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id))) THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_settings' THEN IF NEW.trial_days<0 OR NEW.trial_days>90 OR NEW.resume_days<1 OR NEW.resume_days>30 OR NEW.phone!~'^[6-9][0-9]{9}$' OR length(NEW.brand_name)<2 OR length(NEW.cta)<5 THEN RAISE EXCEPTION 'Invalid branding or onboarding settings'; END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_campaigns' THEN IF NEW.status NOT IN('active','paused','revoked') THEN RAISE EXCEPTION 'Invalid campaign state'; END IF; END IF; RETURN NEW; END $function$;

CREATE OR REPLACE FUNCTION public.bulk_qr_page(_qr text, _hash text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE q public.bulk_qr_inventory;c public.bulk_qr_campaigns;b public.businesses; BEGIN
 SELECT * INTO q FROM public.bulk_qr_inventory WHERE qr_id=_qr AND token_hash=_hash; IF NOT FOUND THEN RETURN jsonb_build_object('available',false,'reason','Invitation unavailable'); END IF;
 SELECT c2.* INTO c FROM public.bulk_qr_batches ba JOIN public.bulk_qr_campaigns c2 ON c2.id=ba.campaign_id WHERE ba.id=q.batch_id;
 IF q.status IN('suspended','revoked','deleted') OR q.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('available',false,'reason','QR switched off'); END IF;
 IF q.status='recalled' THEN RETURN jsonb_build_object('available',false,'reason','This invitation has been withdrawn'); END IF;
 IF q.business_id IS NULL AND (c.status<>'active' OR (c.expires_at IS NOT NULL AND c.expires_at<=now())) THEN RETURN jsonb_build_object('available',false,'reason','Invitation paused or expired'); END IF;
 SELECT * INTO b FROM public.businesses WHERE id=q.business_id AND deleted_at IS NULL AND archived_at IS NULL AND account_status='active'; IF q.business_id IS NOT NULL AND b.id IS NULL THEN RETURN jsonb_build_object('available',false,'reason','Business unavailable'); END IF;
 RETURN jsonb_build_object('available',true,'qrId',q.qr_id,'campaign',c.name,'activated',q.business_id IS NOT NULL,'product',q.product,'destination',q.destination,'googleUrl',q.google_url,'businessBid',b.bid,'brand',public.bulk_qr_brand()); END $function$;

-- ---------- Public: registration progress, contact capture, enquiries ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_started(_qr text, _hash text, _product text, _visitor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.bulk_qr_inventory;
BEGIN
  IF _product NOT IN ('basic','smart') THEN RETURN false; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE qr_id = _qr AND token_hash = _hash AND deleted_at IS NULL;
  IF NOT FOUND OR q.business_id IS NOT NULL OR q.status NOT IN ('available','shared','opened','registration_started') THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.bulk_qr_events WHERE qr_id = q.id AND event = 'registration_started' AND visitor_hash = _visitor AND details->>'product' = _product AND created_at > now() - interval '30 minutes') THEN RETURN false; END IF;
  INSERT INTO public.bulk_qr_events(qr_id, event, visitor_hash, details) VALUES (q.id, 'registration_started', left(_visitor, 100), jsonb_build_object('product', _product));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_started(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_started(text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.bulk_qr_capture_lead(_qr text, _hash text, _data jsonb, _kind text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.bulk_qr_inventory; v_lead uuid; v_msg text := left(trim(coalesce(_data->>'message', '')), 1000); v_event text;
BEGIN
  IF _kind NOT IN ('contact','enquiry','callback') THEN RAISE EXCEPTION 'Invalid request'; END IF;
  IF coalesce((_data->>'consent')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'Please agree to be contacted first'; END IF;
  IF length(trim(coalesce(_data->>'name', ''))) < 2 THEN RAISE EXCEPTION 'Enter your business or contact name'; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE qr_id = _qr AND token_hash = _hash AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR q.status IN ('revoked','suspended','deleted','recalled') THEN RAISE EXCEPTION 'Invitation unavailable'; END IF;
  IF _kind = 'contact' AND q.business_id IS NOT NULL THEN RETURN false; END IF;
  v_lead := public.bulk_qr_upsert_lead(q.id, _data, CASE WHEN _kind = 'contact' THEN 'contact_submitted' ELSE 'enquiry' END, 'bulk_qr_' || _kind, NULL);
  UPDATE public.bulk_qr_leads SET consent = true,
    enquiry_notes = CASE WHEN _kind <> 'contact' AND v_msg <> '' THEN left(v_msg, 1000) ELSE enquiry_notes END WHERE id = v_lead;
  IF _kind <> 'contact' THEN INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body) VALUES (v_lead, _kind, v_msg); END IF;
  IF _kind = 'contact' AND q.status IN ('available','shared','opened') THEN UPDATE public.bulk_qr_inventory SET status = 'registration_started' WHERE id = q.id; END IF;
  v_event := CASE WHEN _kind = 'contact' THEN 'contact_submitted' ELSE _kind END;
  IF NOT EXISTS (SELECT 1 FROM public.bulk_qr_events WHERE qr_id = q.id AND event = v_event AND details->>'lead' = v_lead::text AND created_at > now() - interval '30 minutes') THEN
    INSERT INTO public.bulk_qr_events(qr_id, event, details) VALUES (q.id, v_event, jsonb_build_object('lead', v_lead));
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_capture_lead(text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_capture_lead(text, text, jsonb, text) TO service_role;

-- ---------- Event-driven leads + notifications ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_event_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.bulk_qr_inventory; v_lead uuid; v_product text; v_trial boolean; k text := 'evt:' || NEW.id;
BEGIN
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = NEW.qr_id;
  IF NEW.event = 'activated' THEN
    v_product := coalesce(NEW.details->>'product', q.product, 'basic');
    v_trial := coalesce((NEW.details->>'trial')::boolean, false);
    IF coalesce(q.draft->>'mobile', '') ~ '^[6-9][0-9]{9}$' THEN
      v_lead := public.bulk_qr_upsert_lead(q.id, q.draft, CASE WHEN v_trial THEN 'trial' WHEN v_product = 'smart' THEN 'smart_selected' ELSE 'free_basic' END, 'bulk_qr_registration', q.business_id);
      UPDATE public.bulk_qr_leads SET activated_at = coalesce(activated_at, now()), consent = true WHERE id = v_lead;
    END IF;
    PERFORM public.bulk_qr_notify(k, 'registrations', 'Business registered and QR claimed', q.id, v_lead, 'activated');
    PERFORM public.bulk_qr_notify(k || ':product', CASE WHEN v_product = 'smart' THEN 'smart' ELSE 'free_basic' END,
      CASE WHEN v_product = 'smart' THEN 'Smart AI Review QR selected' ELSE 'Free Basic QR activated' END, q.id, v_lead, v_product);
    IF v_trial THEN PERFORM public.bulk_qr_notify(k || ':trial', 'trial', 'Smart AI trial activated', q.id, v_lead, 'trial'); END IF;
  ELSIF NEW.event = 'link_open' THEN
    UPDATE public.bulk_qr_recipients SET status = 'opened', updated_at = now() WHERE qr_id = q.id AND deleted_at IS NULL AND status IN ('pending','shared');
    PERFORM public.bulk_qr_notify(k, 'distribution', 'QR invitation opened (engagement only)', q.id, NULL, 'opened');
  ELSIF NEW.event IN ('manual_handoff','recipient_assigned','resent') THEN
    PERFORM public.bulk_qr_notify(k, 'distribution', CASE NEW.event WHEN 'recipient_assigned' THEN 'Recipient assigned to QR' WHEN 'resent' THEN 'Invitation resent (manual share recorded)' ELSE 'QR invitation shared (manual share recorded)' END, q.id, NULL, coalesce(NEW.channel, ''));
  ELSIF NEW.event = 'registration_started' THEN
    PERFORM public.bulk_qr_notify(k, 'leads', 'Registration started (potential lead, no contact yet)', q.id, NULL, coalesce(NEW.details->>'product', ''));
  ELSIF NEW.event = 'contact_submitted' THEN
    PERFORM public.bulk_qr_notify(k, 'leads', 'New business lead: contact details submitted', q.id, (NEW.details->>'lead')::uuid, 'contact_submitted');
  ELSIF NEW.event IN ('enquiry','callback') THEN
    PERFORM public.bulk_qr_notify(k, 'enquiries', CASE WHEN NEW.event = 'callback' THEN 'Callback requested' ELSE 'Customer enquiry received' END, q.id, (NEW.details->>'lead')::uuid, NEW.event);
  ELSIF NEW.event IN ('recalled','revoked','reinstated','qr_deleted') THEN
    PERFORM public.bulk_qr_notify(k, 'distribution', CASE NEW.event WHEN 'recalled' THEN 'Invitation recalled' WHEN 'revoked' THEN 'Invitation token revoked' WHEN 'reinstated' THEN 'Recalled invitation reinstated' ELSE 'Unclaimed QR deleted' END, q.id, NULL, NEW.event);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER bulk_qr_event_after AFTER INSERT ON public.bulk_qr_events FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_event_after();

CREATE OR REPLACE FUNCTION public.bulk_qr_batch_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.bulk_qr_notify('batch:' || NEW.id, 'inventory', 'New QR batch created', NULL, NULL, 'generating', NEW.name || ' · ' || NEW.quantity || ' QR codes requested', NEW.id, NEW.campaign_id);
  RETURN NULL;
END $$;
CREATE TRIGGER bulk_qr_batch_after AFTER INSERT ON public.bulk_qr_batches FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_batch_after();

CREATE OR REPLACE FUNCTION public.bulk_qr_request_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lead uuid;
BEGIN
  SELECT id INTO v_lead FROM public.bulk_qr_leads WHERE inventory_id = NEW.inventory_id ORDER BY updated_at DESC LIMIT 1;
  IF v_lead IS NOT NULL THEN INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body) VALUES (v_lead, NEW.kind || '_request', left(coalesce(NEW.note, ''), 500)); END IF;
  PERFORM public.bulk_qr_notify('request:' || NEW.id, CASE WHEN NEW.kind = 'nfc' THEN 'nfc' ELSE 'enquiries' END,
    CASE WHEN NEW.kind = 'nfc' THEN 'NFC add-on requested' ELSE 'Custom plan requested' END, NEW.inventory_id, v_lead, NEW.status, 'Quantity ' || NEW.quantity);
  RETURN NULL;
END $$;
CREATE TRIGGER bulk_qr_request_after AFTER INSERT ON public.bulk_qr_requests FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_request_after();

CREATE OR REPLACE FUNCTION public.bulk_qr_billing_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inv uuid; v_lead uuid;
BEGIN
  IF NEW.status <> 'paid' OR NEW.amount <= 0 THEN RETURN NULL; END IF;
  SELECT id INTO v_inv FROM public.bulk_qr_inventory WHERE business_id = NEW.business_id;
  IF v_inv IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO v_lead FROM public.bulk_qr_leads WHERE business_id = NEW.business_id ORDER BY updated_at DESC LIMIT 1;
  IF v_lead IS NOT NULL THEN
    UPDATE public.bulk_qr_leads SET stage = 'paid', paid_at = coalesce(paid_at, now()), follow_status = CASE WHEN follow_status IN ('lost','not_interested') THEN follow_status ELSE 'converted' END, updated_at = now() WHERE id = v_lead;
    INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body) VALUES (v_lead, 'stage', 'paid: ' || NEW.description);
  END IF;
  PERFORM public.bulk_qr_notify('bill:' || NEW.id, 'paid', 'Payment completed (paid conversion)', v_inv, v_lead, 'paid', NEW.description || ' · ₹' || NEW.amount);
  RETURN NULL;
END $$;
CREATE TRIGGER bulk_qr_billing_after AFTER INSERT ON public.billing_records FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_billing_after();

REVOKE ALL ON FUNCTION public.bulk_qr_event_after() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_batch_after() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_request_after() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bulk_qr_billing_after() FROM PUBLIC, anon, authenticated;

-- Existing claims become leads (one-off backfill; idempotent by unique key).
DO $$ DECLARE q record; BEGIN
  FOR q IN SELECT id, draft, business_id, product, trial_started_at FROM public.bulk_qr_inventory WHERE business_id IS NOT NULL AND coalesce(draft->>'mobile','') ~ '^[6-9][0-9]{9}$' LOOP
    PERFORM public.bulk_qr_upsert_lead(q.id, q.draft, CASE WHEN q.trial_started_at IS NOT NULL THEN 'trial' WHEN q.product = 'smart' THEN 'smart_selected' ELSE 'free_basic' END, 'bulk_qr_registration', q.business_id);
  END LOOP;
  UPDATE public.bulk_qr_leads l SET activated_at = i.activated_at, consent = true FROM public.bulk_qr_inventory i WHERE i.id = l.inventory_id AND l.activated_at IS NULL;
END $$;

-- ---------- Admin: distribution record actions (one transaction, per-row outcome) ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_dist_action(_actor uuid, _action text, _ids uuid[], _payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; q public.bulk_qr_inventory; r public.bulk_qr_recipients; c public.bulk_qr_campaigns; has_r boolean;
  res jsonb := '[]'::jsonb; outcome text; reason text; n_ok int := 0; n_fail int := 0; n_skip int := 0; n_prot int := 0;
  v_channel text := _payload->>'channel'; v_staff uuid; v_campaign uuid;
BEGIN
  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;
  IF _action NOT IN ('edit','send','mark_failed','pause','resume','recall','reinstate','revoke','archive','restore','delete','delete_qr','notes','assign_staff','set_campaign') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF coalesce(array_length(_ids, 1), 0) = 0 OR array_length(_ids, 1) > 500 THEN RAISE EXCEPTION 'Select between 1 and 500 records'; END IF;
  IF v_channel IS NOT NULL AND v_channel NOT IN ('whatsapp','sms','email','social','copy','qr_download','print') THEN RAISE EXCEPTION 'Unknown distribution channel'; END IF;
  IF _action = 'assign_staff' AND nullif(_payload->>'assignedTo', '') IS NOT NULL THEN
    v_staff := (_payload->>'assignedTo')::uuid;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_staff) THEN RAISE EXCEPTION 'Salesperson account not found'; END IF;
  END IF;
  IF _action = 'set_campaign' THEN
    v_campaign := nullif(_payload->>'campaignId', '')::uuid;
    IF v_campaign IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = v_campaign AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;
  END IF;
  FOREACH v_id IN ARRAY _ids LOOP
    outcome := 'processed'; reason := '';
    SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN outcome := 'failed'; reason := 'QR not found';
    ELSE
      SELECT * INTO r FROM public.bulk_qr_recipients WHERE qr_id = v_id AND deleted_at IS NULL FOR UPDATE; has_r := FOUND;
      SELECT ca.* INTO c FROM public.bulk_qr_batches b JOIN public.bulk_qr_campaigns ca ON ca.id = b.campaign_id WHERE b.id = q.batch_id;
      IF q.deleted_at IS NOT NULL AND _action <> 'restore' THEN outcome := 'skipped'; reason := 'QR is deleted';
      ELSIF _action = 'edit' THEN
        IF NOT has_r THEN
          INSERT INTO public.bulk_qr_recipients(qr_id, name, contact, email, channel, notes, message, created_by, status)
          VALUES (v_id, left(coalesce(_payload->>'name', ''), 100), left(coalesce(_payload->>'contact', ''), 255), left(coalesce(_payload->>'email', ''), 255),
            coalesce(v_channel, 'whatsapp'), left(coalesce(_payload->>'notes', ''), 2000), left(coalesce(_payload->>'message', ''), 2000), _actor, 'pending');
        ELSE
          UPDATE public.bulk_qr_recipients SET name = coalesce(left(_payload->>'name', 100), name), contact = coalesce(left(_payload->>'contact', 255), contact),
            email = coalesce(left(_payload->>'email', 255), email), channel = coalesce(v_channel, channel), notes = coalesce(left(_payload->>'notes', 2000), notes),
            message = coalesce(left(_payload->>'message', 2000), message), updated_at = now() WHERE id = r.id;
        END IF;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (v_id, 'record_edited', _actor, jsonb_build_object('fields', (SELECT coalesce(jsonb_agg(k), '[]'::jsonb) FROM jsonb_object_keys(_payload) k)));
      ELSIF NOT has_r AND _action IN ('mark_failed','pause','resume','archive','restore','delete','notes','assign_staff','set_campaign') THEN
        outcome := 'skipped'; reason := 'No distribution record for this QR yet';
      ELSIF _action = 'notes' THEN UPDATE public.bulk_qr_recipients SET notes = left(coalesce(_payload->>'notes', ''), 2000), updated_at = now() WHERE id = r.id;
      ELSIF _action = 'assign_staff' THEN UPDATE public.bulk_qr_recipients SET assigned_to = v_staff, updated_at = now() WHERE id = r.id;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (v_id, 'salesperson_assigned', _actor, jsonb_build_object('to', v_staff));
      ELSIF _action = 'set_campaign' THEN UPDATE public.bulk_qr_recipients SET campaign_id = v_campaign, updated_at = now() WHERE id = r.id;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (v_id, 'campaign_changed', _actor, jsonb_build_object('campaign', v_campaign));
      ELSIF _action = 'send' THEN
        IF q.business_id IS NOT NULL THEN outcome := 'skipped'; reason := 'Already activated by a business';
        ELSIF q.status IN ('revoked','suspended','recalled') THEN outcome := 'skipped'; reason := 'Invitation is ' || q.status;
        ELSIF c.status <> 'active' OR (c.expires_at IS NOT NULL AND c.expires_at <= now()) THEN outcome := 'skipped'; reason := 'Campaign is paused, revoked or expired';
        ELSIF has_r AND r.paused_at IS NOT NULL THEN outcome := 'skipped'; reason := 'Distribution is paused';
        ELSIF has_r AND r.archived_at IS NOT NULL THEN outcome := 'skipped'; reason := 'Record is archived';
        ELSIF coalesce(v_channel, CASE WHEN has_r THEN r.channel END, '') IN ('whatsapp','sms','email') AND (NOT has_r OR length(trim(CASE WHEN coalesce(v_channel, r.channel) = 'email' THEN r.email || r.contact ELSE r.contact END)) < 5) THEN
          outcome := 'failed'; reason := 'No recipient contact for this channel';
        ELSE
          IF NOT has_r THEN
            INSERT INTO public.bulk_qr_recipients(qr_id, channel, created_by, status, send_count, last_sent_at) VALUES (v_id, coalesce(v_channel, 'copy'), _actor, 'shared', 1, now());
          ELSE
            UPDATE public.bulk_qr_recipients SET status = CASE WHEN status = 'opened' THEN 'opened' ELSE 'shared' END, failure_reason = '', send_count = send_count + 1, last_sent_at = now(),
              channel = coalesce(v_channel, channel), updated_at = now() WHERE id = r.id;
          END IF;
          UPDATE public.bulk_qr_inventory SET status = 'shared' WHERE id = v_id AND status = 'available';
          INSERT INTO public.bulk_qr_events(qr_id, event, channel, actor_id) VALUES (v_id, CASE WHEN has_r AND r.send_count > 0 THEN 'resent' ELSE 'manual_handoff' END, coalesce(v_channel, CASE WHEN has_r THEN r.channel END, 'copy'), _actor);
        END IF;
      ELSIF _action = 'mark_failed' THEN UPDATE public.bulk_qr_recipients SET status = 'failed', failure_reason = left(coalesce(_payload->>'reason', 'Not delivered'), 300), updated_at = now() WHERE id = r.id;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, channel) VALUES (v_id, 'send_failed', _actor, r.channel);
      ELSIF _action = 'pause' THEN
        IF r.paused_at IS NOT NULL THEN outcome := 'skipped'; reason := 'Already paused';
        ELSE UPDATE public.bulk_qr_recipients SET paused_at = now(), updated_at = now() WHERE id = r.id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'distribution_paused', _actor); END IF;
      ELSIF _action = 'resume' THEN
        IF r.paused_at IS NULL THEN outcome := 'skipped'; reason := 'Not paused';
        ELSE UPDATE public.bulk_qr_recipients SET paused_at = NULL, updated_at = now() WHERE id = r.id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'distribution_resumed', _actor); END IF;
      ELSIF _action = 'archive' THEN
        IF r.archived_at IS NOT NULL THEN outcome := 'skipped'; reason := 'Already archived';
        ELSE UPDATE public.bulk_qr_recipients SET archived_at = now(), updated_at = now() WHERE id = r.id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'record_archived', _actor); END IF;
      ELSIF _action = 'restore' THEN
        IF r.archived_at IS NULL THEN outcome := 'skipped'; reason := 'Not archived';
        ELSE UPDATE public.bulk_qr_recipients SET archived_at = NULL, updated_at = now() WHERE id = r.id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'record_restored', _actor); END IF;
      ELSIF _action IN ('recall','revoke','delete','delete_qr') AND q.business_id IS NOT NULL THEN
        outcome := 'protected'; reason := 'Linked to an activated business — never recalled, revoked or deleted';
      ELSIF _action = 'recall' THEN
        IF q.status IN ('revoked','recalled') THEN outcome := 'skipped'; reason := 'Already ' || q.status;
        ELSE UPDATE public.bulk_qr_inventory SET status = 'recalled' WHERE id = v_id;
          IF has_r THEN UPDATE public.bulk_qr_recipients SET recalled_at = now(), updated_at = now() WHERE id = r.id; END IF;
          INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'recalled', _actor); END IF;
      ELSIF _action = 'reinstate' THEN
        IF q.status <> 'recalled' THEN outcome := 'skipped'; reason := 'Not recalled';
        ELSE UPDATE public.bulk_qr_inventory SET status = CASE WHEN has_r AND r.send_count > 0 THEN 'shared' ELSE 'available' END WHERE id = v_id;
          IF has_r THEN UPDATE public.bulk_qr_recipients SET recalled_at = NULL, updated_at = now() WHERE id = r.id; END IF;
          INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'reinstated', _actor); END IF;
      ELSIF _action = 'revoke' THEN
        IF q.status = 'revoked' THEN outcome := 'skipped'; reason := 'Already revoked';
        ELSE UPDATE public.bulk_qr_inventory SET status = 'revoked' WHERE id = v_id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'revoked', _actor); END IF;
      ELSIF _action = 'delete' THEN
        UPDATE public.bulk_qr_recipients SET deleted_at = now(), updated_at = now() WHERE id = r.id;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'record_deleted', _actor);
      ELSIF _action = 'delete_qr' THEN
        UPDATE public.bulk_qr_inventory SET status = 'deleted', deleted_at = now() WHERE id = v_id;
        IF has_r THEN UPDATE public.bulk_qr_recipients SET deleted_at = now(), updated_at = now() WHERE id = r.id; END IF;
        INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'qr_deleted', _actor);
      END IF;
    END IF;
    IF outcome = 'processed' THEN n_ok := n_ok + 1; ELSIF outcome = 'failed' THEN n_fail := n_fail + 1; ELSIF outcome = 'skipped' THEN n_skip := n_skip + 1; ELSE n_prot := n_prot + 1; END IF;
    res := res || jsonb_build_array(jsonb_build_object('id', v_id, 'qrId', q.qr_id, 'outcome', outcome, 'reason', reason));
  END LOOP;
  INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.distribution.' || _action,
    jsonb_build_object('selected', array_length(_ids, 1), 'processed', n_ok, 'failed', n_fail, 'skipped', n_skip, 'protected', n_prot));
  RETURN jsonb_build_object('processed', n_ok, 'failed', n_fail, 'skipped', n_skip, 'protected', n_prot, 'results', res);
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_dist_action(uuid, text, uuid[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_dist_action(uuid, text, uuid[], jsonb) TO service_role;

-- ---------- Admin: campaign and batch actions ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_group_action(_actor uuid, _target text, _id uuid, _action text, _payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int; m int; v_name text; v_campaign uuid;
BEGIN
  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;
  IF _target = 'campaign' THEN
    IF NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = _id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;
    IF _action = 'edit' THEN
      v_name := trim(coalesce(_payload->>'name', ''));
      IF length(v_name) < 2 OR length(v_name) > 100 THEN RAISE EXCEPTION 'Campaign name must be 2–100 characters'; END IF;
      IF jsonb_typeof(coalesce(_payload->'templates', '{}'::jsonb)) <> 'object' THEN RAISE EXCEPTION 'Invalid templates'; END IF;
      UPDATE public.bulk_qr_campaigns SET name = v_name, description = left(coalesce(_payload->>'description', ''), 1000), title = left(coalesce(_payload->>'title', ''), 200),
        notes = left(coalesce(_payload->>'notes', ''), 500), source = left(coalesce(_payload->>'source', ''), 100),
        expires_at = nullif(_payload->>'expiresAt', '')::timestamptz, assigned_to = nullif(_payload->>'assignedTo', '')::uuid,
        templates = coalesce(_payload->'templates', templates), updated_at = now() WHERE id = _id;
    ELSIF _action = 'pause' THEN UPDATE public.bulk_qr_campaigns SET status = 'paused', updated_at = now() WHERE id = _id;
    ELSIF _action = 'resume' THEN UPDATE public.bulk_qr_campaigns SET status = 'active', updated_at = now() WHERE id = _id;
    ELSIF _action = 'archive' THEN UPDATE public.bulk_qr_campaigns SET archived_at = now(), updated_at = now() WHERE id = _id;
    ELSIF _action = 'restore' THEN UPDATE public.bulk_qr_campaigns SET archived_at = NULL, updated_at = now() WHERE id = _id;
    ELSIF _action = 'delete' THEN
      SELECT count(*) INTO n FROM public.bulk_qr_inventory i JOIN public.bulk_qr_batches b ON b.id = i.batch_id WHERE b.campaign_id = _id AND i.deleted_at IS NULL;
      IF n > 0 THEN RAISE EXCEPTION 'This campaign still has % QR code(s). Archive it, or delete its unclaimed codes first — activated codes are never deleted.', n; END IF;
      UPDATE public.bulk_qr_recipients SET campaign_id = NULL, updated_at = now() WHERE campaign_id = _id;
      GET DIAGNOSTICS m = ROW_COUNT;
      UPDATE public.bulk_qr_batches SET deleted_at = now() WHERE campaign_id = _id AND deleted_at IS NULL;
      UPDATE public.bulk_qr_campaigns SET deleted_at = now(), updated_at = now() WHERE id = _id;
      INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.campaign.delete', jsonb_build_object('campaign', _id, 'detachedRecords', m));
      RETURN jsonb_build_object('ok', true, 'detachedRecords', m);
    ELSE RAISE EXCEPTION 'Unknown action'; END IF;
    INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.campaign.' || _action, jsonb_build_object('campaign', _id));
    RETURN jsonb_build_object('ok', true);
  ELSIF _target = 'batch' THEN
    SELECT campaign_id INTO v_campaign FROM public.bulk_qr_batches WHERE id = _id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;
    IF _action = 'edit' THEN
      v_name := trim(coalesce(_payload->>'name', ''));
      IF length(v_name) < 2 OR length(v_name) > 100 THEN RAISE EXCEPTION 'Batch name must be 2–100 characters'; END IF;
      UPDATE public.bulk_qr_batches SET name = v_name, notes = left(coalesce(_payload->>'notes', ''), 500) WHERE id = _id;
    ELSIF _action = 'archive' THEN UPDATE public.bulk_qr_batches SET archived_at = now() WHERE id = _id;
    ELSIF _action = 'restore' THEN UPDATE public.bulk_qr_batches SET archived_at = NULL WHERE id = _id;
    ELSIF _action = 'delete' THEN
      SELECT count(*) INTO n FROM public.bulk_qr_inventory WHERE batch_id = _id AND deleted_at IS NULL;
      IF n > 0 THEN RAISE EXCEPTION 'This batch still has % QR code(s). Use "Delete unclaimed codes" first — activated codes are never deleted.', n; END IF;
      UPDATE public.bulk_qr_batches SET deleted_at = now() WHERE id = _id;
    ELSIF _action = 'delete_unclaimed' THEN
      UPDATE public.bulk_qr_recipients r SET deleted_at = now(), updated_at = now() FROM public.bulk_qr_inventory i
        WHERE r.qr_id = i.id AND i.batch_id = _id AND i.business_id IS NULL AND i.deleted_at IS NULL AND r.deleted_at IS NULL;
      UPDATE public.bulk_qr_inventory SET status = 'deleted', deleted_at = now() WHERE batch_id = _id AND business_id IS NULL AND deleted_at IS NULL;
      GET DIAGNOSTICS n = ROW_COUNT;
      SELECT count(*) INTO m FROM public.bulk_qr_inventory WHERE batch_id = _id AND deleted_at IS NULL;
      IF m = 0 THEN UPDATE public.bulk_qr_batches SET deleted_at = now() WHERE id = _id; END IF;
      INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.batch.delete_unclaimed', jsonb_build_object('batch', _id, 'deleted', n, 'protected', m));
      PERFORM public.bulk_qr_notify('batch-del:' || _id || ':' || extract(epoch FROM now()), 'distribution', 'Unclaimed QR codes deleted from batch', NULL, NULL, 'deleted', n || ' deleted · ' || m || ' activated codes protected', _id, v_campaign);
      RETURN jsonb_build_object('ok', true, 'deleted', n, 'protected', m, 'batchDeleted', m = 0);
    ELSE RAISE EXCEPTION 'Unknown action'; END IF;
    INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.batch.' || _action, jsonb_build_object('batch', _id));
    RETURN jsonb_build_object('ok', true);
  END IF;
  RAISE EXCEPTION 'Unknown target';
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_group_action(uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_group_action(uuid, text, uuid, text, jsonb) TO service_role;

-- ---------- Admin: lead updates with permanent activity trail ----------
CREATE OR REPLACE FUNCTION public.bulk_qr_lead_update(_actor uuid, _lead uuid, _patch jsonb, _note text DEFAULT '', _note_kind text DEFAULT 'note')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.bulk_qr_leads; v_status text := _patch->>'followStatus'; v_changed text[] := '{}'; k text;
BEGIN
  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;
  SELECT * INTO l FROM public.bulk_qr_leads WHERE id = _lead FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found'; END IF;
  IF v_status IS NOT NULL AND v_status NOT IN ('new','contacted','follow_up','interested','not_interested','converted','lost') THEN RAISE EXCEPTION 'Invalid follow-up status'; END IF;
  IF _note_kind NOT IN ('note','call','whatsapp','sms','email','visit') THEN RAISE EXCEPTION 'Invalid contact type'; END IF;
  IF _patch ? 'mobile' AND coalesce(_patch->>'mobile', '') !~ '^[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter a 10-digit mobile number'; END IF;
  FOR k IN SELECT jsonb_object_keys(_patch) LOOP
    IF k NOT IN ('name','category','owner','mobile','whatsapp','email','state','district','city','locality','address','website','followStatus','assignedTo','followUpAt','archived','duplicate') THEN RAISE EXCEPTION 'Field % cannot be edited', k; END IF;
    v_changed := v_changed || k;
  END LOOP;
  IF _patch ? 'assignedTo' AND nullif(_patch->>'assignedTo', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id = (_patch->>'assignedTo')::uuid) THEN RAISE EXCEPTION 'Salesperson account not found'; END IF;
  UPDATE public.bulk_qr_leads SET
    name = CASE WHEN _patch ? 'name' THEN left(trim(_patch->>'name'), 200) ELSE name END,
    category = CASE WHEN _patch ? 'category' THEN left(_patch->>'category', 60) ELSE category END,
    owner = CASE WHEN _patch ? 'owner' THEN left(_patch->>'owner', 100) ELSE owner END,
    mobile = CASE WHEN _patch ? 'mobile' THEN _patch->>'mobile' ELSE mobile END,
    whatsapp = CASE WHEN _patch ? 'whatsapp' THEN left(_patch->>'whatsapp', 15) ELSE whatsapp END,
    email = CASE WHEN _patch ? 'email' THEN lower(left(trim(_patch->>'email'), 255)) ELSE email END,
    state = CASE WHEN _patch ? 'state' THEN left(_patch->>'state', 100) ELSE state END,
    district = CASE WHEN _patch ? 'district' THEN left(_patch->>'district', 100) ELSE district END,
    city = CASE WHEN _patch ? 'city' THEN left(_patch->>'city', 100) ELSE city END,
    locality = CASE WHEN _patch ? 'locality' THEN left(_patch->>'locality', 100) ELSE locality END,
    address = CASE WHEN _patch ? 'address' THEN left(_patch->>'address', 300) ELSE address END,
    website = CASE WHEN _patch ? 'website' THEN left(_patch->>'website', 500) ELSE website END,
    follow_status = coalesce(v_status, follow_status),
    assigned_to = CASE WHEN _patch ? 'assignedTo' THEN nullif(_patch->>'assignedTo', '')::uuid ELSE assigned_to END,
    follow_up_at = CASE WHEN _patch ? 'followUpAt' THEN nullif(_patch->>'followUpAt', '')::timestamptz ELSE follow_up_at END,
    archived_at = CASE WHEN _patch ? 'archived' THEN CASE WHEN (_patch->>'archived')::boolean THEN coalesce(archived_at, now()) ELSE NULL END ELSE archived_at END,
    possible_duplicate = CASE WHEN _patch ? 'duplicate' THEN (_patch->>'duplicate')::boolean ELSE possible_duplicate END,
    updated_at = now()
  WHERE id = _lead;
  IF v_status IS NOT NULL AND v_status <> l.follow_status THEN INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body, actor_id) VALUES (_lead, 'status', v_status, _actor); END IF;
  IF array_length(v_changed, 1) > 0 THEN INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body, actor_id) VALUES (_lead, 'updated', array_to_string(v_changed, ', '), _actor); END IF;
  IF length(trim(coalesce(_note, ''))) > 0 THEN INSERT INTO public.bulk_qr_lead_activity(lead_id, kind, body, actor_id) VALUES (_lead, _note_kind, left(trim(_note), 2000), _actor); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_lead_update(uuid, uuid, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_lead_update(uuid, uuid, jsonb, text, text) TO service_role;
