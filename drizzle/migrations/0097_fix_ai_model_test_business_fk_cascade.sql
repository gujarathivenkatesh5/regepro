ALTER TABLE public.ai_model_test_runs
  DROP CONSTRAINT IF EXISTS ai_model_test_runs_business_id_fkey,
  ADD CONSTRAINT ai_model_test_runs_business_id_fkey
    FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;

ALTER TABLE public.ai_model_key_tests
  DROP CONSTRAINT IF EXISTS ai_model_key_tests_business_id_fkey,
  ADD CONSTRAINT ai_model_key_tests_business_id_fkey
    FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;