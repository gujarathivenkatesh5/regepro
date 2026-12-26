-- ============================================================================
-- Patch 34: Complete NFC Control Actions (Erase, Soft Lock, Unlock, Clone)
-- Purely additive & idempotent. Preserves permanent hardware lock physics.
-- ============================================================================

-- 1. Expand nfc_encoding_logs.action check constraint to include erase, soft_lock, unlock, clone
ALTER TABLE public.nfc_encoding_logs DROP CONSTRAINT IF EXISTS nfc_encoding_logs_action_check;
ALTER TABLE public.nfc_encoding_logs
  ADD CONSTRAINT nfc_encoding_logs_action_check
  CHECK (action = ANY (ARRAY['write'::text, 'verify'::text, 'lock'::text, 'erase'::text, 'soft_lock'::text, 'unlock'::text, 'clone'::text]));

-- 2. Extend record_nfc_encoding() with Master Admin check + erase / soft_lock / unlock / clone
CREATE OR REPLACE FUNCTION public.record_nfc_encoding(
  _chip_id uuid,
  _action text,
  _method text,
  _url text,
  _chip_uid text,
  _success boolean,
  _detail text DEFAULT ''::text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  ch public.nfc_chips;
  ok boolean := coalesce(_success, false);
  note text := coalesce(_detail, '');
  uid text := nullif(trim(coalesce(_chip_uid, '')), '');
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_platform_permission('smart_connect.manage')) THEN
    RAISE EXCEPTION 'Only Smart Connect admins can encode chips';
  END IF;
  IF _action NOT IN ('write', 'verify', 'lock', 'erase', 'soft_lock', 'unlock', 'clone')
     OR _method NOT IN ('web_nfc', 'external_writer') THEN
    RAISE EXCEPTION 'Unknown encoding step';
  END IF;

  SELECT * INTO ch FROM public.nfc_chips WHERE id = _chip_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chip not found';
  END IF;

  -- Permanent hardware lock (`makeReadOnly` fuse) cannot be reversed by any reader or software.
  IF ch.status = 'locked' AND _action IN ('write', 'lock', 'erase', 'soft_lock', 'unlock', 'clone') THEN
    RAISE EXCEPTION 'This chip is permanently hardware-locked (OTP fuse burned) and cannot be unlocked, erased, or rewritten by any software or reader.';
  END IF;

  -- Soft lock blocks accidental overwrites/erases until unlocked.
  IF NOT ch.writable AND _action IN ('write', 'erase', 'clone') THEN
    RAISE EXCEPTION 'This chip is soft-locked. Click Unlock first to rewrite or erase it.';
  END IF;

  IF _action IN ('write', 'lock')
     AND ch.smart_code_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.smart_codes c
       WHERE c.id = ch.smart_code_id
         AND (c.retired_at IS NOT NULL OR c.removed_at IS NOT NULL)
     ) THEN
    RAISE EXCEPTION 'This chip''s smart link is archived, deleted or retired. Restore the code first or register a new chip.';
  END IF;

  IF uid IS NOT NULL AND ch.chip_uid IS NOT NULL AND uid <> ch.chip_uid THEN
    ok := false;
    note := trim(note || ' Different chip serial number than registered.');
  END IF;
  IF ok AND _action IN ('write', 'verify') AND coalesce(_url, '') <> ch.target_url THEN
    ok := false;
    note := trim(note || ' Link on the chip does not match the link it should hold.');
  END IF;
  IF ok AND _action = 'lock' AND ch.status <> 'verified' THEN
    RAISE EXCEPTION 'Verify the chip by reading it back before permanently locking it';
  END IF;

  INSERT INTO public.nfc_encoding_logs(chip_id, action, method, url, chip_uid, success, detail, actor_id)
  VALUES (_chip_id, _action, _method, coalesce(_url, ''), coalesce(uid, ''), ok, note, auth.uid());

  IF _action = 'write' THEN
    UPDATE public.nfc_chips
       SET status = CASE WHEN ok THEN 'encoded' ELSE 'failed' END,
           last_written_url = CASE WHEN ok THEN ch.target_url ELSE last_written_url END,
           written_at = CASE WHEN ok THEN now() ELSE written_at END,
           chip_uid = coalesce(chip_uid, CASE WHEN ok THEN uid END),
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'verify' THEN
    UPDATE public.nfc_chips
       SET status = CASE WHEN ch.status = 'locked' THEN 'locked' WHEN ok THEN 'verified' ELSE 'failed' END,
           verified_at = CASE WHEN ok THEN now() ELSE verified_at END,
           chip_uid = coalesce(chip_uid, CASE WHEN ok THEN uid END),
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'erase' AND ok THEN
    UPDATE public.nfc_chips
       SET status = 'pending',
           last_written_url = '',
           written_at = NULL,
           verified_at = NULL,
           writable = true,
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'soft_lock' AND ok THEN
    UPDATE public.nfc_chips
       SET writable = false,
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'unlock' AND ok THEN
    UPDATE public.nfc_chips
       SET writable = true,
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'lock' AND ok THEN
    UPDATE public.nfc_chips
       SET status = 'locked',
           writable = false,
           locked_at = now(),
           updated_at = now()
     WHERE id = _chip_id;
  ELSIF _action = 'clone' AND ok THEN
    UPDATE public.nfc_chips
       SET status = 'encoded',
           last_written_url = CASE WHEN coalesce(_url, '') <> '' THEN _url ELSE last_written_url END,
           written_at = now(),
           updated_at = now()
     WHERE id = _chip_id;
  END IF;

  INSERT INTO public.audit_logs(actor_id, business_id, action, details)
  VALUES (
    auth.uid(),
    ch.business_id,
    'nfc_chip.' || _action,
    jsonb_build_object('chip', _chip_id, 'method', _method, 'success', ok, 'uid', uid)
  );

  RETURN CASE WHEN ok THEN 'ok' ELSE note END;
END $function$;

GRANT ALL ON public.nfc_chips TO service_role;
GRANT ALL ON public.nfc_encoding_logs TO service_role;

NOTIFY pgrst, 'reload schema';
