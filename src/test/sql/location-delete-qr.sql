-- Run through Lovable Cloud's privileged SQL tool. Every fixture rolls back; nothing is kept.
-- Rule: deleting a location or service area removes only the QR codes tied to it, keeps history,
-- and restoring the location brings the same QR codes back.
DO $$
DECLARE
  actor uuid; a uuid; b uuid; other uuid; qa public.review_qr_codes; qb public.review_qr_codes; qca public.review_qr_codes;
  qfree public.review_qr_codes; qother public.review_qr_codes; n int; st text;
BEGIN
  SELECT user_id INTO actor FROM public.user_roles WHERE role = 'admin' LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'Needs an existing administrator'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  INSERT INTO public.businesses(id, name, setup_completed, demo_end_date) VALUES ('LDQ18TEST1', 'Disposable location delete', true, now() + interval '1 day'), ('LDQ18TEST2', 'Disposable neighbour', true, now() + interval '1 day');
  INSERT INTO public.branches(business_id, name) VALUES ('LDQ18TEST1', 'Alpha') RETURNING id INTO a;
  INSERT INTO public.branches(business_id, name, location_type) VALUES ('LDQ18TEST1', 'Beta area', 'service_area') RETURNING id INTO b;
  INSERT INTO public.branches(business_id, name) VALUES ('LDQ18TEST2', 'Neighbour') RETURNING id INTO other;
  PERFORM public.ensure_review_qr_codes_internal('LDQ18TEST1'); PERFORM public.ensure_review_qr_codes_internal('LDQ18TEST2');
  SELECT * INTO qa FROM public.review_qr_codes WHERE location_id = a AND auto;
  SELECT * INTO qb FROM public.review_qr_codes WHERE location_id = b AND auto;
  SELECT * INTO qother FROM public.review_qr_codes WHERE location_id = other AND auto;
  IF qa.id IS NULL OR qb.id IS NULL OR qother.id IS NULL THEN RAISE EXCEPTION 'Fixture: automatic location QR codes missing'; END IF;
  INSERT INTO public.review_qr_codes(business_id, kind, label, code, location_id) VALUES ('LDQ18TEST1', 'custom', 'Counter at Alpha', 'ldq-alpha', a) RETURNING * INTO qca;
  INSERT INTO public.review_qr_codes(business_id, kind, label, code) VALUES ('LDQ18TEST1', 'custom', 'Business wide', 'ldq-free') RETURNING * INTO qfree;
  INSERT INTO public.growth_events(business_id, event, source, qr_id) VALUES ('LDQ18TEST1', 'qr_requested', qa.code, qa.id);

  -- Delete location Alpha the way every screen does.
  UPDATE public.branches SET is_active = false, deleted_at = now(), deletion_reason = 'test' WHERE id = a;
  SELECT count(*) INTO n FROM public.review_qr_codes WHERE id IN (qa.id, qca.id) AND deleted_at IS NOT NULL AND NOT active AND removed_with_location AND recovery_until > now();
  IF n <> 2 THEN RAISE EXCEPTION 'Alpha QR codes were not removed with the location (%)', n; END IF;
  SELECT count(*) INTO n FROM public.review_qr_codes WHERE (business_id = 'LDQ18TEST1' AND (kind = 'main' OR id IN (qb.id, qfree.id)) OR id = qother.id) AND deleted_at IS NULL AND active;
  IF n <> 4 THEN RAISE EXCEPTION 'Main, other-location, business-wide or neighbour QR was touched (%)', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.growth_events WHERE qr_id = qa.id AND event = 'qr_requested') THEN RAISE EXCEPTION 'History was lost'; END IF;
  st := public.resolve_review_qr(qa.public_id)->>'state';
  IF st <> 'removed' THEN RAISE EXCEPTION 'Old QR link answered % instead of removed', st; END IF;
  IF public.public_review_qr_available('LDQ18TEST1', qca.code) THEN RAISE EXCEPTION 'Old direct link still usable'; END IF;
  IF public.review_qr_context('LDQ18TEST1', qa.code) IS NOT NULL THEN RAISE EXCEPTION 'Removed QR still gives a review context'; END IF;
  BEGIN
    INSERT INTO public.review_qr_codes(business_id, kind, label, code, location_id) VALUES ('LDQ18TEST1', 'custom', 'Late', 'ldq-late', a);
    RAISE EXCEPTION 'A QR was created for a deleted location';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'That location does not belong%' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.review_qr_codes SET deleted_at = NULL WHERE id = qa.id;
    RAISE EXCEPTION 'A QR was restored while its location is deleted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'This QR belongs to a deleted location%' THEN RAISE; END IF; END;
  PERFORM public.ensure_review_qr_codes_internal('LDQ18TEST1');
  IF EXISTS (SELECT 1 FROM public.review_qr_codes WHERE location_id = a AND deleted_at IS NULL) THEN RAISE EXCEPTION 'A deleted location got a QR again'; END IF;

  -- Restore the location: the same printed codes work again, no second automatic QR.
  UPDATE public.branches SET is_active = true, deleted_at = NULL, deletion_reason = NULL WHERE id = a;
  SELECT count(*) INTO n FROM public.review_qr_codes WHERE location_id = a AND deleted_at IS NULL AND active AND NOT removed_with_location;
  IF n <> 2 OR NOT EXISTS (SELECT 1 FROM public.review_qr_codes WHERE id = qa.id AND public_id = qa.public_id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Restore did not bring back exactly the same QR codes (%)', n; END IF;

  -- A QR the owner deleted by hand stays deleted when its location is deleted and restored.
  UPDATE public.review_qr_codes SET deleted_at = now(), deletion_reason = 'by hand' WHERE id = qca.id;
  UPDATE public.branches SET deleted_at = now() WHERE id = a;
  UPDATE public.branches SET deleted_at = NULL WHERE id = a;
  IF EXISTS (SELECT 1 FROM public.review_qr_codes WHERE id = qca.id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'A hand-deleted QR came back with its location'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.review_qr_codes WHERE id = qa.id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Location QR did not survive the second cycle'; END IF;

  -- A client cannot fake the marker.
  UPDATE public.review_qr_codes SET removed_with_location = true WHERE id = qfree.id;
  IF (SELECT removed_with_location FROM public.review_qr_codes WHERE id = qfree.id) THEN RAISE EXCEPTION 'Marker was set outside a location deletion'; END IF;

  -- Permanent deletion of a service area: its QR is removed, the parent business and other codes stay.
  DELETE FROM public.branches WHERE id = b;
  IF NOT EXISTS (SELECT 1 FROM public.review_qr_codes WHERE id = qb.id AND deleted_at IS NOT NULL AND removed_with_location) THEN RAISE EXCEPTION 'Service area QR survived permanent deletion'; END IF;
  SELECT count(*) INTO n FROM public.review_qr_codes WHERE (business_id = 'LDQ18TEST1' AND (kind = 'main' OR id IN (qa.id, qfree.id)) OR id = qother.id) AND deleted_at IS NULL;
  IF n <> 4 THEN RAISE EXCEPTION 'Unrelated QR codes changed after permanent deletion (%)', n; END IF;

  RAISE EXCEPTION 'LOCATION_DELETE_QR_OK'; -- reaching this line means every check passed; the error undoes the fixtures
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'LOCATION_DELETE_QR_OK' THEN RAISE; END IF;
  RAISE NOTICE 'location delete QR regression passed; fixtures rolled back';
END $$;
SELECT (SELECT count(*) FROM public.businesses WHERE id LIKE 'LDQ18TEST%') AS leftover_businesses,
       (SELECT count(*) FROM public.review_qr_codes q JOIN public.branches b ON b.id = q.location_id WHERE q.deleted_at IS NULL AND q.replaced_at IS NULL AND (b.deleted_at IS NOT NULL OR b.archived_at IS NOT NULL)) AS qr_on_deleted_locations;
