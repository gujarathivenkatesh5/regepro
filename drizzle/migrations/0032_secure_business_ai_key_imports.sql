ALTER TABLE public.ai_provider_keys ADD COLUMN fingerprint text;
CREATE UNIQUE INDEX ai_provider_keys_business_fingerprint_unique ON public.ai_provider_keys (business_id, provider_id, fingerprint) WHERE business_id IS NOT NULL AND scope = 'business' AND fingerprint IS NOT NULL;
CREATE TABLE public.ai_key_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL,
  created_by uuid NOT NULL,
  provider_id uuid NOT NULL REFERENCES public.ai_providers(id),
  source_file_name text,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'partial', 'failed')),
  expected_count integer NOT NULL CHECK (expected_count > 0),
  next_offset integer NOT NULL DEFAULT 0 CHECK (next_offset >= 0),
  imported_count integer NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
  duplicate_count integer NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT ALL ON public.ai_key_import_jobs TO service_role;
ALTER TABLE public.ai_key_import_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_key_import_jobs_service_role_all ON public.ai_key_import_jobs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX ai_key_import_jobs_business_created_idx ON public.ai_key_import_jobs (business_id, created_at DESC);