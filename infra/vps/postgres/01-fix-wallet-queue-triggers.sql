-- =============================================================================
-- Additive VPS Trigger Patch: Reset retry/backoff state on fresh wallet updates
-- Prevents stamp cards, visit packs, and vouchers from staying stuck in
-- backoff/dead-letter state after a brand-new balance/stamp update.
-- Matches the fixed pattern already used by loyalty_account_wallet_queue (0208).
-- Idempotent and safe to re-run.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.wallet_card_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.wallet_passes
    SET updated_at = now()
    WHERE card_id = new.id;

  IF EXISTS (
    SELECT 1 FROM public.wallet_passes
    WHERE card_id = new.id AND platform = 'google'
  ) THEN
    INSERT INTO public.wallet_sync_queue (card_id, queued_at, attempts, last_error, next_attempt_at)
    VALUES (new.id, now(), 0, NULL, now())
    ON CONFLICT (card_id) DO UPDATE
      SET queued_at = now(),
          attempts = 0,
          last_error = NULL,
          next_attempt_at = now();
  END IF;

  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.visit_pack_wallet_enqueue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.visit_pack_wallet_passes
    WHERE pack_id = new.id AND platform = 'google'
  ) THEN
    INSERT INTO public.visit_pack_wallet_queue (pack_id, queued_at, attempts, last_error, next_attempt_at)
    VALUES (new.id, now(), 0, NULL, now())
    ON CONFLICT (pack_id) DO UPDATE
      SET queued_at = now(),
          attempts = 0,
          last_error = NULL,
          next_attempt_at = now();
  END IF;

  RETURN new;
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_voucher_wallet_enqueue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.customer_voucher_wallet_passes
    WHERE voucher_id = new.id AND platform = 'google'
  ) THEN
    INSERT INTO public.customer_voucher_wallet_queue (voucher_id, queued_at, attempts, last_error, next_attempt_at)
    VALUES (new.id, now(), 0, NULL, now())
    ON CONFLICT (voucher_id) DO UPDATE
      SET queued_at = now(),
          attempts = 0,
          last_error = NULL,
          next_attempt_at = now();
  END IF;

  RETURN new;
END;
$$;
