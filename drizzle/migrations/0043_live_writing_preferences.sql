ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS live_writing jsonb;
ALTER TABLE public.ai_platform_settings ADD COLUMN IF NOT EXISTS live_writing_default jsonb;
COMMENT ON COLUMN public.user_preferences.live_writing IS 'Live AI writing animation preferences (own row only, via existing RLS).';
COMMENT ON COLUMN public.ai_platform_settings.live_writing_default IS 'Platform default live AI writing preset set by AI admins; read through authenticated server functions.';