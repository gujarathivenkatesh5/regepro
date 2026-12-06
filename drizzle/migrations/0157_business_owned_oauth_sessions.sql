ALTER TABLE public.integration_credentials ADD COLUMN oauth_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.integration_credentials ADD COLUMN oauth_refresh_lease_until timestamptz;
CREATE UNIQUE INDEX integration_oauth_app_active ON public.integration_credentials(provider) WHERE provider LIKE 'oauth_app_%' AND scope='platform' AND revoked_at IS NULL;
CREATE UNIQUE INDEX integration_owner_oauth_active ON public.integration_credentials(business_id,provider) WHERE provider LIKE 'owner_oauth_%' AND scope='business' AND revoked_at IS NULL;
CREATE POLICY "OAuth vault records are server only" ON public.integration_credentials AS RESTRICTIVE FOR ALL TO authenticated USING (provider NOT LIKE 'owner_oauth_%' AND provider NOT LIKE 'oauth_app_%') WITH CHECK (provider NOT LIKE 'owner_oauth_%' AND provider NOT LIKE 'oauth_app_%');
CREATE TABLE public.business_oauth_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 user_id uuid NOT NULL,
 provider text NOT NULL,
 state_hash text NOT NULL UNIQUE,
 verifier_ciphertext text NOT NULL,
 verifier_iv text NOT NULL,
 app_id uuid NOT NULL REFERENCES public.integration_credentials(id) ON DELETE CASCADE,
 app_updated_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.business_oauth_sessions TO service_role;
ALTER TABLE public.business_oauth_sessions ENABLE ROW LEVEL SECURITY;
CREATE INDEX business_oauth_session_owner ON public.business_oauth_sessions(user_id,business_id,expires_at);
COMMENT ON COLUMN public.integration_credentials.oauth_config IS 'OAuth application approval/enabled settings or business connection metadata; secrets remain encrypted in the existing vault.';
COMMENT ON TABLE public.business_oauth_sessions IS 'Server-only single-use OAuth state and encrypted PKCE verifier, bound to an authenticated business account administrator.';