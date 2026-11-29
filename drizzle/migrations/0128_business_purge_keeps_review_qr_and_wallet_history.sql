SET LOCAL lock_timeout = '20s';

CREATE OR REPLACE FUNCTION public.business_history_ref_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.business_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.business_id IS DISTINCT FROM OLD.business_id)
     AND NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = NEW.business_id) THEN
    RAISE EXCEPTION 'Business % does not exist', NEW.business_id USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE public.review_qr_codes DROP CONSTRAINT IF EXISTS review_qr_codes_business_id_fkey;
ALTER TABLE public.promo_wallet_ledger DROP CONSTRAINT IF EXISTS promo_wallet_ledger_business_id_fkey;
COMMENT ON COLUMN public.review_qr_codes.business_id IS 'Owning business. Kept as history after permanent deletion (codes reserved in retired_review_qr_sources); new rows checked by business_history_ref_guard.';
COMMENT ON COLUMN public.promo_wallet_ledger.business_id IS 'Wallet owner. Kept as permanent money history after permanent deletion; new rows checked by business_history_ref_guard.';

DROP TRIGGER IF EXISTS business_history_ref_guard ON public.review_qr_codes;
CREATE TRIGGER business_history_ref_guard BEFORE INSERT ON public.review_qr_codes FOR EACH ROW EXECUTE FUNCTION public.business_history_ref_guard();
DROP TRIGGER IF EXISTS business_history_ref_guard ON public.promo_wallet_ledger;
CREATE TRIGGER business_history_ref_guard BEFORE INSERT ON public.promo_wallet_ledger FOR EACH ROW EXECUTE FUNCTION public.business_history_ref_guard();

-- Purge mode (transaction-local flag set only by the purge helper): QR rows may be switched off and unlinked.
CREATE OR REPLACE FUNCTION public.review_qr_lifecycle_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
 IF TG_OP='UPDATE' AND coalesce(current_setting('app.business_purge', true), '') = 'on' THEN
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  IF OLD.deleted_at IS NULL THEN NEW.active_before_delete := OLD.active; END IF;
  NEW.active := false;
  RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
  IF EXISTS(SELECT 1 FROM public.retired_review_qr_sources WHERE business_id=NEW.business_id AND code=NEW.code) THEN RAISE EXCEPTION 'This QR identifier is permanently reserved'; END IF;
  IF NEW.deleted_at IS NOT NULL OR NEW.archived_at IS NOT NULL THEN RAISE EXCEPTION 'New QR codes cannot be deleted or archived'; END IF;
 ELSE
  IF (NEW.code,NEW.business_id) IS DISTINCT FROM (OLD.code,OLD.business_id) THEN RAISE EXCEPTION 'Printed QR identifiers cannot be changed'; END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
   NEW.active_before_delete:=OLD.active; NEW.active:=false; NEW.deleted_at:=now(); NEW.deleted_by:=auth.uid();
  ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
   IF NOT public.can_manage_business(OLD.business_id) THEN RAISE EXCEPTION 'QR restoration permission required'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=OLD.business_id AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.account_status='active') THEN RAISE EXCEPTION 'Restore the business first'; END IF;
   NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; NEW.deleted_by:=NULL;
  ELSIF OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Restore this QR before editing it';
  END IF;
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN NEW.active_before_delete:=OLD.active; NEW.active:=false; END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL AND OLD.deleted_at IS NULL THEN NEW.active:=coalesce(OLD.active_before_delete,false); NEW.active_before_delete:=NULL; END IF;
 END IF;
 RETURN NEW; END $$;

CREATE OR REPLACE FUNCTION public.review_qr_autolink_team()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_id uuid;
BEGIN
  IF coalesce(current_setting('app.business_purge', true), '') = 'on' THEN RETURN NEW; END IF;
  IF NEW.kind = 'staff' AND NEW.team_member_id IS NULL THEN
    SELECT (array_agg(bt.id))[1] INTO v_id FROM public.business_team bt
     WHERE bt.business_id = NEW.business_id AND lower(trim(bt.name)) = lower(trim(NEW.label))
    HAVING count(*) = 1;
    NEW.team_member_id := v_id;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.review_qr_retire_for_business(_business_id text, _reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int := 0;
BEGIN
  PERFORM set_config('app.business_purge', 'on', true);
  UPDATE public.review_qr_codes
     SET destination_id = NULL, team_member_id = NULL, staff_member_id = NULL,
         deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, auth.uid()),
         deletion_reason = coalesce(nullif(deletion_reason, ''), _reason), recovery_until = NULL
   WHERE business_id = _business_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.retired_review_qr_sources (business_id, code)
  SELECT business_id, code FROM public.review_qr_codes WHERE business_id = _business_id
  ON CONFLICT DO NOTHING;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.review_qr_retire_for_business(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.purge_business(_business_id text, _typed_id text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare b public.businesses; codes int; chips int; bulk_n int := 0; review_n int := 0;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'Move the business to Deleted items first'; end if;
  if b.deleted_at > now() - interval '30 days' then raise exception 'Permanent removal is possible 30 days after deletion'; end if;
  if public.has_legal_hold('business', b.id) then raise exception 'This business is on a legal hold. Release the hold before deleting.'; end if;
  if trim(coalesce(_typed_id, '')) <> b.id then raise exception 'Type the business ID exactly to confirm'; end if;
  perform set_config('app.smart_lifecycle', 'on', true);
  update public.smart_codes set status = 'disabled', retired_at = coalesce(retired_at, now()),
      status_before_remove = coalesce(status_before_remove, status),
      remove_reason = case when remove_reason = '' then 'Business ' || b.id || ' removed' else remove_reason end
    where business_id = _business_id and retired_at is null;
  get diagnostics codes = row_count;
  perform set_config('app.smart_lifecycle', 'off', true);
  select count(*) into chips from public.nfc_chips where business_id = _business_id;
  bulk_n := public.bulk_qr_retire_for_business(b.id, 'Business ' || b.id || ' permanently removed');
  review_n := public.review_qr_retire_for_business(b.id, 'Business ' || b.id || ' permanently removed');
  insert into public.retired_business_ids (id) values (b.id) on conflict do nothing;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), b.id, 'business.purged', jsonb_build_object('name', b.name, 'bid', b.bid, 'deleted_at', b.deleted_at, 'qr_codes_retired', codes, 'bulk_qr_retired', bulk_n, 'review_qr_retired', review_n, 'nfc_chips_detached', chips));
  delete from public.businesses where id = b.id;
  perform set_config('app.business_purge', 'off', true);
end $function$;

CREATE OR REPLACE FUNCTION public.force_purge_business(_business_id text, _typed_id text, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare b public.businesses; codes int := 0; chips int := 0; bulk_n int := 0; review_n int := 0; ai_ids bigint[]; ai_n int := 0; keys_n int := 0; creds_n int := 0; ref text; was_scheduled boolean;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can force delete'; end if;
  if char_length(trim(coalesce(_reason, ''))) < 3 then raise exception 'Give a reason for the permanent deletion.'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if trim(coalesce(_typed_id, '')) <> b.id then raise exception 'Type the business ID exactly to confirm'; end if;
  if public.has_legal_hold('business', b.id) then raise exception 'This business is on a legal hold. Release the hold before deleting.'; end if;
  was_scheduled := b.deleted_at is not null;

  perform set_config('app.smart_lifecycle', 'on', true);
  update public.smart_codes set status = 'disabled', retired_at = coalesce(retired_at, now()),
      status_before_remove = coalesce(status_before_remove, status),
      remove_reason = case when remove_reason = '' then 'Business ' || b.id || ' removed' else remove_reason end
    where business_id = _business_id and retired_at is null;
  get diagnostics codes = row_count;
  perform set_config('app.smart_lifecycle', 'off', true);
  select count(*) into chips from public.nfc_chips where business_id = _business_id;
  bulk_n := public.bulk_qr_retire_for_business(b.id, trim(_reason));
  review_n := public.review_qr_retire_for_business(b.id, trim(_reason));

  select count(*) into keys_n from public.ai_provider_keys where business_id = _business_id;
  select count(*) into creds_n from public.integration_credentials where business_id = _business_id;
  delete from public.ai_key_import_jobs where business_id = _business_id;
  delete from public.ai_idempotency where business_id = _business_id;
  delete from public.studio_ai_requests where business_id = _business_id;
  select array_agg(id) into ai_ids from public.ai_call_logs where business_id = _business_id;
  ai_n := public.ai_logs_rollup_and_delete(coalesce(ai_ids, '{}'));

  insert into public.retired_business_ids (id) values (b.id) on conflict do nothing;
  insert into public.deletion_audit_logs (entity_type, entity_id, entity_public_id, entity_name, action, reason, previous_status, actor_id, impact_summary)
  values ('business', b.id, b.bid, b.name, 'force_delete', trim(_reason), case when was_scheduled then 'scheduled' else 'active' end, auth.uid(),
          jsonb_build_object('qr_codes_retired', codes, 'bulk_qr_retired', bulk_n, 'review_qr_retired', review_n, 'nfc_chips_detached', chips, 'ai_logs_cleared', ai_n, 'ai_keys_revoked', keys_n, 'integration_credentials_revoked', creds_n,
                             'bypassed_recovery_window', was_scheduled and b.deleted_at > now() - interval '30 days', 'kept', jsonb_build_array('plan payments','finance ledger','refunds','audit logs','AI usage totals','QR history','promotion wallet history')))
  returning reference_id into ref;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), b.id, 'business.force_purged', jsonb_build_object('name', b.name, 'bid', b.bid, 'reference', ref, 'deleted_at', b.deleted_at, 'qr_codes_retired', codes, 'bulk_qr_retired', bulk_n, 'review_qr_retired', review_n, 'nfc_chips_detached', chips, 'ai_logs_cleared', ai_n));
  delete from public.businesses where id = b.id;
  perform set_config('app.business_purge', 'off', true);
  if exists (select 1 from public.businesses where id = _business_id) then raise exception 'Deletion could not be verified'; end if;
  return jsonb_build_object('reference', ref, 'qr_retired', codes, 'bulk_qr_retired', bulk_n, 'review_qr_retired', review_n, 'chips_detached', chips, 'ai_logs_cleared', ai_n, 'ai_keys_revoked', keys_n, 'credentials_revoked', creds_n, 'bypassed_window', was_scheduled and b.deleted_at > now() - interval '30 days');
end $function$;

CREATE OR REPLACE FUNCTION public.business_dependency_report(_business_id text)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  return jsonb_build_object(
    'owners', (select count(*) from public.business_members where business_id = _business_id and role = 'owner'),
    'branches', (select count(*) from public.branches where business_id = _business_id),
    'staff', (select count(*) from public.staff_members where business_id = _business_id),
    'customers', (select count(*) from public.customers where business_id = _business_id),
    'leads', (select count(*) from public.leads where business_id = _business_id),
    'quotations', (select count(*) from public.quotations where business_id = _business_id),
    'invoices', (select count(*) from public.invoices where business_id = _business_id),
    'appointments', (select count(*) from public.appointments where business_id = _business_id),
    'feedback', (select count(*) from public.feedback where business_id = _business_id),
    'review_drafts', (select count(*) from public.review_drafts where business_id = _business_id),
    'landing_pages', (select count(*) from public.landing_pages where business_id = _business_id),
    'hr_files', (select count(*) from public.staff_documents where business_id = _business_id),
    'payroll_runs', (select count(*) from public.payroll_runs where business_id = _business_id),
    'qr_codes', (select count(*) from public.smart_codes where business_id = _business_id and retired_at is null)
              + (select count(*) from public.bulk_qr_inventory where business_id = _business_id and deleted_at is null)
              + (select count(*) from public.review_qr_codes where business_id = _business_id and deleted_at is null),
    'nfc_chips', (select count(*) from public.nfc_chips where business_id = _business_id));
end $function$;