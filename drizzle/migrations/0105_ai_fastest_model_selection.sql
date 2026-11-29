ALTER TABLE public.ai_model_key_tests
  ADD COLUMN IF NOT EXISTS avg_latency_ms integer CHECK (avg_latency_ms IS NULL OR avg_latency_ms >= 0),
  ADD COLUMN IF NOT EXISTS last_latency_ms integer CHECK (last_latency_ms IS NULL OR last_latency_ms >= 0),
  ADD COLUMN IF NOT EXISTS speed_checked_at timestamptz;
ALTER TABLE public.ai_platform_settings
  ADD COLUMN IF NOT EXISTS model_selection text NOT NULL DEFAULT 'manual' CHECK (model_selection IN ('manual','fastest')),
  ADD COLUMN IF NOT EXISTS speed_check_hours integer NOT NULL DEFAULT 1 CHECK (speed_check_hours IN (1,3,6,12,24)),
  ADD COLUMN IF NOT EXISTS last_speed_check_at timestamptz;