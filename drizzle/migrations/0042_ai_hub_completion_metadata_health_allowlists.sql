ALTER TABLE public.ai_providers
  ADD COLUMN IF NOT EXISTS org_id text,
  ADD COLUMN IF NOT EXISTS project_id text,
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS api_version text,
  ADD COLUMN IF NOT EXISTS chat_path text,
  ADD COLUMN IF NOT EXISTS models_path text,
  ADD COLUMN IF NOT EXISTS discovery_status text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS circuit_open_until timestamptz,
  ADD COLUMN IF NOT EXISTS consecutive_failures integer NOT NULL DEFAULT 0;

ALTER TABLE public.ai_models
  ADD COLUMN IF NOT EXISTS alias text;

ALTER TABLE public.business_ai_access
  ADD COLUMN IF NOT EXISTS allowed_provider_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS allowed_model_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS allowed_capabilities text[] NOT NULL DEFAULT '{}';