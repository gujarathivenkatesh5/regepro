ALTER TABLE public.ai_platform_settings DROP CONSTRAINT ai_platform_settings_strategy_check;
ALTER TABLE public.ai_platform_settings ADD CONSTRAINT ai_platform_settings_strategy_check CHECK (strategy IN ('priority','round_robin','least_used','random','weighted'));
ALTER TABLE public.business_ai_access ADD COLUMN key_strategy text NOT NULL DEFAULT 'priority' CHECK (key_strategy IN ('priority','round_robin','least_used','random','weighted'));
ALTER TABLE public.ai_provider_keys ADD COLUMN weight integer NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 1000);
ALTER TABLE public.ai_provider_keys ADD COLUMN key_group text NOT NULL DEFAULT '' CHECK (char_length(key_group) <= 80);
ALTER TABLE public.ai_provider_keys ADD COLUMN cooldown_until timestamptz;
CREATE UNIQUE INDEX ai_provider_keys_platform_fingerprint_unique ON public.ai_provider_keys(provider_id,fingerprint) WHERE scope='platform' AND fingerprint IS NOT NULL;