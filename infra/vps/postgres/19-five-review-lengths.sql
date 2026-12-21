-- Expand review length options from 3 (short, medium, long) to 5
-- (very_short, short, medium, long, very_long). Idempotent and keeps all existing rows valid.

BEGIN;

ALTER TABLE public.review_drafts
  DROP CONSTRAINT IF EXISTS review_drafts_length_check;

ALTER TABLE public.review_drafts
  ADD CONSTRAINT review_drafts_length_check
  CHECK (length = ANY (ARRAY['very_short'::text, 'short'::text, 'medium'::text, 'long'::text, 'very_long'::text]));

ALTER TABLE public.business_review_settings
  DROP CONSTRAINT IF EXISTS business_review_settings_default_length_check;

ALTER TABLE public.business_review_settings
  ADD CONSTRAINT business_review_settings_default_length_check
  CHECK (default_length = ANY (ARRAY['very_short'::text, 'short'::text, 'medium'::text, 'long'::text, 'very_long'::text]));

COMMIT;

NOTIFY pgrst, 'reload schema';
