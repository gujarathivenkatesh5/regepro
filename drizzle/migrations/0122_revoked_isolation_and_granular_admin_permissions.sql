-- ===== 1. Permission catalogue (granular Smart Connect, Bulk QR and revoked-record permissions) =====
CREATE OR REPLACE FUNCTION public.platform_permission_catalog()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT ARRAY[
  'businesses.view','businesses.manage','activity.view','payments.view','payments.manage','support.view','security.manage','templates.manage','ai.manage',
  'smart_connect.manage','viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access','ai_logs.view','ai_logs.delete',
  'promotions.view','promotions.manage','promotions.approve','promotions.export',
  'smart.view','smart.qr.generate','smart.qr.edit','smart.qr.status','smart.qr.revoke','smart.qr.delete','smart.qr.export',
  'smart.batch.manage','smart.batch.pause','smart.batch.archive','smart.batch.delete',
  'bulk.view','bulk.generate','bulk.campaigns.manage','bulk.campaigns.delete','bulk.batches.manage','bulk.batches.delete','bulk.recipients.manage',
  'bulk.distribute','bulk.pause','bulk.recall','bulk.revoke','bulk.archive','bulk.delete','bulk.settings.manage','bulk.reports.view','bulk.export',
  'bulk.leads.view','bulk.leads.manage','bulk.leads.export','bulk.notifications.view','bulk.audit.view','bulk.requests.manage',
  'revoked.view','revoked.history','revoked.restore','revoked.delete','revoked.export','revoked.policy.manage'
]::text[] $$;

CREATE OR REPLACE FUNCTION public.platform_permission_ok(_perm text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT _perm = ANY(public.platform_permission_catalog()) $$;

CREATE OR REPLACE FUNCTION public.platform_permission_is_read(_perm text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT _perm IN ('businesses.view','activity.view','payments.view','support.view','ai_logs.view','promotions.view','promotions.export',
    'smart.view','bulk.view','bulk.reports.view','bulk.leads.view','bulk.notifications.view','bulk.audit.view','revoked.view','revoked.history') $$;

CREATE OR REPLACE FUNCTION public.my_platform_access()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)
  WHEN public.has_role(auth.uid(), 'admin') THEN jsonb_build_object('master', true, 'role', 'Main admin', 'role_key', 'master', 'permissions', to_jsonb(public.platform_permission_catalog()))
  ELSE coalesce((SELECT jsonb_build_object('master', false, 'role', r.name, 'role_key', r.key, 'permissions', to_jsonb(r.permissions))
    FROM public.platform_admins a JOIN public.platform_admin_roles r ON r.id = a.role_id WHERE a.user_id = auth.uid() AND a.active AND r.active),
    jsonb_build_object('master', false, 'role', null, 'role_key', null, 'permissions', '[]'::jsonb)) END $$;

-- Name of the caller's admin role at the time of an action (for the audit trail).
CREATE OR REPLACE FUNCTION public.platform_role_label(_uid uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _uid IS NULL THEN 'system' WHEN public.has_role(_uid, 'admin') THEN 'Main admin'
    ELSE coalesce((SELECT r.name FROM public.platform_admins a JOIN public.platform_admin_roles r ON r.id = a.role_id WHERE a.user_id = _uid AND a.active AND r.active), 'No admin role') END $$;
REVOKE ALL ON FUNCTION public.platform_role_label(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_role_label(uuid) TO service_role;

-- Smart Connect: the legacy full-access permission is an explicit "all Smart Connect actions" grant; otherwise the exact permission is needed.
CREATE OR REPLACE FUNCTION public.smart_can(_perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_platform_permission('smart_connect.manage') OR public.has_platform_permission(_perm) $$;
REVOKE ALL ON FUNCTION public.smart_can(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.smart_can(text) TO authenticated, service_role;

-- Nobody but the main admin may hand out a permission they do not hold themselves.
CREATE OR REPLACE FUNCTION public.platform_role_save(_id uuid, _name text, _description text, _permissions text[], _active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; bad text; perms text[]; r public.platform_admin_roles; master boolean := public.has_role(auth.uid(), 'admin'); before text[];
BEGIN
  IF NOT public.has_platform_permission('admins.manage') THEN RAISE EXCEPTION 'Only a Super Admin can change admin roles'; END IF;
  SELECT p INTO bad FROM unnest(coalesce(_permissions, '{}')) p WHERE NOT public.platform_permission_ok(p) LIMIT 1;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Unknown permission: %', bad; END IF;
  perms := (SELECT coalesce(array_agg(DISTINCT p ORDER BY p), '{}') FROM unnest(coalesce(_permissions, '{}')) p);
  IF 'admins.manage' = ANY(perms) AND NOT master THEN RAISE EXCEPTION 'Only the main admin can create or change roles that manage the admin team'; END IF;
  IF NOT master THEN
    SELECT p INTO bad FROM unnest(perms) p WHERE NOT public.has_platform_permission(p) LIMIT 1;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'You cannot grant a permission you do not have yourself (%)', bad; END IF;
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.platform_admin_roles (name, description, permissions, active) VALUES (trim(_name), coalesce(_description, ''), perms, coalesce(_active, true)) RETURNING id INTO rid;
    before := '{}';
  ELSE
    SELECT * INTO r FROM public.platform_admin_roles WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Role not found'; END IF;
    IF r.is_system AND NOT master THEN RAISE EXCEPTION 'Only the main admin can change built-in roles'; END IF;
    IF 'admins.manage' = ANY(r.permissions) AND NOT master THEN RAISE EXCEPTION 'Only the main admin can change the Super Admin role'; END IF;
    IF EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.role_id = _id AND a.user_id = auth.uid()) THEN RAISE EXCEPTION 'You cannot change the role you hold yourself'; END IF;
    IF r.read_only AND EXISTS (SELECT 1 FROM unnest(perms) p WHERE NOT public.platform_permission_is_read(p)) THEN RAISE EXCEPTION 'This role is read-only and can only hold view permissions'; END IF;
    before := r.permissions;
    UPDATE public.platform_admin_roles SET name = trim(_name), description = coalesce(_description, ''), permissions = perms, active = coalesce(_active, true), updated_at = now() WHERE id = _id RETURNING id INTO rid;
  END IF;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (auth.uid(), null, 'platform_role.saved', jsonb_build_object('role', rid, 'name', trim(_name), 'permissions', perms, 'active', _active,
    'added', (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM unnest(perms) p WHERE NOT p = ANY(before)),
    'removed', (SELECT coalesce(jsonb_agg(p), '[]'::jsonb) FROM unnest(before) p WHERE NOT p = ANY(perms))));
  INSERT INTO public.permission_audit_logs(actor_id, target_type, target_id, key, before, after)
  VALUES (auth.uid(), 'platform_role', rid::text, 'permissions', to_jsonb(before), to_jsonb(perms));
  RETURN rid;
END $$;

-- Existing roles that already run Smart Connect keep exactly the same abilities, now listed one by one.
UPDATE public.platform_admin_roles SET permissions = (SELECT array_agg(DISTINCT p ORDER BY p) FROM unnest(permissions || ARRAY['smart.view','smart.qr.generate','smart.qr.edit','smart.qr.status','smart.qr.revoke','smart.qr.delete','smart.qr.export','smart.batch.manage','smart.batch.pause','smart.batch.archive','smart.batch.delete']) p), updated_at = now()
WHERE 'smart_connect.manage' = ANY(permissions);

-- ===== 2. Immutable admin action audit =====
CREATE TABLE public.admin_action_audit (
  id bigserial PRIMARY KEY,
  actor_id uuid,
  actor_role text NOT NULL DEFAULT '',
  permission text NOT NULL DEFAULT '',
  module text NOT NULL CHECK (module IN ('smart','bulk','admin')),
  action text NOT NULL,
  target_type text NOT NULL DEFAULT '',
  target_id text NOT NULL DEFAULT '',
  target_label text NOT NULL DEFAULT '',
  batch_id uuid,
  campaign_id uuid,
  business_id text,
  prev_status text NOT NULL DEFAULT '',
  new_status text NOT NULL DEFAULT '',
  reason text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT 'ok' CHECK (result IN ('ok','denied','skipped','protected','failed')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_action_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.admin_action_audit_id_seq TO service_role;
ALTER TABLE public.admin_action_audit ENABLE ROW LEVEL SECURITY;
CREATE INDEX admin_action_audit_created_idx ON public.admin_action_audit (created_at DESC);
CREATE INDEX admin_action_audit_action_idx ON public.admin_action_audit (module, action);
CREATE INDEX admin_action_audit_target_idx ON public.admin_action_audit (target_type, target_id);
CREATE TRIGGER admin_action_audit_append_only BEFORE UPDATE OR DELETE ON public.admin_action_audit FOR EACH ROW EXECUTE FUNCTION public.bulk_qr_append_only();

CREATE OR REPLACE FUNCTION public.admin_audit(_actor uuid, _perm text, _module text, _action text, _target_type text, _target_id text, _label text,
  _batch uuid, _campaign uuid, _business text, _prev text, _new text, _reason text, _result text, _details jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.admin_action_audit(actor_id, actor_role, permission, module, action, target_type, target_id, target_label, batch_id, campaign_id, business_id, prev_status, new_status, reason, result, details)
  VALUES (_actor, public.platform_role_label(_actor), coalesce(_perm, ''), _module, _action, coalesce(_target_type, ''), coalesce(_target_id, ''), coalesce(_label, ''), _batch, _campaign, _business,
    coalesce(_prev, ''), coalesce(_new, ''), left(coalesce(_reason, ''), 300), coalesce(_result, 'ok'), coalesce(_details, '{}'::jsonb)) $$;
REVOKE ALL ON FUNCTION public.admin_audit(uuid, text, text, text, text, text, text, uuid, uuid, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_audit(uuid, text, text, text, text, text, text, uuid, uuid, text, text, text, text, text, jsonb) TO service_role;

-- ===== 3. Revocation state =====
ALTER TABLE public.bulk_qr_inventory ADD COLUMN revoked_at timestamptz, ADD COLUMN revoked_by uuid, ADD COLUMN revoke_reason text NOT NULL DEFAULT '', ADD COLUMN status_before_revoke text, ADD COLUMN token_reissued_at timestamptz;
ALTER TABLE public.bulk_qr_campaigns ADD COLUMN revoked_at timestamptz, ADD COLUMN revoked_by uuid, ADD COLUMN revoke_reason text NOT NULL DEFAULT '';
ALTER TABLE public.bulk_qr_batches ADD COLUMN revoked_at timestamptz, ADD COLUMN revoked_by uuid, ADD COLUMN revoke_reason text NOT NULL DEFAULT '';
ALTER TABLE public.smart_batches ADD COLUMN revoked_at timestamptz, ADD COLUMN revoked_by uuid, ADD COLUMN revoke_reason text NOT NULL DEFAULT '';
CREATE INDEX bulk_qr_inventory_revoked_idx ON public.bulk_qr_inventory (revoked_at) WHERE revoked_at IS NOT NULL;
CREATE INDEX smart_codes_removed_mode_idx ON public.smart_codes (removed_mode) WHERE removed_mode IS NOT NULL;

UPDATE public.bulk_qr_inventory i SET revoked_at = coalesce((SELECT max(e.created_at) FROM public.bulk_qr_events e WHERE e.qr_id = i.id AND e.event = 'revoked'), i.created_at),
  revoked_by = (SELECT e.actor_id FROM public.bulk_qr_events e WHERE e.qr_id = i.id AND e.event = 'revoked' ORDER BY e.created_at DESC LIMIT 1),
  revoke_reason = 'Revoked before reasons were recorded'
WHERE i.status = 'revoked' AND i.revoked_at IS NULL;
UPDATE public.bulk_qr_campaigns SET revoked_at = updated_at, revoke_reason = 'Revoked before reasons were recorded' WHERE status = 'revoked' AND revoked_at IS NULL;

ALTER TABLE public.smart_codes DROP CONSTRAINT smart_codes_removed_mode_check;
ALTER TABLE public.smart_codes ADD CONSTRAINT smart_codes_removed_mode_check CHECK (removed_mode IN ('archived','deleted','revoked'));

-- A revoked invitation's token can only be replaced (never reused) by the restore function, and only on an unclaimed QR.
CREATE OR REPLACE FUNCTION public.bulk_qr_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN
 IF TG_TABLE_NAME='bulk_qr_inventory' THEN
  IF NEW.status NOT IN('available','shared','opened','registration_started','activated','suspended','revoked','deleted','recalled') OR (NEW.product IS NOT NULL AND NEW.product NOT IN('basic','smart')) OR NEW.destination NOT IN('webpage','google') THEN RAISE EXCEPTION 'Invalid QR state'; END IF;
  IF TG_OP='UPDATE' AND NEW.token_hash<>OLD.token_hash AND NOT (coalesce(current_setting('app.bulk_token_reissue', true), '') = 'on' AND OLD.business_id IS NULL AND OLD.status = 'revoked') THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
  IF TG_OP='UPDATE' AND (NEW.qr_id<>OLD.qr_id OR NEW.batch_id<>OLD.batch_id OR (OLD.business_id IS NOT NULL AND (NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id))) THEN RAISE EXCEPTION 'QR identity and claimed ownership are permanent'; END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_settings' THEN IF NEW.trial_days<0 OR NEW.trial_days>90 OR NEW.resume_days<1 OR NEW.resume_days>30 OR NEW.phone!~'^[6-9][0-9]{9}$' OR length(NEW.brand_name)<2 OR length(NEW.cta)<5 THEN RAISE EXCEPTION 'Invalid branding or onboarding settings'; END IF;
 ELSIF TG_TABLE_NAME='bulk_qr_campaigns' THEN IF NEW.status NOT IN('active','paused','revoked') THEN RAISE EXCEPTION 'Invalid campaign state'; END IF; END IF; RETURN NEW; END $$;

-- ===== Distribution rules: per-action permissions, revoke reasons, revoked records skipped, audit per record =====
DO $do$
DECLARE f text;
BEGIN
  f := pg_get_functiondef('public.bulk_qr_dist_action(uuid,text,uuid[],jsonb)'::regprocedure);
  IF position($q$  v_channel text := _payload->>'channel'; v_staff uuid; v_campaign uuid;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$  v_channel text := _payload->>'channel'; v_staff uuid; v_campaign uuid;$q$, $q$  v_channel text := _payload->>'channel'; v_staff uuid; v_campaign uuid;
  v_perm text; v_reason text := left(trim(coalesce(_payload->>'reason', '')), 300); v_new text;$q$);
  IF position($q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;
  IF _action NOT IN ('edit','send','mark_failed','pause','resume','recall','reinstate','revoke','archive','restore','delete','delete_qr','notes','assign_staff','set_campaign') THEN RAISE EXCEPTION 'Unknown action'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;
  IF _action NOT IN ('edit','send','mark_failed','pause','resume','recall','reinstate','revoke','archive','restore','delete','delete_qr','notes','assign_staff','set_campaign') THEN RAISE EXCEPTION 'Unknown action'; END IF;$q$, $q$  v_perm := CASE WHEN _action IN ('edit','notes','assign_staff','set_campaign') THEN 'bulk.recipients.manage' WHEN _action IN ('send','mark_failed') THEN 'bulk.distribute'
    WHEN _action IN ('pause','resume') THEN 'bulk.pause' WHEN _action IN ('recall','reinstate') THEN 'bulk.recall' WHEN _action = 'revoke' THEN 'bulk.revoke'
    WHEN _action IN ('archive','restore') THEN 'bulk.archive' WHEN _action IN ('delete','delete_qr') THEN 'bulk.delete' END;
  IF v_perm IS NULL THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF NOT public.has_platform_permission_for(_actor, v_perm)
     AND NOT (_action = 'delete_qr' AND public.has_platform_permission_for(_actor, 'revoked.delete')) THEN
    RAISE EXCEPTION 'You do not have permission for this action (%)', v_perm;
  END IF;
  IF _action = 'revoke' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;$q$);
  IF position($q$    IF v_campaign IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = v_campaign AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$    IF v_campaign IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = v_campaign AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;$q$, $q$    IF v_campaign IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = v_campaign AND deleted_at IS NULL AND status <> 'revoked') THEN RAISE EXCEPTION 'Campaign not found or revoked'; END IF;$q$);
  IF position($q$      IF q.deleted_at IS NOT NULL AND _action <> 'restore' THEN outcome := 'skipped'; reason := 'QR is deleted';$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$      IF q.deleted_at IS NOT NULL AND _action <> 'restore' THEN outcome := 'skipped'; reason := 'QR is deleted';$q$, $q$      IF q.deleted_at IS NOT NULL AND _action <> 'restore' THEN outcome := 'skipped'; reason := 'QR is deleted';
      ELSIF q.status = 'revoked' AND _action NOT IN ('revoke','delete_qr') THEN outcome := 'skipped'; reason := 'Invitation is revoked — manage it in Revoked & Recalled';$q$);
  IF position($q$        ELSE UPDATE public.bulk_qr_inventory SET status = 'revoked' WHERE id = v_id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'revoked', _actor); END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$        ELSE UPDATE public.bulk_qr_inventory SET status = 'revoked' WHERE id = v_id; INSERT INTO public.bulk_qr_events(qr_id, event, actor_id) VALUES (v_id, 'revoked', _actor); END IF;$q$, $q$        ELSE UPDATE public.bulk_qr_inventory SET status = 'revoked', revoked_at = now(), revoked_by = _actor, revoke_reason = v_reason, status_before_revoke = q.status WHERE id = v_id;
          INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (v_id, 'revoked', _actor, jsonb_build_object('reason', v_reason)); END IF;$q$);
  IF position($q$    res := res || jsonb_build_array(jsonb_build_object('id', v_id, 'qrId', q.qr_id, 'outcome', outcome, 'reason', reason));$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_dist_action: expected text not found'; END IF;
  f := replace(f, $q$    res := res || jsonb_build_array(jsonb_build_object('id', v_id, 'qrId', q.qr_id, 'outcome', outcome, 'reason', reason));$q$, $q$    res := res || jsonb_build_array(jsonb_build_object('id', v_id, 'qrId', q.qr_id, 'outcome', outcome, 'reason', reason));
    IF _action IN ('pause','resume','recall','reinstate','revoke','archive','restore','delete','delete_qr') THEN
      SELECT status INTO v_new FROM public.bulk_qr_inventory WHERE id = v_id;
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', _action, 'qr', v_id::text, coalesce(q.qr_id, ''), q.batch_id, c.id, q.business_id, coalesce(q.status, ''), coalesce(v_new, ''),
        CASE WHEN reason <> '' THEN reason ELSE v_reason END, CASE outcome WHEN 'processed' THEN 'ok' ELSE outcome END);
    END IF;$q$);
  EXECUTE f;
  f := pg_get_functiondef('public.bulk_qr_group_action(uuid,text,uuid,text,jsonb)'::regprocedure);
  IF position($q$DECLARE n int; m int; v_name text; v_campaign uuid;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$DECLARE n int; m int; v_name text; v_campaign uuid;$q$, $q$DECLARE n int; m int; v_name text; v_campaign uuid; v_perm text; v_reason text := left(trim(coalesce(_payload->>'reason', '')), 300); ca public.bulk_qr_campaigns; ba public.bulk_qr_batches;$q$);
  IF position($q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;$q$, $q$  v_perm := CASE
    WHEN _action = 'revoke' THEN 'bulk.revoke' WHEN _action = 'restore_revoked' THEN 'revoked.restore'
    WHEN _target = 'campaign' AND _action = 'delete' THEN 'bulk.campaigns.delete' WHEN _target = 'campaign' THEN 'bulk.campaigns.manage'
    WHEN _target = 'batch' AND _action IN ('delete','delete_unclaimed') THEN 'bulk.batches.delete' WHEN _target = 'batch' THEN 'bulk.batches.manage' END;
  IF v_perm IS NULL THEN RAISE EXCEPTION 'Unknown target'; END IF;
  IF NOT public.has_platform_permission_for(_actor, v_perm) AND NOT (_target = 'campaign' AND _action IN ('pause','resume') AND public.has_platform_permission_for(_actor, 'bulk.pause')) THEN
    RAISE EXCEPTION 'You do not have permission for this action (%)', v_perm;
  END IF;
  IF _action = 'revoke' AND length(v_reason) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;$q$);
  IF position($q$    IF NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = _id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$    IF NOT EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = _id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Campaign not found'; END IF;$q$, $q$    SELECT * INTO ca FROM public.bulk_qr_campaigns WHERE id = _id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found'; END IF;
    IF ca.status = 'revoked' AND _action NOT IN ('restore_revoked','delete') THEN RAISE EXCEPTION 'This campaign is revoked. Restore it in Revoked & Recalled first.'; END IF;
    IF _action = 'revoke' THEN
      IF ca.status = 'revoked' THEN RAISE EXCEPTION 'Already revoked'; END IF;
      UPDATE public.bulk_qr_campaigns SET status = 'revoked', revoked_at = now(), revoked_by = _actor, revoke_reason = v_reason, updated_at = now() WHERE id = _id;
      WITH u AS (UPDATE public.bulk_qr_inventory i SET status = 'revoked', revoked_at = now(), revoked_by = _actor, revoke_reason = left('Campaign revoked: ' || v_reason, 300), status_before_revoke = i.status
        FROM public.bulk_qr_batches b WHERE b.id = i.batch_id AND b.campaign_id = _id AND i.business_id IS NULL AND i.deleted_at IS NULL AND i.status <> 'revoked' RETURNING i.id, i.qr_id, i.batch_id, i.status_before_revoke),
      e AS (INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) SELECT id, 'revoked', _actor, jsonb_build_object('reason', v_reason, 'campaign', _id) FROM u RETURNING 1),
      a AS (INSERT INTO public.admin_action_audit(actor_id, actor_role, permission, module, action, target_type, target_id, target_label, batch_id, campaign_id, prev_status, new_status, reason, result)
        SELECT _actor, public.platform_role_label(_actor), v_perm, 'bulk', 'revoke', 'qr', id::text, qr_id, batch_id, _id, coalesce(status_before_revoke, ''), 'revoked', v_reason, 'ok' FROM u RETURNING 1)
      SELECT count(*) INTO n FROM u;
      SELECT count(*) INTO m FROM public.bulk_qr_inventory i JOIN public.bulk_qr_batches b ON b.id = i.batch_id WHERE b.campaign_id = _id AND i.business_id IS NOT NULL;
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', 'revoke', 'campaign', _id::text, ca.name, NULL, _id, NULL, ca.status, 'revoked', v_reason, 'ok', jsonb_build_object('codesRevoked', n, 'activatedProtected', m));
      RETURN jsonb_build_object('ok', true, 'revoked', n, 'protected', m);
    ELSIF _action = 'restore_revoked' THEN
      IF ca.status <> 'revoked' THEN RAISE EXCEPTION 'This campaign is not revoked'; END IF;
      UPDATE public.bulk_qr_campaigns SET status = 'paused', revoked_at = NULL, revoked_by = NULL, revoke_reason = '', updated_at = now() WHERE id = _id;
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', 'restore', 'campaign', _id::text, ca.name, NULL, _id, NULL, 'revoked', 'paused', ca.revoke_reason, 'ok', '{}'::jsonb);
      RETURN jsonb_build_object('ok', true);
    END IF;$q$);
  IF position($q$      INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.campaign.delete', jsonb_build_object('campaign', _id, 'detachedRecords', m));$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$      INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.campaign.delete', jsonb_build_object('campaign', _id, 'detachedRecords', m));$q$, $q$      INSERT INTO public.audit_logs(actor_id, action, details) VALUES (_actor, 'bulk_qr.campaign.delete', jsonb_build_object('campaign', _id, 'detachedRecords', m));
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', 'delete', 'campaign', _id::text, ca.name, NULL, _id, NULL, ca.status, 'deleted', v_reason, 'ok', '{}'::jsonb);$q$);
  IF position($q$    SELECT campaign_id INTO v_campaign FROM public.bulk_qr_batches WHERE id = _id AND deleted_at IS NULL;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$    SELECT campaign_id INTO v_campaign FROM public.bulk_qr_batches WHERE id = _id AND deleted_at IS NULL;$q$, $q$    SELECT * INTO ba FROM public.bulk_qr_batches WHERE id = _id AND deleted_at IS NULL FOR UPDATE;$q$);
  IF position($q$    IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_group_action: expected text not found'; END IF;
  f := replace(f, $q$    IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;$q$, $q$    IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;
    v_campaign := ba.campaign_id;
    IF ba.revoked_at IS NOT NULL AND _action NOT IN ('restore_revoked','delete','delete_unclaimed') THEN RAISE EXCEPTION 'This batch is revoked. Restore it in Revoked & Recalled first.'; END IF;
    IF _action = 'revoke' THEN
      UPDATE public.bulk_qr_batches SET revoked_at = now(), revoked_by = _actor, revoke_reason = v_reason WHERE id = _id;
      WITH u AS (UPDATE public.bulk_qr_inventory i SET status = 'revoked', revoked_at = now(), revoked_by = _actor, revoke_reason = left('Batch revoked: ' || v_reason, 300), status_before_revoke = i.status
        WHERE i.batch_id = _id AND i.business_id IS NULL AND i.deleted_at IS NULL AND i.status <> 'revoked' RETURNING i.id, i.qr_id, i.status_before_revoke),
      e AS (INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) SELECT id, 'revoked', _actor, jsonb_build_object('reason', v_reason, 'batch', _id) FROM u RETURNING 1),
      a AS (INSERT INTO public.admin_action_audit(actor_id, actor_role, permission, module, action, target_type, target_id, target_label, batch_id, campaign_id, prev_status, new_status, reason, result)
        SELECT _actor, public.platform_role_label(_actor), v_perm, 'bulk', 'revoke', 'qr', id::text, qr_id, _id, v_campaign, coalesce(status_before_revoke, ''), 'revoked', v_reason, 'ok' FROM u RETURNING 1)
      SELECT count(*) INTO n FROM u;
      SELECT count(*) INTO m FROM public.bulk_qr_inventory WHERE batch_id = _id AND business_id IS NOT NULL;
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', 'revoke', 'batch', _id::text, ba.name, _id, v_campaign, NULL, 'active', 'revoked', v_reason, 'ok', jsonb_build_object('codesRevoked', n, 'activatedProtected', m));
      RETURN jsonb_build_object('ok', true, 'revoked', n, 'protected', m);
    ELSIF _action = 'restore_revoked' THEN
      IF ba.revoked_at IS NULL THEN RAISE EXCEPTION 'This batch is not revoked'; END IF;
      IF EXISTS (SELECT 1 FROM public.bulk_qr_campaigns WHERE id = v_campaign AND (status = 'revoked' OR deleted_at IS NOT NULL)) THEN RAISE EXCEPTION 'Its campaign is revoked or deleted — restore the campaign first'; END IF;
      UPDATE public.bulk_qr_batches SET revoked_at = NULL, revoked_by = NULL, revoke_reason = '' WHERE id = _id;
      PERFORM public.admin_audit(_actor, v_perm, 'bulk', 'restore', 'batch', _id::text, ba.name, _id, v_campaign, NULL, 'revoked', 'active', ba.revoke_reason, 'ok', '{}'::jsonb);
      RETURN jsonb_build_object('ok', true);
    END IF;$q$);
  EXECUTE f;
  f := pg_get_functiondef('public.bulk_qr_lead_update(uuid,uuid,jsonb,text,text)'::regprocedure);
  IF position($q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;$q$ IN f) = 0 THEN RAISE EXCEPTION 'bulk_qr_lead_update: expected text not found'; END IF;
  f := replace(f, $q$  IF NOT public.has_role(_actor, 'admin') THEN RAISE EXCEPTION 'Master Admin permission required'; END IF;$q$, $q$  IF NOT public.has_platform_permission_for(_actor, 'bulk.leads.manage') THEN RAISE EXCEPTION 'You do not have permission to manage leads'; END IF;$q$);
  EXECUTE f;
END $do$;

-- ===== 4. Restore an eligible revoked bulk QR with a brand-new invitation token (the old link stays dead) =====
CREATE OR REPLACE FUNCTION public.bulk_qr_restore_revoked(_actor uuid, _id uuid, _hash text, _cipher text, _iv text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.bulk_qr_inventory; b public.bulk_qr_batches; c public.bulk_qr_campaigns; r public.bulk_qr_recipients; has_r boolean; why text; v_new text;
BEGIN
  IF NOT public.has_platform_permission_for(_actor, 'revoked.restore') THEN RAISE EXCEPTION 'You do not have permission to restore revoked records'; END IF;
  IF _hash IS NULL OR _hash !~ '^[0-9a-f]{64}$' OR coalesce(_cipher, '') = '' OR coalesce(_iv, '') = '' THEN RAISE EXCEPTION 'A new secure token is required'; END IF;
  SELECT * INTO q FROM public.bulk_qr_inventory WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('id', _id, 'qrId', null, 'outcome', 'failed', 'reason', 'QR not found'); END IF;
  SELECT * INTO b FROM public.bulk_qr_batches WHERE id = q.batch_id;
  SELECT * INTO c FROM public.bulk_qr_campaigns WHERE id = b.campaign_id;
  SELECT * INTO r FROM public.bulk_qr_recipients WHERE qr_id = _id AND deleted_at IS NULL; has_r := FOUND;
  why := CASE
    WHEN q.status <> 'revoked' THEN 'Not revoked'
    WHEN q.business_id IS NOT NULL OR q.owner_id IS NOT NULL THEN 'Linked to a business — activated QR codes are never returned to unclaimed inventory'
    WHEN q.deleted_at IS NOT NULL THEN 'QR is deleted'
    WHEN b.deleted_at IS NOT NULL THEN 'Its batch is deleted'
    WHEN b.revoked_at IS NOT NULL THEN 'Its batch is revoked — restore the batch first'
    WHEN c.deleted_at IS NOT NULL THEN 'Its campaign is deleted'
    WHEN c.status = 'revoked' THEN 'Its campaign is revoked — restore the campaign first'
    WHEN _hash = q.token_hash THEN 'The old token cannot be reused'
    WHEN EXISTS (SELECT 1 FROM public.bulk_qr_inventory o WHERE o.qr_id = q.qr_id AND o.id <> q.id) THEN 'This QR ID is used by another record'
    ELSE NULL END;
  IF why IS NOT NULL THEN
    PERFORM public.admin_audit(_actor, 'revoked.restore', 'bulk', 'restore', 'qr', _id::text, q.qr_id, q.batch_id, c.id, q.business_id, q.status, q.status, why,
      CASE WHEN q.business_id IS NOT NULL THEN 'protected' ELSE 'skipped' END);
    RETURN jsonb_build_object('id', _id, 'qrId', q.qr_id, 'outcome', CASE WHEN q.business_id IS NOT NULL THEN 'protected' ELSE 'skipped' END, 'reason', why);
  END IF;
  v_new := CASE WHEN has_r AND r.send_count > 0 THEN 'shared' ELSE 'available' END;
  PERFORM set_config('app.bulk_token_reissue', 'on', true);
  UPDATE public.bulk_qr_inventory SET token_hash = _hash, token_ciphertext = _cipher, token_iv = _iv, token_reissued_at = now(), status = v_new,
    revoked_at = NULL, revoked_by = NULL, revoke_reason = '', status_before_revoke = NULL, draft = NULL, draft_owner = NULL, draft_until = NULL WHERE id = _id;
  PERFORM set_config('app.bulk_token_reissue', 'off', true);
  INSERT INTO public.bulk_qr_events(qr_id, event, actor_id, details) VALUES (_id, 'restored_from_revoked', _actor, jsonb_build_object('previousReason', q.revoke_reason, 'newToken', true));
  PERFORM public.admin_audit(_actor, 'revoked.restore', 'bulk', 'restore', 'qr', _id::text, q.qr_id, q.batch_id, c.id, NULL, 'revoked', v_new, q.revoke_reason, 'ok', jsonb_build_object('newToken', true));
  RETURN jsonb_build_object('id', _id, 'qrId', q.qr_id, 'outcome', 'processed', 'reason', '');
END $$;
REVOKE ALL ON FUNCTION public.bulk_qr_restore_revoked(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_qr_restore_revoked(uuid, uuid, text, text, text) TO service_role;

-- ===== 5. Smart Connect: granular permissions and a distinct "revoked" lifecycle =====
DO $do$
DECLARE f text; sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY['public.smart_codes_preview(uuid[])','public.smart_batch_stats()','public.smart_connect_overview(timestamptz)'] LOOP
    f := pg_get_functiondef(sig::regprocedure);
    f := replace(f, $q$public.has_platform_permission('smart_connect.manage')$q$, $q$public.smart_can('smart.view')$q$);
    EXECUTE f;
  END LOOP;
  f := pg_get_functiondef('public.generate_smart_batch(text,text,integer,text)'::regprocedure);
  f := replace(f, $q$public.has_platform_permission('smart_connect.manage')$q$, $q$public.smart_can('smart.qr.generate')$q$);
  EXECUTE f;
  f := pg_get_functiondef('public.smart_batch_edit(uuid,text,text)'::regprocedure);
  f := replace(f, $q$public.has_platform_permission('smart_connect.manage')$q$, $q$public.smart_can('smart.batch.manage')$q$);
  EXECUTE f;
  f := pg_get_functiondef('public.smart_batch_stats()'::regprocedure);
  f := replace(f, $q$FROM public.smart_batches b WHERE b.deleted_at IS NULL$q$, $q$FROM public.smart_batches b WHERE b.deleted_at IS NULL AND b.revoked_at IS NULL$q$);
  EXECUTE f;
  f := pg_get_functiondef('public.smart_connect_overview(timestamptz)'::regprocedure);
  f := replace(f, $q$'deleted',(SELECT count(*) FROM public.smart_codes WHERE deleted_at IS NOT NULL)$q$,
    $q$'revoked',(SELECT count(*) FROM public.smart_codes WHERE removed_mode='revoked' AND retired_at IS NULL AND deleted_at IS NULL),'deleted',(SELECT count(*) FROM public.smart_codes WHERE deleted_at IS NOT NULL)$q$);
  f := replace(f, $q$'archived',(SELECT count(*) FROM public.smart_codes WHERE removed_mode='archived' AND deleted_at IS NULL AND retired_at IS NULL)$q$,
    $q$'archived',(SELECT count(*) FROM public.smart_codes WHERE removed_mode='archived' AND deleted_at IS NULL AND retired_at IS NULL),'removedNotRevoked',(SELECT count(*) FROM public.smart_codes WHERE removed_at IS NOT NULL AND retired_at IS NULL AND removed_mode IS DISTINCT FROM 'revoked')$q$);
  EXECUTE f;
END $do$;

DROP POLICY "Admin manages smart codes" ON public.smart_codes;
CREATE POLICY "Smart Connect admins read codes" ON public.smart_codes FOR SELECT TO authenticated USING (public.smart_can('smart.view'));
CREATE POLICY "Smart Connect admins update codes" ON public.smart_codes FOR UPDATE TO authenticated
  USING (public.smart_can('smart.qr.edit') OR public.smart_can('smart.qr.status')) WITH CHECK (public.smart_can('smart.qr.edit') OR public.smart_can('smart.qr.status'));
CREATE POLICY "Smart Connect full admins insert codes" ON public.smart_codes FOR INSERT TO authenticated WITH CHECK (public.has_platform_permission('smart_connect.manage'));
DROP POLICY "Admin manages smart batches" ON public.smart_batches;
CREATE POLICY "Smart Connect admins read batches" ON public.smart_batches FOR SELECT TO authenticated USING (public.smart_can('smart.view'));
CREATE POLICY "Smart Connect admins update batches" ON public.smart_batches FOR UPDATE TO authenticated USING (public.smart_can('smart.batch.manage')) WITH CHECK (public.smart_can('smart.batch.manage'));
CREATE POLICY "Smart Connect full admins insert batches" ON public.smart_batches FOR INSERT TO authenticated WITH CHECK (public.has_platform_permission('smart_connect.manage'));
DROP POLICY "Admin reads code history" ON public.smart_code_history;
CREATE POLICY "Admin reads code history" ON public.smart_code_history FOR SELECT TO authenticated USING (public.smart_can('smart.view'));
DROP POLICY "Admin reads scan events" ON public.smart_scan_events;
CREATE POLICY "Admin reads scan events" ON public.smart_scan_events FOR SELECT TO authenticated USING (public.smart_can('smart.view'));
DROP POLICY "Admin reads retired codes" ON public.retired_smart_codes;
CREATE POLICY "Admin reads retired codes" ON public.retired_smart_codes FOR SELECT TO authenticated USING (public.smart_can('smart.view'));

-- Direct edits: status changes need "status", everything else needs "edit" (owners keep their own rules).
CREATE OR REPLACE FUNCTION public.smart_codes_perm_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(current_setting('app.smart_lifecycle', true), '') = 'on' OR auth.uid() IS NULL OR public.has_platform_permission('smart_connect.manage') THEN RETURN NEW; END IF;
  IF OLD.business_id IS NOT NULL AND public.can_manage_business(OLD.business_id) AND NOT public.smart_can('smart.view') THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT public.has_platform_permission('smart.qr.status') THEN RAISE EXCEPTION 'You do not have permission to switch QR codes on or off'; END IF;
  IF (NEW.business_id, NEW.branch_id, NEW.staff_id, NEW.destination_kind, NEW.landing_slug, NEW.custom_url, NEW.campaign, NEW.label, NEW.activate_at, NEW.expires_at, NEW.replaced_by)
     IS DISTINCT FROM (OLD.business_id, OLD.branch_id, OLD.staff_id, OLD.destination_kind, OLD.landing_slug, OLD.custom_url, OLD.campaign, OLD.label, OLD.activate_at, OLD.expires_at, OLD.replaced_by)
     AND NOT public.has_platform_permission('smart.qr.edit') THEN RAISE EXCEPTION 'You do not have permission to edit or assign QR codes'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER smart_codes_perm_guard BEFORE UPDATE ON public.smart_codes FOR EACH ROW EXECUTE FUNCTION public.smart_codes_perm_guard();

CREATE OR REPLACE FUNCTION public.smart_codes_bulk(_ids uuid[], _action text, _reason text DEFAULT ''::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.smart_codes; done int := 0; skipped jsonb := '[]'::jsonb; why text; visits int; rsn text; target_mode text; missing jsonb; v_perm text; v_new text;
BEGIN
  IF _action NOT IN ('mark_printed','archive','soft_delete','restore','retire','purge','revoke','restore_revoked') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  v_perm := CASE _action WHEN 'mark_printed' THEN 'smart.qr.edit' WHEN 'revoke' THEN 'smart.qr.revoke' WHEN 'restore_revoked' THEN 'revoked.restore' ELSE 'smart.qr.delete' END;
  IF NOT public.smart_can(v_perm) AND NOT (_action = 'soft_delete' AND public.has_platform_permission('revoked.delete')) THEN
    RAISE EXCEPTION 'You do not have permission for this action (%)', v_perm;
  END IF;
  IF coalesce(array_length(_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Select at least one code'; END IF;
  IF array_length(_ids, 1) > 1000 THEN RAISE EXCEPTION 'Up to 1000 codes per step'; END IF;
  rsn := left(trim(coalesce(_reason, '')), 300);
  IF _action = 'revoke' AND length(rsn) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;
  target_mode := CASE WHEN _action = 'archive' THEN 'archived' WHEN _action = 'revoke' THEN 'revoked' ELSE 'deleted' END;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'code', '-', 'reason', 'not found')), '[]'::jsonb) INTO missing
    FROM unnest(_ids) AS x(id) WHERE NOT EXISTS (SELECT 1 FROM public.smart_codes s WHERE s.id = x.id);
  PERFORM set_config('app.smart_lifecycle', 'on', true);
  FOR r IN SELECT * FROM public.smart_codes WHERE id = ANY(_ids) ORDER BY code FOR UPDATE LOOP
    why := null;
    IF _action = 'mark_printed' THEN
      IF r.retired_at IS NOT NULL THEN why := 'retired';
      ELSIF r.removed_mode = 'revoked' THEN why := 'revoked';
      ELSIF r.printed_at IS NOT NULL THEN why := 'already marked as printed';
      ELSE UPDATE public.smart_codes SET printed_at = now() WHERE id = r.id; END IF;
    ELSIF _action IN ('archive', 'soft_delete', 'revoke') THEN
      IF r.retired_at IS NOT NULL THEN why := 'retired';
      ELSIF r.removed_mode = target_mode THEN why := 'already there';
      ELSIF _action = 'archive' AND r.removed_mode = 'revoked' THEN why := 'revoked — manage it in Revoked & Retired Records';
      ELSIF _action = 'revoke' AND r.removed_mode = 'deleted' THEN why := 'deleted';
      ELSIF _action = 'soft_delete' AND r.removed_mode = 'revoked' AND NOT public.has_platform_permission('revoked.delete') THEN why := 'needs permission to delete revoked records';
      ELSE
        UPDATE public.smart_codes SET status_before_remove = coalesce(r.status_before_remove, r.status), status = 'disabled', removed_at = now(), removed_by = auth.uid(),
          remove_reason = CASE WHEN rsn = '' THEN r.remove_reason ELSE rsn END, removed_mode = target_mode WHERE id = r.id;
      END IF;
    ELSIF _action = 'restore' THEN
      IF r.retired_at IS NOT NULL THEN why := 'retired codes cannot be restored';
      ELSIF r.removed_at IS NULL THEN why := 'not archived or deleted';
      ELSIF r.removed_mode = 'revoked' THEN why := 'revoked — restore it from Revoked & Retired Records';
      ELSE UPDATE public.smart_codes SET status = coalesce(r.status_before_remove, 'inactive'), removed_at = null, removed_mode = null, removed_by = null, remove_reason = '', status_before_remove = null WHERE id = r.id;
      END IF;
    ELSIF _action = 'restore_revoked' THEN
      IF r.retired_at IS NOT NULL THEN why := 'retired codes cannot be restored';
      ELSIF r.removed_mode IS DISTINCT FROM 'revoked' THEN why := 'not revoked';
      ELSIF r.replaced_by IS NOT NULL THEN why := 'replaced by another code';
      ELSIF r.business_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = r.business_id AND b.deleted_at IS NULL) THEN why := 'its business no longer exists';
      ELSE
        -- Comes back switched off: it must be checked and activated again on purpose.
        UPDATE public.smart_codes SET status = 'inactive', removed_at = null, removed_mode = null, removed_by = null, remove_reason = '', status_before_remove = null WHERE id = r.id;
      END IF;
    ELSIF _action = 'retire' THEN
      IF r.retired_at IS NOT NULL THEN why := 'already retired';
      ELSE UPDATE public.smart_codes SET status = 'disabled', retired_at = now(), status_before_remove = coalesce(r.status_before_remove, r.status), remove_reason = CASE WHEN rsn = '' THEN r.remove_reason ELSE rsn END WHERE id = r.id;
      END IF;
    ELSE
      IF r.removed_mode IS DISTINCT FROM 'deleted' THEN why := 'move it to Deleted items first';
      ELSIF EXISTS (SELECT 1 FROM public.nfc_chips n WHERE n.smart_code_id = r.id) THEN why := 'linked to an NFC chip';
      ELSIF EXISTS (SELECT 1 FROM public.smart_codes o WHERE o.replaced_by = r.id) THEN why := 'another code points to it as its replacement';
      ELSE
        SELECT count(*) INTO visits FROM public.smart_scan_events e WHERE e.code_id = r.id AND e.resolved;
        INSERT INTO public.retired_smart_codes (code, kind, batch_id, visits, purged_by) VALUES (r.code, r.kind, r.batch_id, visits, auth.uid()) ON CONFLICT (code) DO NOTHING;
        DELETE FROM public.smart_codes WHERE id = r.id;
      END IF;
    END IF;
    IF why IS NULL THEN
      done := done + 1;
      IF _action <> 'purge' THEN
        INSERT INTO public.smart_code_history (code_id, action, details, actor_id) VALUES (r.id, 'lifecycle.' || _action, jsonb_build_object('reason', rsn), auth.uid());
      END IF;
    ELSE
      skipped := skipped || jsonb_build_array(jsonb_build_object('id', r.id, 'code', r.code, 'reason', why));
    END IF;
    IF _action <> 'mark_printed' THEN
      SELECT CASE WHEN s.retired_at IS NOT NULL THEN 'retired' WHEN s.removed_mode IS NOT NULL THEN s.removed_mode ELSE s.status::text END INTO v_new FROM public.smart_codes s WHERE s.id = r.id;
      PERFORM public.admin_audit(auth.uid(), v_perm, 'smart', _action, 'qr', r.id::text, r.code, r.batch_id, NULL, r.business_id,
        CASE WHEN r.retired_at IS NOT NULL THEN 'retired' WHEN r.removed_mode IS NOT NULL THEN r.removed_mode ELSE r.status::text END, coalesce(v_new, 'removed forever'),
        coalesce(why, CASE WHEN _action = 'restore_revoked' THEN r.remove_reason ELSE rsn END), CASE WHEN why IS NULL THEN 'ok' ELSE 'skipped' END);
    END IF;
  END LOOP;
  PERFORM set_config('app.smart_lifecycle', 'off', true);
  skipped := skipped || missing;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (auth.uid(), null, 'smart_codes.' || _action, jsonb_build_object('selected', array_length(_ids, 1), 'done', done, 'skipped', jsonb_array_length(skipped), 'reason', rsn));
  RETURN jsonb_build_object('done', done, 'skipped', skipped);
END $$;

-- Batch-level revoke / restore (revokes only unassigned, switched-off codes; assigned or live codes are protected).
CREATE OR REPLACE FUNCTION public.smart_batch_revoke(_batch uuid, _action text, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.smart_batches; ids uuid[]; n int := 0; prot int := 0; rsn text := left(trim(coalesce(_reason, '')), 300); res jsonb;
BEGIN
  IF _action NOT IN ('revoke','restore') THEN RAISE EXCEPTION 'Unknown batch action'; END IF;
  IF NOT public.smart_can(CASE WHEN _action = 'revoke' THEN 'smart.qr.revoke' ELSE 'revoked.restore' END) THEN RAISE EXCEPTION 'You do not have permission for this action'; END IF;
  SELECT * INTO b FROM public.smart_batches WHERE id = _batch FOR UPDATE;
  IF NOT FOUND OR b.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Batch not found'; END IF;
  IF _action = 'revoke' THEN
    IF length(rsn) < 3 THEN RAISE EXCEPTION 'Enter a reason for revoking (at least 3 characters)'; END IF;
    IF b.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'This batch is already revoked'; END IF;
    SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.smart_codes WHERE batch_id = _batch AND deleted_at IS NULL AND retired_at IS NULL AND (removed_mode IS NULL OR removed_mode = 'archived') AND business_id IS NULL AND status <> 'active';
    SELECT count(*) INTO prot FROM public.smart_codes WHERE batch_id = _batch AND deleted_at IS NULL AND retired_at IS NULL AND removed_at IS NULL AND (business_id IS NOT NULL OR status = 'active');
    IF array_length(ids, 1) > 0 THEN res := public.smart_codes_bulk(ids, 'revoke', left('Batch revoked: ' || rsn, 300)); n := coalesce((res->>'done')::int, 0); END IF;
    UPDATE public.smart_batches SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = rsn WHERE id = _batch;
    PERFORM public.admin_audit(auth.uid(), 'smart.qr.revoke', 'smart', 'revoke', 'batch', _batch::text, b.name, _batch, NULL, NULL, 'active', 'revoked', rsn, 'ok', jsonb_build_object('codesRevoked', n, 'protected', prot));
    RETURN jsonb_build_object('result', 'revoked', 'codesRevoked', n, 'protected', prot);
  END IF;
  IF b.revoked_at IS NULL THEN RAISE EXCEPTION 'This batch is not revoked'; END IF;
  UPDATE public.smart_batches SET revoked_at = NULL, revoked_by = NULL, revoke_reason = '' WHERE id = _batch;
  PERFORM public.admin_audit(auth.uid(), 'revoked.restore', 'smart', 'restore', 'batch', _batch::text, b.name, _batch, NULL, NULL, 'revoked', 'active', b.revoke_reason, 'ok', '{}'::jsonb);
  RETURN jsonb_build_object('result', 'restored');
END $$;
REVOKE ALL ON FUNCTION public.smart_batch_revoke(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.smart_batch_revoke(uuid, text, text) TO authenticated, service_role;

DO $do$
DECLARE f text;
BEGIN
  f := pg_get_functiondef('public.smart_batch_manage(uuid,text)'::regprocedure);
  IF position($q$public.has_platform_permission('smart_connect.manage')$q$ IN f) = 0 THEN RAISE EXCEPTION 'smart_batch_manage permission check not found'; END IF;
  f := replace(f, $q$public.has_platform_permission('smart_connect.manage')$q$,
    $q$public.smart_can(CASE WHEN _action IN ('pause','resume') THEN 'smart.batch.pause' WHEN _action IN ('archive','unarchive') THEN 'smart.batch.archive' ELSE 'smart.batch.delete' END)$q$);
  EXECUTE f;
END $do$;