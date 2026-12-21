-- =============================================================================
-- 21-url-redirect-manager.sql
-- Additive, idempotent schema for ReviewGeniePro Universal URL Redirect Manager.
-- Zero destructive changes (no DROP/TRUNCATE of existing tables or data).
-- Reuses existing auth, is_admin(), has_platform_permission(), can_manage_business(),
-- has_business_permission(), and audit_logs infrastructure.
-- =============================================================================

-- 1. Authorized domains & path namespaces
CREATE TABLE IF NOT EXISTS public.redirect_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain text NOT NULL,
  scope text NOT NULL DEFAULT 'business' CHECK (scope IN ('platform', 'business')),
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  path_prefix text NOT NULL DEFAULT '/',
  allow_external_destinations boolean NOT NULL DEFAULT false,
  verified boolean NOT NULL DEFAULT false,
  verification_token text NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),
  max_redirects integer NOT NULL DEFAULT 500 CHECK (max_redirects BETWEEN 1 AND 50000),
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT redirect_domains_scope_business_chk CHECK (
    (scope = 'platform' AND business_id IS NULL) OR
    (scope = 'business' AND business_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS redirect_domains_domain_prefix_uidx
  ON public.redirect_domains (lower(domain), lower(path_prefix));
CREATE INDEX IF NOT EXISTS redirect_domains_business_idx
  ON public.redirect_domains (business_id) WHERE business_id IS NOT NULL;

-- 2. Platform-wide redirect settings (single row id = 1)
CREATE TABLE IF NOT EXISTS public.url_redirect_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  global_max_redirects integer NOT NULL DEFAULT 10000 CHECK (global_max_redirects BETWEEN 10 AND 500000),
  default_business_max_redirects integer NOT NULL DEFAULT 100 CHECK (default_business_max_redirects BETWEEN 1 AND 10000),
  max_chain_hops integer NOT NULL DEFAULT 5 CHECK (max_chain_hops BETWEEN 1 AND 10),
  allow_business_external_redirects boolean NOT NULL DEFAULT false,
  cache_ttl_seconds integer NOT NULL DEFAULT 60 CHECK (cache_ttl_seconds BETWEEN 5 AND 3600),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.url_redirect_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. Cache version row bumped on every rule/domain/settings change
CREATE TABLE IF NOT EXISTS public.redirect_cache_version (
  id integer PRIMARY KEY CHECK (id = 1),
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.redirect_cache_version (id, version)
VALUES (1, 1)
ON CONFLICT (id) DO NOTHING;

-- Seed default verified platform domains so same-domain redirects work immediately on any deployment.
-- Additional deploy-time hosts from APP_ORIGIN / PUBLIC_ORIGIN / SITE_URL are auto-registered by migrate-db.sh.
INSERT INTO public.redirect_domains (domain, scope, business_id, path_prefix, allow_external_destinations, verified, max_redirects, notes)
VALUES
  ('reviewgeniepro.in', 'platform', NULL, '/', true, true, 50000, 'Domain 1 — Main Website'),
  ('www.reviewgeniepro.in', 'platform', NULL, '/', true, true, 50000, 'Domain 1 — Main Website (www)'),
  ('reviewgeniepro.app', 'platform', NULL, '/', true, true, 50000, 'Domain 2 — App Domain'),
  ('www.reviewgeniepro.app', 'platform', NULL, '/', true, true, 50000, 'Domain 2 — App Domain (www)'),
  ('localhost', 'platform', NULL, '/', true, true, 50000, 'Local development host'),
  ('127.0.0.1', 'platform', NULL, '/', true, true, 50000, 'Local loopback host')
ON CONFLICT ((lower(domain)), (lower(path_prefix))) DO UPDATE
SET notes = EXCLUDED.notes, verified = true, scope = 'platform';

-- 4. Redirect rules
CREATE TABLE IF NOT EXISTS public.url_redirects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  domain_id uuid REFERENCES public.redirect_domains(id) ON DELETE SET NULL,
  source_domain text,
  source_path text NOT NULL,
  destination_url text NOT NULL,
  status_code integer NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302, 307, 308)),
  match_type text NOT NULL DEFAULT 'exact' CHECK (match_type IN ('exact', 'prefix', 'wildcard')),
  preserve_query boolean NOT NULL DEFAULT true,
  normalize_trailing_slash boolean NOT NULL DEFAULT true,
  case_sensitive boolean NOT NULL DEFAULT false,
  allow_external boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 100 CHECK (priority BETWEEN 0 AND 10000),
  visits_count bigint NOT NULL DEFAULT 0,
  error_count bigint NOT NULL DEFAULT 0,
  last_hit_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT url_redirects_source_path_chk CHECK (left(source_path, 1) = '/'),
  CONSTRAINT url_redirects_dest_nonempty_chk CHECK (length(trim(destination_url)) > 0)
);

-- Lookup index used by server-side redirect resolver
CREATE INDEX IF NOT EXISTS url_redirects_resolve_idx
  ON public.url_redirects (enabled, lower(coalesce(source_domain, '')), match_type, priority);
CREATE INDEX IF NOT EXISTS url_redirects_business_created_idx
  ON public.url_redirects (business_id, created_at DESC);
-- Prevent duplicate rules for the same normalized host + source_path + match_type
CREATE UNIQUE INDEX IF NOT EXISTS url_redirects_source_uidx
  ON public.url_redirects (
    (lower(coalesce(source_domain, '*'))),
    (CASE WHEN case_sensitive THEN source_path ELSE lower(source_path) END),
    match_type
  );

-- 5. Privacy-safe aggregated daily hit analytics (no raw IP, no full UA, no personal data)
CREATE TABLE IF NOT EXISTS public.url_redirect_hits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  redirect_id uuid NOT NULL REFERENCES public.url_redirects(id) ON DELETE CASCADE,
  business_id text REFERENCES public.businesses(id) ON DELETE CASCADE,
  day date NOT NULL DEFAULT current_date,
  status_code integer NOT NULL,
  device_category text NOT NULL DEFAULT 'other' CHECK (device_category IN ('desktop', 'mobile', 'tablet', 'bot', 'other')),
  referrer_host text NOT NULL DEFAULT '',
  source_path text NOT NULL,
  destination_url text NOT NULL,
  hit_count bigint NOT NULL DEFAULT 1,
  is_error boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS url_redirect_hits_bucket_uidx
  ON public.url_redirect_hits (redirect_id, day, status_code, device_category, referrer_host);
CREATE INDEX IF NOT EXISTS url_redirect_hits_business_day_idx
  ON public.url_redirect_hits (business_id, day DESC);
CREATE INDEX IF NOT EXISTS url_redirect_hits_day_idx
  ON public.url_redirect_hits (day DESC);

-- 6. Cache invalidation & updated_at trigger functions
CREATE OR REPLACE FUNCTION public.bump_redirect_cache_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.redirect_cache_version
  SET version = version + 1, updated_at = now()
  WHERE id = 1;
  IF NOT FOUND THEN
    INSERT INTO public.redirect_cache_version (id, version, updated_at)
    VALUES (1, 2, now())
    ON CONFLICT (id) DO UPDATE SET version = public.redirect_cache_version.version + 1, updated_at = now();
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_redirect_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS redirect_domains_touch_trg ON public.redirect_domains;
CREATE TRIGGER redirect_domains_touch_trg
  BEFORE UPDATE ON public.redirect_domains
  FOR EACH ROW EXECUTE FUNCTION public.touch_redirect_updated_at();

DROP TRIGGER IF EXISTS url_redirects_touch_trg ON public.url_redirects;
CREATE TRIGGER url_redirects_touch_trg
  BEFORE UPDATE ON public.url_redirects
  FOR EACH ROW EXECUTE FUNCTION public.touch_redirect_updated_at();

DROP TRIGGER IF EXISTS url_redirect_settings_touch_trg ON public.url_redirect_settings;
CREATE TRIGGER url_redirect_settings_touch_trg
  BEFORE UPDATE ON public.url_redirect_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_redirect_updated_at();

DROP TRIGGER IF EXISTS redirect_domains_cache_trg ON public.redirect_domains;
CREATE TRIGGER redirect_domains_cache_trg
  AFTER INSERT OR UPDATE OR DELETE ON public.redirect_domains
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_redirect_cache_version();

DROP TRIGGER IF EXISTS url_redirect_settings_cache_trg ON public.url_redirect_settings;
CREATE TRIGGER url_redirect_settings_cache_trg
  AFTER INSERT OR UPDATE ON public.url_redirect_settings
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_redirect_cache_version();

DROP TRIGGER IF EXISTS url_redirects_cache_trg ON public.url_redirects;
DROP TRIGGER IF EXISTS url_redirects_cache_ins_del_trg ON public.url_redirects;
CREATE TRIGGER url_redirects_cache_ins_del_trg
  AFTER INSERT OR DELETE ON public.url_redirects
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_redirect_cache_version();

DROP TRIGGER IF EXISTS url_redirects_cache_upd_trg ON public.url_redirects;
CREATE TRIGGER url_redirects_cache_upd_trg
  AFTER UPDATE OF business_id, domain_id, source_domain, source_path, destination_url,
                  status_code, match_type, preserve_query, normalize_trailing_slash,
                  case_sensitive, allow_external, enabled, priority
  ON public.url_redirects
  FOR EACH ROW EXECUTE FUNCTION public.bump_redirect_cache_version();

-- 7. Audit logging into existing public.audit_logs (safe when audit_logs exists)
CREATE OR REPLACE FUNCTION public.audit_url_redirect_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
  v_business_id text;
  v_entity_id text;
  v_details jsonb;
BEGIN
  IF to_regclass('public.audit_logs') IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := TG_TABLE_NAME || '.created';
    v_entity_id := NEW.id::text;
    v_business_id := CASE WHEN TG_TABLE_NAME = 'url_redirect_settings' THEN NULL ELSE NEW.business_id END;
    v_details := to_jsonb(NEW);
  ELSIF TG_OP = 'UPDATE' THEN
    -- Skip noisy hit counter updates
    IF TG_TABLE_NAME = 'url_redirects'
       AND NEW.source_path = OLD.source_path
       AND NEW.destination_url = OLD.destination_url
       AND NEW.status_code = OLD.status_code
       AND NEW.match_type = OLD.match_type
       AND NEW.enabled = OLD.enabled
       AND NEW.source_domain IS NOT DISTINCT FROM OLD.source_domain
       AND NEW.preserve_query = OLD.preserve_query
       AND NEW.normalize_trailing_slash = OLD.normalize_trailing_slash
       AND NEW.case_sensitive = OLD.case_sensitive
       AND NEW.allow_external = OLD.allow_external
       AND NEW.priority = OLD.priority THEN
      RETURN NEW;
    END IF;
    v_action := TG_TABLE_NAME || '.updated';
    v_entity_id := NEW.id::text;
    v_business_id := CASE WHEN TG_TABLE_NAME = 'url_redirect_settings' THEN NULL ELSE NEW.business_id END;
    v_details := jsonb_build_object('before', to_jsonb(OLD), 'after', to_jsonb(NEW));
  ELSE
    v_action := TG_TABLE_NAME || '.deleted';
    v_entity_id := OLD.id::text;
    v_business_id := CASE WHEN TG_TABLE_NAME = 'url_redirect_settings' THEN NULL ELSE OLD.business_id END;
    v_details := to_jsonb(OLD);
  END IF;

  INSERT INTO public.audit_logs (actor_id, business_id, action, details)
  VALUES (
    auth.uid(),
    v_business_id,
    left(v_action, 80),
    jsonb_build_object('table', TG_TABLE_NAME, 'entity_id', coalesce(v_entity_id, 'global'), 'payload', v_details)
  );
  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN undefined_column THEN
  -- Compatible fallback if audit_logs uses slightly different column names
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS url_redirects_audit_trg ON public.url_redirects;
CREATE TRIGGER url_redirects_audit_trg
  AFTER INSERT OR UPDATE OR DELETE ON public.url_redirects
  FOR EACH ROW EXECUTE FUNCTION public.audit_url_redirect_change();

DROP TRIGGER IF EXISTS redirect_domains_audit_trg ON public.redirect_domains;
CREATE TRIGGER redirect_domains_audit_trg
  AFTER INSERT OR UPDATE OR DELETE ON public.redirect_domains
  FOR EACH ROW EXECUTE FUNCTION public.audit_url_redirect_change();

DROP TRIGGER IF EXISTS url_redirect_settings_audit_trg ON public.url_redirect_settings;
CREATE TRIGGER url_redirect_settings_audit_trg
  AFTER UPDATE ON public.url_redirect_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_url_redirect_change();

-- 8. Atomic hit recording RPC (service_role only)
CREATE OR REPLACE FUNCTION public.record_redirect_hit(
  _redirect_id uuid,
  _status_code integer,
  _device_category text,
  _referrer_host text,
  _source_path text,
  _destination_url text,
  _is_error boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_id text;
  v_device text;
  v_ref text;
BEGIN
  SELECT business_id INTO v_business_id FROM public.url_redirects WHERE id = _redirect_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_device := CASE WHEN _device_category IN ('desktop', 'mobile', 'tablet', 'bot', 'other') THEN _device_category ELSE 'other' END;
  v_ref := left(lower(coalesce(_referrer_host, '')), 120);

  UPDATE public.url_redirects
  SET visits_count = visits_count + 1,
      error_count = error_count + CASE WHEN _is_error THEN 1 ELSE 0 END,
      last_hit_at = now()
  WHERE id = _redirect_id;

  INSERT INTO public.url_redirect_hits (
    redirect_id, business_id, day, status_code, device_category,
    referrer_host, source_path, destination_url, hit_count, is_error
  )
  VALUES (
    _redirect_id, v_business_id, current_date, _status_code, v_device,
    v_ref, left(coalesce(_source_path, '/'), 500), left(coalesce(_destination_url, '/'), 1000), 1, _is_error
  )
  ON CONFLICT (redirect_id, day, status_code, device_category, referrer_host)
  DO UPDATE SET
    hit_count = public.url_redirect_hits.hit_count + 1,
    destination_url = EXCLUDED.destination_url;
END;
$$;

REVOKE ALL ON FUNCTION public.record_redirect_hit(uuid, integer, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_redirect_hit(uuid, integer, text, text, text, text, boolean) TO service_role;

-- 9. Strict Row-Level Security (tenant-isolated)
ALTER TABLE public.redirect_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.url_redirects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.url_redirect_hits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.url_redirect_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.redirect_cache_version ENABLE ROW LEVEL SECURITY;

-- redirect_domains policies
DROP POLICY IF EXISTS redirect_domains_select_admin ON public.redirect_domains;
CREATE POLICY redirect_domains_select_admin ON public.redirect_domains
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.view')
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.view', NULL::uuid)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

DROP POLICY IF EXISTS redirect_domains_write_admin ON public.redirect_domains;
CREATE POLICY redirect_domains_write_admin ON public.redirect_domains
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('redirects.manage'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('redirects.manage'));

-- url_redirects policies
DROP POLICY IF EXISTS url_redirects_select ON public.url_redirects;
CREATE POLICY url_redirects_select ON public.url_redirects
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.view')
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.view', NULL::uuid)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

DROP POLICY IF EXISTS url_redirects_insert ON public.url_redirects;
CREATE POLICY url_redirects_insert ON public.url_redirects
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

DROP POLICY IF EXISTS url_redirects_update ON public.url_redirects;
CREATE POLICY url_redirects_update ON public.url_redirects
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

DROP POLICY IF EXISTS url_redirects_delete ON public.url_redirects;
CREATE POLICY url_redirects_delete ON public.url_redirects
  FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

-- url_redirect_hits policies (read-only for authorized viewers; writes only via service_role RPC)
DROP POLICY IF EXISTS url_redirect_hits_select ON public.url_redirect_hits;
CREATE POLICY url_redirect_hits_select ON public.url_redirect_hits
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_platform_permission('redirects.view')
    OR public.has_platform_permission('redirects.manage')
    OR (business_id IS NOT NULL AND (
      public.can_manage_business(business_id)
      OR public.has_business_permission(business_id, 'redirects.view', NULL::uuid)
      OR public.has_business_permission(business_id, 'redirects.manage', NULL::uuid)
    ))
  );

-- url_redirect_settings policies
DROP POLICY IF EXISTS url_redirect_settings_select ON public.url_redirect_settings;
CREATE POLICY url_redirect_settings_select ON public.url_redirect_settings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS url_redirect_settings_write ON public.url_redirect_settings;
CREATE POLICY url_redirect_settings_write ON public.url_redirect_settings
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('redirects.manage'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_platform_permission('redirects.manage'));

-- redirect_cache_version readable by service_role only
REVOKE ALL ON public.redirect_cache_version FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, INSERT ON public.redirect_cache_version TO service_role;

-- Explicit grants for PostgREST roles
GRANT SELECT, INSERT, UPDATE, DELETE ON public.redirect_domains TO service_role;
GRANT SELECT ON public.redirect_domains TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.url_redirects TO service_role, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.url_redirect_hits TO service_role;
GRANT SELECT ON public.url_redirect_hits TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.url_redirect_settings TO service_role;
GRANT SELECT ON public.url_redirect_settings TO authenticated;

-- Register redirects.view & redirects.manage permissions in permission_catalog if present
DO $$
BEGIN
  IF to_regclass('public.permission_catalog') IS NOT NULL THEN
    INSERT INTO public.permission_catalog (key, module, label)
    VALUES
      ('redirects.view', 'Growth & SEO', 'See URL redirects and redirect analytics'),
      ('redirects.manage', 'Growth & SEO', 'Create, edit, test, import, export and delete URL redirects')
    ON CONFLICT (key) DO NOTHING;
  END IF;
EXCEPTION WHEN undefined_column THEN
  NULL;
END $$;

-- Attach View-As read-only guardrails idempotently when helper exists
DO $$
BEGIN
  IF to_regprocedure('public.apply_view_as_policies(text,boolean)') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'url_redirects' AND policyname = 'View-as read') THEN
      PERFORM public.apply_view_as_policies('url_redirects', true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'redirect_domains' AND policyname = 'View-as read') THEN
      PERFORM public.apply_view_as_policies('redirect_domains', true);
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
