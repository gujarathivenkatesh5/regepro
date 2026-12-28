-- ============================================================================
-- Patch 33: Unified QR & Link Tracking, Master Clear / Auto-Clear Logs, & OTP Login
-- Purely additive and idempotent. Does NOT touch financial ledgers, ID reservations,
-- legal holds, or deletion_audit_logs.
-- ============================================================================

-- 1. Allow Master Admin cleanup inside SECURITY DEFINER master_clear_logs()
--    on bulk_qr_events (fixes clearBulkQrEvents trigger failure) while keeping
--    bulk_qr_lead_activity master-lead-delete working and admin_action_audit immutable.
CREATE OR REPLACE FUNCTION public.bulk_qr_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME = 'bulk_qr_lead_activity'
     AND current_setting('app.master_lead_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE'
     AND TG_TABLE_NAME = 'bulk_qr_events'
     AND current_setting('app.master_log_clear', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'History records cannot be changed or removed';
END
$function$;

-- 2. Allow Master Admin (`has_role('admin')`) in clear_ai_logs() directly too.
CREATE OR REPLACE FUNCTION public.clear_ai_logs(
  _mode text,
  _from date DEFAULT NULL::date,
  _to date DEFAULT NULL::date,
  _provider text DEFAULT NULL::text,
  _business_id text DEFAULT NULL::text,
  _ids bigint[] DEFAULT NULL::bigint[],
  _reason text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  ids bigint[]; protected_n integer; deleted_n integer; run_id uuid; retention integer;
  month_start timestamptz := date_trunc('month', now());
begin
  if not (public.has_role(auth.uid(), 'admin') or public.has_platform_permission('ai_logs.delete')) then
    raise exception 'You need the "Delete eligible AI logs" permission.';
  end if;
  if _mode not in ('selected','range','failed','test','expired') then raise exception 'Unknown cleanup type'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Give a short reason for the cleanup.'; end if;
  if _mode = 'selected' and (_ids is null or cardinality(_ids) = 0) then raise exception 'Select at least one log row.'; end if;
  if _mode in ('range','failed','test') and (_from is null or _to is null or _to < _from) then raise exception 'Choose a valid date range.'; end if;
  if _mode = 'selected' and cardinality(_ids) > 5000 then raise exception 'Select 5000 rows or fewer at a time.'; end if;
  select coalesce(log_retention_days, 90) into retention from public.ai_platform_settings where id = 1;
  retention := coalesce(retention, 90);

  with candidates as (
    select l.id, l.ok, coalesce(l.is_test, false) as is_test, l.created_at from public.ai_call_logs l
    where (_mode <> 'selected' or l.id = any(_ids))
      and (_mode not in ('range','failed','test') or (l.created_at >= _from::timestamptz and l.created_at < (_to + 1)::timestamptz))
      and (_mode <> 'failed' or not l.ok)
      and (_mode <> 'test' or coalesce(l.is_test, false))
      and (_mode <> 'expired' or l.created_at < now() - make_interval(days => retention))
      and (_provider is null or _provider = '' or l.provider = _provider)
      and (_business_id is null or _business_id = '' or l.business_id = _business_id)
  )
  select array_agg(id) filter (where not (ok and not is_test and created_at >= month_start)),
         count(*) filter (where ok and not is_test and created_at >= month_start)
    into ids, protected_n from candidates;

  deleted_n := public.ai_logs_rollup_and_delete(coalesce(ids, '{}'));
  insert into public.ai_log_cleanup_runs (actor_id, mode, filters, reason, deleted_count, protected_count)
  values (auth.uid(), _mode, jsonb_strip_nulls(jsonb_build_object('from', _from, 'to', _to, 'provider', nullif(_provider, ''), 'business_id', nullif(_business_id, ''), 'selected', case when _ids is null then null else cardinality(_ids) end)),
          trim(_reason), deleted_n, coalesce(protected_n, 0))
  returning id into run_id;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), nullif(_business_id, ''), 'ai_logs.cleared', jsonb_build_object('run_id', run_id, 'mode', _mode, 'deleted', deleted_n, 'protected', coalesce(protected_n, 0)));
  return jsonb_build_object('run_id', run_id, 'deleted', deleted_n, 'protected', coalesce(protected_n, 0));
end $function$;

-- 3. Unified QR & Link Tracking Tables & RPCs
-- 3a. Voucher / Coupon / Promotion share & view tracking (covers ShareOfferDialog & /register?code=)
CREATE TABLE IF NOT EXISTS public.offer_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('coupon', 'voucher', 'promotion')),
  entity_id uuid,
  code text NOT NULL DEFAULT '',
  event text NOT NULL CHECK (event IN ('shared', 'viewed', 'copied', 'downloaded', 'emailed')),
  channel text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  visitor_hash text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offer_share_events_code_idx ON public.offer_share_events (upper(code), created_at DESC);
CREATE INDEX IF NOT EXISTS offer_share_events_created_idx ON public.offer_share_events (created_at DESC);
ALTER TABLE public.offer_share_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offer_share_events FROM PUBLIC, anon;
GRANT SELECT ON public.offer_share_events TO authenticated;
GRANT ALL ON public.offer_share_events TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'offer_share_events' AND policyname = 'offer_share_events_admin_read') THEN
    CREATE POLICY offer_share_events_admin_read ON public.offer_share_events
      FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin') OR public.has_platform_permission('growth.manage'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.track_offer_share_event(
  _entity_type text,
  _code text,
  _event text,
  _channel text DEFAULT '',
  _source text DEFAULT '',
  _visitor_hash text DEFAULT NULL,
  _entity_id uuid DEFAULT NULL,
  _actor_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_code text := upper(left(trim(coalesce(_code, '')), 60));
  v_hash text := nullif(trim(coalesce(_visitor_hash, '')), '');
BEGIN
  IF _entity_type NOT IN ('coupon', 'voucher', 'promotion') THEN RETURN false; END IF;
  IF _event NOT IN ('shared', 'viewed', 'copied', 'downloaded', 'emailed') THEN RETURN false; END IF;
  IF v_code = '' AND _entity_id IS NULL THEN RETURN false; END IF;
  -- Deduplicate repeat page views from same visitor within 10 minutes
  IF _event = 'viewed' AND v_hash IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.offer_share_events
      WHERE entity_type = _entity_type
        AND upper(code) = v_code
        AND event = 'viewed'
        AND visitor_hash = v_hash
        AND created_at >= now() - interval '10 minutes'
    ) THEN
      RETURN true;
    END IF;
  END IF;
  INSERT INTO public.offer_share_events (entity_type, entity_id, code, event, channel, source, visitor_hash, actor_id)
  VALUES (
    _entity_type,
    _entity_id,
    v_code,
    _event,
    left(trim(coalesce(_channel, '')), 40),
    left(trim(coalesce(_source, '')), 60),
    CASE WHEN v_hash IS NOT NULL AND v_hash ~ '^[a-f0-9]{16,128}$' THEN v_hash ELSE NULL END,
    coalesce(_actor_id, auth.uid())
  );
  RETURN true;
END $function$;
REVOKE ALL ON FUNCTION public.track_offer_share_event(text, text, text, text, text, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_offer_share_event(text, text, text, text, text, text, uuid, uuid) TO anon, authenticated, service_role;

-- 3b. Loyalty / StampPass share, join & card view channel tracking
CREATE TABLE IF NOT EXISTS public.loyalty_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL,
  program_id uuid,
  card_id uuid,
  event text NOT NULL CHECK (event IN ('join_view', 'share_click', 'joined', 'checkin_view', 'card_view', 'pack_view', 'voucher_view', 'spin_view', 'challenge_view')),
  channel text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  visitor_hash text,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loyalty_share_events_biz_idx ON public.loyalty_share_events (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS loyalty_share_events_prog_idx ON public.loyalty_share_events (program_id, source, created_at DESC);
CREATE INDEX IF NOT EXISTS loyalty_share_events_created_idx ON public.loyalty_share_events (created_at DESC);
ALTER TABLE public.loyalty_share_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loyalty_share_events FROM PUBLIC, anon;
GRANT SELECT ON public.loyalty_share_events TO authenticated;
GRANT ALL ON public.loyalty_share_events TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'loyalty_share_events' AND policyname = 'loyalty_share_events_manage_read') THEN
    CREATE POLICY loyalty_share_events_manage_read ON public.loyalty_share_events
      FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin') OR public.can_manage_business(business_id));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.track_loyalty_share_event(
  _business_id text,
  _event text,
  _program_id uuid DEFAULT NULL,
  _card_id uuid DEFAULT NULL,
  _channel text DEFAULT '',
  _source text DEFAULT '',
  _visitor_hash text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_hash text := nullif(trim(coalesce(_visitor_hash, '')), '');
  v_src text := regexp_replace(lower(left(trim(coalesce(_source, '')), 40)), '[^a-z0-9_-]', '', 'g');
BEGIN
  IF _event NOT IN ('join_view', 'share_click', 'joined', 'checkin_view', 'card_view', 'pack_view', 'voucher_view', 'spin_view', 'challenge_view') THEN
    RETURN false;
  END IF;
  IF NOT public.business_publicly_listed(_business_id) AND NOT public.has_role(auth.uid(), 'admin') AND NOT public.can_manage_business(_business_id) THEN
    RETURN false;
  END IF;
  IF _event IN ('join_view', 'checkin_view', 'card_view', 'pack_view', 'voucher_view', 'spin_view', 'challenge_view') AND v_hash IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.loyalty_share_events
      WHERE business_id = _business_id
        AND event = _event
        AND coalesce(program_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_program_id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND coalesce(card_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_card_id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND visitor_hash = v_hash
        AND created_at >= now() - interval '5 minutes'
    ) THEN
      RETURN true;
    END IF;
  END IF;
  INSERT INTO public.loyalty_share_events (business_id, program_id, card_id, event, channel, source, visitor_hash, actor_id)
  VALUES (
    _business_id,
    _program_id,
    _card_id,
    _event,
    left(trim(coalesce(_channel, '')), 40),
    v_src,
    CASE WHEN v_hash IS NOT NULL AND v_hash ~ '^[a-f0-9]{16,128}$' THEN v_hash ELSE NULL END,
    auth.uid()
  );
  RETURN true;
END $function$;
REVOKE ALL ON FUNCTION public.track_loyalty_share_event(text, text, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_loyalty_share_event(text, text, uuid, uuid, text, text, text) TO anon, authenticated, service_role;

-- 3c. Referral link click tracking for ALL referral_codes (REF-, GRP-, AGY-, ENT-, and affiliates)
CREATE TABLE IF NOT EXISTS public.referral_link_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id uuid NOT NULL REFERENCES public.referral_codes(id) ON DELETE CASCADE,
  code text NOT NULL,
  business_id text,
  group_id uuid,
  affiliate_id uuid,
  visitor_hash text NOT NULL,
  day date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  path text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code_id, visitor_hash, day)
);
CREATE INDEX IF NOT EXISTS referral_link_clicks_created_idx ON public.referral_link_clicks (created_at DESC);
ALTER TABLE public.referral_link_clicks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_link_clicks FROM PUBLIC, anon;
GRANT SELECT ON public.referral_link_clicks TO authenticated;
GRANT ALL ON public.referral_link_clicks TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'referral_link_clicks' AND policyname = 'referral_link_clicks_admin_read') THEN
    CREATE POLICY referral_link_clicks_admin_read ON public.referral_link_clicks
      FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin') OR public.has_platform_permission('growth.manage'));
  END IF;
END $$;

-- Update track_affiliate_click so REF-/GRP-/AGY-/ENT- codes record clicks too
CREATE OR REPLACE FUNCTION public.track_affiliate_click(_code text, _visitor text, _path text DEFAULT ''::text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_rc record;
  v_aff_id uuid;
BEGIN
  IF _visitor IS NULL OR char_length(_visitor) NOT BETWEEN 16 AND 128 THEN RETURN false; END IF;
  SELECT rc.id, rc.code, rc.business_id, rc.group_id, rc.affiliate_id
    INTO v_rc
    FROM public.referral_codes rc
   WHERE upper(rc.code) = upper(trim(coalesce(_code, '')))
     AND rc.active
   LIMIT 1;
  IF v_rc.id IS NULL THEN RETURN false; END IF;

  INSERT INTO public.referral_link_clicks (code_id, code, business_id, group_id, affiliate_id, visitor_hash, path)
  VALUES (v_rc.id, v_rc.code, v_rc.business_id, v_rc.group_id, v_rc.affiliate_id, _visitor, left(coalesce(_path, ''), 200))
  ON CONFLICT (code_id, visitor_hash, day) DO NOTHING;

  IF v_rc.affiliate_id IS NOT NULL THEN
    SELECT a.id INTO v_aff_id FROM public.affiliates a WHERE a.id = v_rc.affiliate_id AND a.status = 'approved';
    IF v_aff_id IS NOT NULL THEN
      INSERT INTO public.affiliate_link_clicks (affiliate_id, visitor_hash, path)
      VALUES (v_aff_id, _visitor, left(coalesce(_path, ''), 200))
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  RETURN true;
END $function$;

-- 3d. Bulk QR public profile views, clicks, activated QR rescans, and QR export events
CREATE OR REPLACE FUNCTION public.bulk_qr_profile_event(
  _qr_id text,
  _event text,
  _channel text DEFAULT '',
  _visitor_hash text DEFAULT NULL,
  _details jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_hash text := nullif(trim(coalesce(_visitor_hash, '')), '');
BEGIN
  IF _event NOT IN ('profile_view', 'profile_click', 'activated_qr_rescan', 'qr_exported') THEN
    RETURN false;
  END IF;
  SELECT id INTO v_id FROM public.bulk_qr_inventory WHERE upper(qr_id) = upper(trim(coalesce(_qr_id, ''))) AND deleted_at IS NULL LIMIT 1;
  IF v_id IS NULL THEN RETURN false; END IF;

  IF _event IN ('profile_view', 'activated_qr_rescan') AND v_hash IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.bulk_qr_events
      WHERE qr_id = v_id AND event = _event AND visitor_hash = v_hash AND created_at >= now() - interval '5 minutes'
    ) THEN
      RETURN true;
    END IF;
  END IF;

  INSERT INTO public.bulk_qr_events (qr_id, event, channel, visitor_hash, details, actor_id)
  VALUES (
    v_id,
    _event,
    nullif(left(trim(coalesce(_channel, '')), 40), ''),
    CASE WHEN v_hash IS NOT NULL AND v_hash ~ '^[a-f0-9]{16,128}$' THEN v_hash ELSE NULL END,
    coalesce(_details, '{}'::jsonb),
    auth.uid()
  );
  RETURN true;
END $function$;
REVOKE ALL ON FUNCTION public.bulk_qr_profile_event(text, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bulk_qr_profile_event(text, text, text, text, jsonb) TO anon, authenticated, service_role;

-- 3e. Owner Smart QR / NFC scan count summary (lets owners see scans on their assigned codes)
CREATE OR REPLACE FUNCTION public.owner_smart_qr_scan_counts(_business_id text)
RETURNS TABLE(code_id uuid, qr_scans bigint, nfc_taps bigint, unresolved bigint, last_scan_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.can_manage_business(_business_id)) THEN
    RAISE EXCEPTION 'You cannot view Smart QR scan counts for this business.';
  END IF;
  RETURN QUERY
    SELECT
      sc.id AS code_id,
      count(ev.id) FILTER (WHERE ev.via = 'qr' AND ev.resolved) AS qr_scans,
      count(ev.id) FILTER (WHERE ev.via = 'nfc' AND ev.resolved) AS nfc_taps,
      count(ev.id) FILTER (WHERE NOT ev.resolved) AS unresolved,
      max(ev.created_at) AS last_scan_at
    FROM public.smart_codes sc
    LEFT JOIN public.smart_scan_events ev ON ev.code_id = sc.id
    WHERE sc.business_id = _business_id
    GROUP BY sc.id;
END $function$;
REVOKE ALL ON FUNCTION public.owner_smart_qr_scan_counts(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_smart_qr_scan_counts(text) TO authenticated, service_role;

-- 3f. Tighten track_event() so deleted/inactive businesses stop logging public visitor noise
CREATE OR REPLACE FUNCTION public.track_event(_business_id text, _event text, _source text DEFAULT ''::text, _page_id uuid DEFAULT NULL::uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _event NOT IN ('review_page_view','qr_scan','google_open','card_view','landing_view','whatsapp_click','phone_click','directions_click','cta_click','catalogue_view','review_destination_click') THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.businesses
    WHERE id = _business_id
      AND deleted_at IS NULL
      AND account_status NOT IN ('suspended','archived','inactive')
  ) THEN
    RETURN false;
  END IF;
  IF _page_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.landing_pages WHERE id = _page_id AND business_id = _business_id) THEN
    _page_id := NULL;
  END IF;
  INSERT INTO public.growth_events (business_id, event, source, landing_page_id)
  VALUES (_business_id, _event, left(coalesce(_source, ''), 60), _page_id);
  RETURN true;
END;
$function$;

-- 4. Unified Log Retention Settings, Cleanup Audit Runs & Auto-Clear Engine
CREATE TABLE IF NOT EXISTS public.log_retention_settings (
  log_key text PRIMARY KEY,
  label text NOT NULL,
  module_group text NOT NULL,
  description text NOT NULL DEFAULT '',
  retention_days integer NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 3650),
  auto_clear_enabled boolean NOT NULL DEFAULT false,
  last_auto_cleared_at timestamptz,
  last_deleted_count integer NOT NULL DEFAULT 0,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.log_retention_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.log_retention_settings FROM PUBLIC, anon;
GRANT SELECT ON public.log_retention_settings TO authenticated;
GRANT ALL ON public.log_retention_settings TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'log_retention_settings' AND policyname = 'log_retention_settings_admin_read') THEN
    CREATE POLICY log_retention_settings_admin_read ON public.log_retention_settings
      FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.log_cleanup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  log_key text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('all', 'older_than', 'auto', 'failed', 'resolved', 'read')),
  older_than_days integer,
  deleted_count integer NOT NULL DEFAULT 0,
  protected_count integer NOT NULL DEFAULT 0,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS log_cleanup_runs_created_idx ON public.log_cleanup_runs (created_at DESC);
ALTER TABLE public.log_cleanup_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.log_cleanup_runs FROM PUBLIC, anon;
GRANT SELECT ON public.log_cleanup_runs TO authenticated;
GRANT ALL ON public.log_cleanup_runs TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'log_cleanup_runs' AND policyname = 'log_cleanup_runs_admin_read') THEN
    CREATE POLICY log_cleanup_runs_admin_read ON public.log_cleanup_runs
      FOR SELECT TO authenticated
      USING (public.has_role(auth.uid(), 'admin'));
  END IF;
END $$;

INSERT INTO public.log_retention_settings (log_key, label, module_group, description, retention_days, auto_clear_enabled)
VALUES
  ('audit_logs', 'Platform Activity & Audit Log', 'Platform & Security', 'Admin and business activity events (deletion_audit_logs remains immutable).', 180, false),
  ('login_attempts', 'Login Attempt Rate-Limit Log', 'Platform & Security', 'IP/identifier throttling rows for password & wallet logins.', 14, true),
  ('ai_call_logs', 'AI Request & Lifecycle Logs', 'AI Provider Hub', 'Rolls up billing totals into ai_usage_rollups and protects current-month billable calls.', 90, true),
  ('ai_requests', 'Public AI Draft Rate-Limit Log', 'AI Provider Hub', 'Hashed visitor rate-limit records for public AI drafting.', 30, true),
  ('bulk_qr_events', 'Bulk QR Activity & Scan Events', 'Bulk QR', 'Invitation opens, handoffs, resends, profile views, clicks & exports.', 180, false),
  ('bulk_qr_attempts', 'Bulk QR Rate-Limit Attempts', 'Bulk QR', 'Anti-abuse attempt logs for public QR claiming.', 30, true),
  ('admin_notifications', 'Admin Notifications Inbox', 'Bulk QR', 'Notifications bell feed for registrations, leads & enquiries.', 60, false),
  ('smart_scan_events', 'Smart QR & NFC Scan Events', 'Smart NFC & QR', 'QR scan and NFC tap telemetry from /s/<code>.', 180, false),
  ('smart_code_history', 'Smart QR Lifecycle History', 'Smart NFC & QR', 'Assignment, lock, target change and unlink event log.', 365, false),
  ('nfc_encoding_logs', 'NFC Encoding Logs', 'Smart NFC & QR', 'Hardware NFC write/verify operation records.', 180, false),
  ('fraud_events', 'Growth Fraud Review Queue', 'Growth & Revenue', 'Flagged referral/coupon fraud review events.', 180, false),
  ('growth_events', 'Customer Funnel & QR Events', 'Growth & Revenue', 'Review page views, QR scans, card views, landing clicks & CTA events.', 180, false),
  ('brand_events', 'Brand Campaign Events', 'Growth & Revenue', 'ReviewGeniePro /go/<code> QR scans & brand CTA events.', 180, false),
  ('promotion_events', 'Promotion Offer Events', 'Vouchers & Coupons', 'Public promotion offer shares and views.', 180, false),
  ('offer_share_events', 'Voucher & Coupon Share Logs', 'Vouchers & Coupons', 'Share, copy, download, email & /register?code= view events.', 180, false),
  ('coupon_attempts', 'Coupon Failed-Attempt Log', 'Vouchers & Coupons', 'Rate-limit logs for incorrect coupon/voucher attempts.', 30, true),
  ('coupon_notice_log', 'Coupon Expiry Notice Log', 'Vouchers & Coupons', 'Deduplication log for expiry reminder notices.', 90, true),
  ('affiliate_link_clicks', 'Affiliate Link Click Log', 'Growth & Revenue', 'Daily unique clicks on approved affiliate links.', 180, false),
  ('referral_link_clicks', 'Business & Org Referral Clicks', 'Growth & Revenue', 'Daily unique clicks on REF-, GRP-, AGY-, ENT- links.', 180, false),
  ('ad_event_deliveries', 'Ad Conversion Delivery Logs', 'Growth & Revenue', 'Meta/Google server-side conversion delivery attempts.', 60, true),
  ('ad_conversion_events', 'Ad Conversion Events', 'Growth & Revenue', 'Recorded server-side conversion events for ad platforms.', 180, false),
  ('wallet_integration_log', 'Wallet Pass Integration Log', 'Loyalty & Wallets', 'Google & Apple Wallet sync diagnostic logs.', 60, true),
  ('loyalty_notification_log', 'Loyalty Notification Log', 'Loyalty & Wallets', 'Footfall, retention & pass reminder send logs.', 90, false),
  ('loyalty_counter_scans', 'Loyalty Counter QR Scan Log', 'Loyalty & Wallets', 'Live counter rotating-QR claim attempts.', 90, false),
  ('loyalty_share_events', 'Loyalty Share & Join Events', 'Loyalty & Wallets', 'Channel-tracked /join, Share Kit, card/pack/voucher view events.', 180, false),
  ('review_response_history', 'AI Review Reply History', 'Reviews & Replies', 'Generated, edited & posted review reply draft logs.', 365, false),
  ('email_logs', 'Transactional Email Logs', 'Email & Integrations', 'SMTP & Resend delivery logs with provider & error details.', 90, false),
  ('api_error_logs', 'API Error Logs', 'Email & Integrations', 'Captured server/API error events & resolution status.', 60, false),
  ('api_health_checks', 'API Health Check Log', 'Email & Integrations', 'Endpoint probe results & response latency history.', 30, true),
  ('webhook_deliveries', 'Webhook Delivery Logs', 'Email & Integrations', 'Outbound webhook delivery attempts & status codes.', 60, true),
  ('background_job_runs', 'Background Worker Job Runs', 'Email & Integrations', 'BullMQ scheduled job run summaries & timings.', 30, true),
  ('url_redirect_hits', 'Short URL Redirect Hits', 'Email & Integrations', 'Daily aggregated redirect hit rows.', 180, false),
  ('icon_generation_log', 'Icon Generation Logs', 'AI Provider Hub', 'AI icon studio generation attempts & timing logs.', 90, true),
  ('auth_otp_challenges', 'Expired Login OTP Challenges', 'Platform & Security', 'Consumed or expired hashed OTP challenge records.', 1, true)
ON CONFLICT (log_key) DO NOTHING;

-- Internal unified clear executor (strictly Master Admin or service/postgres cron)
CREATE OR REPLACE FUNCTION public.master_clear_logs(
  _log_key text,
  _mode text DEFAULT 'all',
  _older_than_days integer DEFAULT NULL,
  _reason text DEFAULT 'Cleared by Master Admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_system boolean := (coalesce(auth.role(), '') = 'service_role' OR (auth.uid() IS NULL AND session_user = 'postgres'));
  v_is_admin boolean := (auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'));
  v_cutoff timestamptz;
  v_deleted integer := 0;
  v_protected integer := 0;
  v_ids bigint[];
  v_month_start timestamptz := date_trunc('month', now());
  v_ai_days integer;
BEGIN
  IF NOT (v_is_system OR v_is_admin) THEN
    RAISE EXCEPTION 'Only Master Admin can clear platform logs.';
  END IF;
  IF _mode NOT IN ('all', 'older_than', 'auto') THEN
    RAISE EXCEPTION 'Invalid clear mode: %', _mode;
  END IF;
  IF _mode IN ('older_than', 'auto') THEN
    IF _older_than_days IS NULL OR _older_than_days < 1 THEN
      RAISE EXCEPTION 'Retention days must be at least 1.';
    END IF;
    v_cutoff := now() - make_interval(days => _older_than_days);
  END IF;

  IF _log_key = 'ai_call_logs' THEN
    SELECT array_agg(id) filter (where not (ok and not coalesce(is_test, false) and created_at >= v_month_start)),
           count(*) filter (where ok and not coalesce(is_test, false) and created_at >= v_month_start)
      INTO v_ids, v_protected
      FROM public.ai_call_logs
     WHERE (v_cutoff IS NULL OR created_at < v_cutoff);
    v_deleted := public.ai_logs_rollup_and_delete(coalesce(v_ids, '{}'));
    IF v_cutoff IS NULL THEN
      DELETE FROM public.ai_request_history WHERE created_at < v_month_start;
    ELSE
      DELETE FROM public.ai_request_history WHERE created_at < least(v_cutoff, v_month_start);
    END IF;
  ELSIF _log_key = 'bulk_qr_events' THEN
    PERFORM set_config('app.master_log_clear', 'on', true);
    IF v_cutoff IS NULL THEN
      DELETE FROM public.bulk_qr_events;
    ELSE
      DELETE FROM public.bulk_qr_events WHERE created_at < v_cutoff;
    END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'audit_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.audit_logs; ELSE DELETE FROM public.audit_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'login_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.login_attempts; ELSE DELETE FROM public.login_attempts WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ai_requests' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ai_requests; ELSE DELETE FROM public.ai_requests WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'bulk_qr_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.bulk_qr_attempts; ELSE DELETE FROM public.bulk_qr_attempts WHERE at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'admin_notifications' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.admin_notifications; ELSE DELETE FROM public.admin_notifications WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'smart_scan_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.smart_scan_events; ELSE DELETE FROM public.smart_scan_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'smart_code_history' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.smart_code_history; ELSE DELETE FROM public.smart_code_history WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'nfc_encoding_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.nfc_encoding_logs; ELSE DELETE FROM public.nfc_encoding_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'fraud_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.fraud_events; ELSE DELETE FROM public.fraud_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'growth_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.growth_events; ELSE DELETE FROM public.growth_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'brand_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.brand_events; ELSE DELETE FROM public.brand_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'promotion_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.promotion_events; ELSE DELETE FROM public.promotion_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'offer_share_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.offer_share_events; ELSE DELETE FROM public.offer_share_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'coupon_attempts' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.coupon_attempts; ELSE DELETE FROM public.coupon_attempts WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'coupon_notice_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.coupon_notice_log; ELSE DELETE FROM public.coupon_notice_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'affiliate_link_clicks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.affiliate_link_clicks; ELSE DELETE FROM public.affiliate_link_clicks WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'referral_link_clicks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.referral_link_clicks; ELSE DELETE FROM public.referral_link_clicks WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ad_event_deliveries' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ad_event_deliveries; ELSE DELETE FROM public.ad_event_deliveries WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'ad_conversion_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.ad_conversion_events; ELSE DELETE FROM public.ad_conversion_events WHERE occurred_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'wallet_integration_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.wallet_integration_log; ELSE DELETE FROM public.wallet_integration_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_notification_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_notification_log; ELSE DELETE FROM public.loyalty_notification_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_counter_scans' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_counter_scans; ELSE DELETE FROM public.loyalty_counter_scans WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'loyalty_share_events' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.loyalty_share_events; ELSE DELETE FROM public.loyalty_share_events WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'review_response_history' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.review_response_history; ELSE DELETE FROM public.review_response_history WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'email_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.email_logs; ELSE DELETE FROM public.email_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'api_error_logs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.api_error_logs; ELSE DELETE FROM public.api_error_logs WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'api_health_checks' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.api_health_checks; ELSE DELETE FROM public.api_health_checks WHERE checked_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'webhook_deliveries' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.webhook_deliveries; ELSE DELETE FROM public.webhook_deliveries WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'background_job_runs' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.background_job_runs; ELSE DELETE FROM public.background_job_runs WHERE started_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'url_redirect_hits' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.url_redirect_hits; ELSE DELETE FROM public.url_redirect_hits WHERE day < v_cutoff::date; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'icon_generation_log' THEN
    IF v_cutoff IS NULL THEN DELETE FROM public.icon_generation_log; ELSE DELETE FROM public.icon_generation_log WHERE created_at < v_cutoff; END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSIF _log_key = 'auth_otp_challenges' THEN
    IF v_cutoff IS NULL THEN
      DELETE FROM public.auth_otp_challenges WHERE expires_at < now() OR consumed_at IS NOT NULL;
    ELSE
      DELETE FROM public.auth_otp_challenges WHERE (expires_at < now() OR consumed_at IS NOT NULL) AND created_at < v_cutoff;
    END IF;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
  ELSE
    RAISE EXCEPTION 'Unknown or protected log key: %', _log_key;
  END IF;

  INSERT INTO public.log_cleanup_runs (actor_id, log_key, mode, older_than_days, deleted_count, protected_count, reason)
  VALUES (auth.uid(), _log_key, _mode, _older_than_days, v_deleted, coalesce(v_protected, 0), left(trim(coalesce(_reason, '')), 300));

  IF _log_key = 'ai_call_logs' AND _older_than_days IS NOT NULL THEN
    SELECT log_retention_days INTO v_ai_days FROM public.ai_platform_settings WHERE id = 1;
    IF v_ai_days IS NOT NULL AND _mode = 'auto' THEN
      NULL;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'log_key', _log_key, 'deleted', v_deleted, 'protected', coalesce(v_protected, 0));
END $function$;
REVOKE ALL ON FUNCTION public.master_clear_logs(text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_clear_logs(text, text, integer, text) TO authenticated, service_role;

-- Scheduled auto-clear runner (invoked by BullMQ worker + Master Admin "Run auto-clear now")
CREATE OR REPLACE FUNCTION public.run_auto_log_cleanups()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_system boolean := (coalesce(auth.role(), '') = 'service_role' OR (auth.uid() IS NULL AND session_user = 'postgres'));
  v_is_admin boolean := (auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'));
  r record;
  v_res jsonb;
  v_total integer := 0;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF NOT (v_is_system OR v_is_admin) THEN
    RAISE EXCEPTION 'Only Master Admin or scheduled worker can run auto-clear logs.';
  END IF;
  FOR r IN
    SELECT log_key, retention_days
      FROM public.log_retention_settings
     WHERE auto_clear_enabled = true AND retention_days >= 1
     ORDER BY log_key
  LOOP
    v_res := public.master_clear_logs(r.log_key, 'auto', r.retention_days, 'Scheduled auto-clear retention (' || r.retention_days || 'd)');
    UPDATE public.log_retention_settings
       SET last_auto_cleared_at = now(),
           last_deleted_count = coalesce((v_res->>'deleted')::integer, 0)
     WHERE log_key = r.log_key;
    v_total := v_total + coalesce((v_res->>'deleted')::integer, 0);
    v_results := v_results || jsonb_build_array(v_res);
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'total_deleted', v_total, 'results', v_results);
END $function$;
REVOKE ALL ON FUNCTION public.run_auto_log_cleanups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_auto_log_cleanups() TO authenticated, service_role;

-- 5. OTP Login Challenges (private service-role-only; hashes only, never plaintext)
CREATE TABLE IF NOT EXISTS public.auth_otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL DEFAULT 'login',
  channel text NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  identifier_hash text NOT NULL,
  user_id uuid,
  login_email text NOT NULL DEFAULT '',
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  consumed_at timestamptz,
  ip_hash text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_otp_challenges_ident_idx ON public.auth_otp_challenges (identifier_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS auth_otp_challenges_ip_idx ON public.auth_otp_challenges (ip_hash, created_at DESC);
ALTER TABLE public.auth_otp_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_otp_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.auth_otp_challenges TO service_role;

CREATE OR REPLACE FUNCTION public.issue_auth_otp(
  _identifier_hash text,
  _channel text,
  _user_id uuid,
  _login_email text,
  _code_hash text,
  _ip_hash text,
  _ttl_seconds integer DEFAULT 600
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_recent_id integer;
  v_recent_ip integer;
  v_cooldown integer;
  v_ttl integer := greatest(120, least(coalesce(_ttl_seconds, 600), 1800));
BEGIN
  IF _channel NOT IN ('email', 'sms', 'whatsapp') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_channel');
  END IF;
  SELECT count(*) INTO v_cooldown
    FROM public.auth_otp_challenges
   WHERE identifier_hash = _identifier_hash AND created_at > now() - interval '60 seconds';
  IF v_cooldown > 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'cooldown');
  END IF;
  SELECT count(*) INTO v_recent_id
    FROM public.auth_otp_challenges
   WHERE identifier_hash = _identifier_hash AND created_at > now() - interval '15 minutes';
  IF v_recent_id >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'rate_limited');
  END IF;
  IF coalesce(_ip_hash, '') <> '' THEN
    SELECT count(*) INTO v_recent_ip
      FROM public.auth_otp_challenges
     WHERE ip_hash = _ip_hash AND created_at > now() - interval '15 minutes';
    IF v_recent_ip >= 20 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'ip_rate_limited');
    END IF;
  END IF;

  -- Invalidate prior unconsumed challenges for the same identifier
  UPDATE public.auth_otp_challenges
     SET consumed_at = now()
   WHERE identifier_hash = _identifier_hash AND consumed_at IS NULL;

  INSERT INTO public.auth_otp_challenges (channel, identifier_hash, user_id, login_email, code_hash, expires_at, ip_hash)
  VALUES (_channel, _identifier_hash, _user_id, coalesce(_login_email, ''), _code_hash, now() + make_interval(secs => v_ttl), coalesce(_ip_hash, ''));

  RETURN jsonb_build_object('ok', true, 'expires_in', v_ttl);
END $function$;
REVOKE ALL ON FUNCTION public.issue_auth_otp(text, text, uuid, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_auth_otp(text, text, uuid, text, text, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.consume_auth_otp(
  _identifier_hash text,
  _code_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_row public.auth_otp_challenges;
BEGIN
  SELECT * INTO v_row
    FROM public.auth_otp_challenges
   WHERE identifier_hash = _identifier_hash
     AND consumed_at IS NULL
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_row.expires_at < now() THEN
    UPDATE public.auth_otp_challenges SET consumed_at = now() WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF v_row.attempts >= v_row.max_attempts THEN
    UPDATE public.auth_otp_challenges SET consumed_at = now() WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many_attempts');
  END IF;

  UPDATE public.auth_otp_challenges SET attempts = attempts + 1 WHERE id = v_row.id;

  IF v_row.code_hash <> _code_hash THEN
    IF v_row.attempts + 1 >= v_row.max_attempts THEN
      UPDATE public.auth_otp_challenges SET consumed_at = now() WHERE id = v_row.id;
      RETURN jsonb_build_object('ok', false, 'reason', 'too_many_attempts');
    END IF;
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_code', 'remaining', v_row.max_attempts - (v_row.attempts + 1));
  END IF;

  UPDATE public.auth_otp_challenges SET consumed_at = now() WHERE id = v_row.id;
  RETURN jsonb_build_object('ok', true, 'user_id', v_row.user_id, 'login_email', v_row.login_email, 'channel', v_row.channel);
END $function$;
REVOKE ALL ON FUNCTION public.consume_auth_otp(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_otp(text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
