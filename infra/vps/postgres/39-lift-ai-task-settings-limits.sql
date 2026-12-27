-- Lift the legacy 2000-char / 1200-char CHECK constraints on
-- public.business_ai_task_settings (instructions & business_context) so
-- Shared CRM AI prompts, extra context, and merged call script questions save
-- without artificial length errors. Idempotent and leaves all other CHECK
-- constraints (feature, temperature, max_tokens) untouched.

BEGIN;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.business_ai_task_settings'::regclass
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ~* 'char_length\s*\(\s*instructions\s*\)'
        OR pg_get_constraintdef(c.oid) ~* 'char_length\s*\(\s*business_context\s*\)'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.business_ai_task_settings DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
