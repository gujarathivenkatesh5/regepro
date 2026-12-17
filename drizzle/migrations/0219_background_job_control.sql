CREATE TABLE public.background_job_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job text NOT NULL CHECK (job ~ '^[a-z0-9-]{3,60}$'),
  trigger text NOT NULL CHECK (trigger IN ('schedule','manual')),
  started_by uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok boolean,
  summary text CHECK (summary IS NULL OR char_length(summary) <= 500)
);
CREATE UNIQUE INDEX background_job_runs_one_running ON public.background_job_runs (job) WHERE finished_at IS NULL;
CREATE INDEX background_job_runs_job_started_idx ON public.background_job_runs (job, started_at DESC);
GRANT SELECT ON public.background_job_runs TO authenticated;
GRANT ALL ON public.background_job_runs TO service_role;
ALTER TABLE public.background_job_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Security admins read job runs" ON public.background_job_runs FOR SELECT TO authenticated
  USING (public.has_platform_permission('security.manage'));

CREATE TABLE public.background_job_settings (
  job text PRIMARY KEY CHECK (job IN ('wallet-sync','google-review-sync','ai-model-sync','automations')),
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.background_job_settings TO authenticated;
GRANT ALL ON public.background_job_settings TO service_role;
ALTER TABLE public.background_job_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Security admins read job switches" ON public.background_job_settings FOR SELECT TO authenticated
  USING (public.has_platform_permission('security.manage'));
INSERT INTO public.background_job_settings (job) VALUES ('wallet-sync'),('google-review-sync'),('ai-model-sync'),('automations');

CREATE OR REPLACE FUNCTION public.admin_set_background_job(_job text, _enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE was boolean;
BEGIN
  IF NOT public.has_platform_permission('security.manage') THEN
    RAISE EXCEPTION 'Missing permission: Security & jobs' USING ERRCODE = '42501';
  END IF;
  IF _enabled IS NULL THEN RAISE EXCEPTION 'job_state_required'; END IF;
  SELECT s.enabled INTO was FROM public.background_job_settings s WHERE s.job = _job FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'job_not_found'; END IF;
  IF was IS DISTINCT FROM _enabled THEN
    UPDATE public.background_job_settings SET enabled = _enabled, updated_by = auth.uid(), updated_at = now() WHERE job = _job;
    INSERT INTO public.audit_logs (actor_id, business_id, action, details)
    VALUES (auth.uid(), NULL, CASE WHEN _enabled THEN 'job.resumed' ELSE 'job.paused' END, jsonb_build_object('job', _job));
  END IF;
  RETURN jsonb_build_object('job', _job, 'enabled', _enabled);
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_set_background_job(text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_background_job(text, boolean) TO authenticated;