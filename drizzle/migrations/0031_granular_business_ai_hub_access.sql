ALTER TABLE public.business_ai_access
  ADD COLUMN hub_permissions text[] NOT NULL DEFAULT ARRAY[
    'view', 'providers', 'keys', 'models', 'routes', 'limits', 'tasks', 'usage', 'logs', 'bulk_import'
  ]::text[];

ALTER TABLE public.business_ai_access
  ADD CONSTRAINT business_ai_access_hub_permissions_valid
  CHECK (hub_permissions <@ ARRAY[
    'view', 'providers', 'keys', 'models', 'routes', 'limits', 'tasks', 'usage', 'logs', 'bulk_import'
  ]::text[]);

CREATE OR REPLACE FUNCTION public.business_ai_hub_allowed(_business_id text, _permission text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_manage_business(_business_id)
     AND COALESCE(
       (SELECT a.hub_permissions FROM public.business_ai_access a WHERE a.business_id = _business_id),
       ARRAY['view', 'providers', 'keys', 'models', 'routes', 'limits', 'tasks', 'usage', 'logs', 'bulk_import']::text[]
     ) @> ARRAY[_permission]::text[]
$$;

REVOKE ALL ON FUNCTION public.business_ai_hub_allowed(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_ai_hub_allowed(text, text) TO authenticated, service_role;

DROP POLICY IF EXISTS "Managers manage AI task settings" ON public.business_ai_task_settings;
CREATE POLICY "Authorized managers manage AI task settings"
  ON public.business_ai_task_settings
  FOR ALL
  TO authenticated
  USING (public.business_ai_hub_allowed(business_id, 'tasks'))
  WITH CHECK (public.business_ai_hub_allowed(business_id, 'tasks'));