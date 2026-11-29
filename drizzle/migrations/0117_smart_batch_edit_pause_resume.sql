ALTER TABLE public.smart_batches
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_by uuid,
  ADD COLUMN IF NOT EXISTS paused_code_ids uuid[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.smart_batch_edit(_batch uuid, _name text, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.smart_batches; n text := btrim(coalesce(_name, '')); t text := btrim(coalesce(_notes, ''));
BEGIN
  IF NOT public.has_platform_permission('smart_connect.manage') THEN RAISE EXCEPTION 'Only Smart Connect admins can manage batches'; END IF;
  IF n = '' OR char_length(n) > 120 THEN RAISE EXCEPTION 'Batch name must be 1 to 120 characters.'; END IF;
  IF char_length(t) > 1000 THEN RAISE EXCEPTION 'Notes must be 1000 characters or fewer.'; END IF;
  SELECT * INTO b FROM public.smart_batches WHERE id = _batch FOR UPDATE;
  IF NOT FOUND OR b.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This batch has already been deleted.'; END IF;
  UPDATE public.smart_batches SET name = n, notes = t WHERE id = _batch;
  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (auth.uid(), NULL, 'smart_batch.edit', jsonb_build_object('batch', _batch, 'name', n, 'previousName', b.name, 'result', 'edited'));
  RETURN jsonb_build_object('result', 'edited');
END $$;
REVOKE ALL ON FUNCTION public.smart_batch_edit(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.smart_batch_edit(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.smart_batch_manage(_batch uuid, _action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.smart_batches; live int; protected int; total_refs int; ids uuid[]; res jsonb; removed int := 0; n int := 0;
BEGIN
  IF NOT public.has_platform_permission('smart_connect.manage') THEN RAISE EXCEPTION 'Only Smart Connect admins can manage batches'; END IF;
  IF _action NOT IN ('delete','delete_unclaimed','archive','unarchive','pause','resume') THEN RAISE EXCEPTION 'Unknown batch action'; END IF;
  SELECT * INTO b FROM public.smart_batches WHERE id = _batch FOR UPDATE;
  IF NOT FOUND OR b.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'This batch has already been deleted.'; END IF;
  SELECT count(*) FILTER (WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL),
         count(*) FILTER (WHERE deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL AND (business_id IS NOT NULL OR status = 'active')),
         count(*)
    INTO live, protected, total_refs FROM public.smart_codes WHERE batch_id = _batch;
  IF _action = 'pause' THEN
    IF b.paused_at IS NOT NULL THEN RAISE EXCEPTION 'This batch is already paused.'; END IF;
    SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.smart_codes
      WHERE batch_id = _batch AND status = 'active' AND deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL;
    UPDATE public.smart_codes SET status = 'disabled' WHERE id = ANY(ids);
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO public.smart_code_history (code_id, action, details, actor_id)
      SELECT x, 'batch.pause', jsonb_build_object('batch', _batch), auth.uid() FROM unnest(ids) x;
    UPDATE public.smart_batches SET paused_at = now(), paused_by = auth.uid(), paused_code_ids = ids WHERE id = _batch;
    res := jsonb_build_object('result','paused','codesChanged',n,'codesKept',live);
  ELSIF _action = 'resume' THEN
    IF b.paused_at IS NULL THEN RAISE EXCEPTION 'This batch is not paused.'; END IF;
    SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.smart_codes
      WHERE id = ANY(b.paused_code_ids) AND batch_id = _batch AND status = 'disabled' AND deleted_at IS NULL AND removed_at IS NULL AND retired_at IS NULL;
    UPDATE public.smart_codes SET status = 'active' WHERE id = ANY(ids);
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO public.smart_code_history (code_id, action, details, actor_id)
      SELECT x, 'batch.resume', jsonb_build_object('batch', _batch), auth.uid() FROM unnest(ids) x;
    UPDATE public.smart_batches SET paused_at = NULL, paused_by = NULL, paused_code_ids = '{}' WHERE id = _batch;
    res := jsonb_build_object('result','resumed','codesChanged',n,'codesKept',live);
  ELSIF _action = 'archive' THEN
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