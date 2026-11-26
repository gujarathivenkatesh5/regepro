ALTER TABLE public.ai_provider_keys ADD COLUMN branch_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.ai_feature_routes ADD COLUMN key_group text NOT NULL DEFAULT '' CHECK(char_length(key_group)<=80);
CREATE TABLE public.business_ai_branch_settings(business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,branch_id uuid PRIMARY KEY REFERENCES public.branches(id) ON DELETE CASCADE,key_strategy text CHECK(key_strategy IN('priority','round_robin','least_used','random','weighted')),routes jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(routes)='object'),updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.business_ai_branch_settings TO service_role;
ALTER TABLE public.business_ai_branch_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_branch_settings_server ON public.business_ai_branch_settings FOR ALL TO service_role USING(true) WITH CHECK(true);
CREATE OR REPLACE FUNCTION public.ai_branch_assignment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_TABLE_NAME='ai_provider_keys' THEN
  IF cardinality(NEW.branch_ids)>0 AND (NEW.scope<>'business' OR EXISTS(SELECT 1 FROM unnest(NEW.branch_ids) b WHERE NOT EXISTS(SELECT 1 FROM public.branches WHERE id=b AND business_id=NEW.business_id))) THEN RAISE EXCEPTION 'Key branches must belong to the same business'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.branches WHERE id=NEW.branch_id AND business_id=NEW.business_id) THEN RAISE EXCEPTION 'Branch does not belong to this business'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ai_key_branch_assignment BEFORE INSERT OR UPDATE ON public.ai_provider_keys FOR EACH ROW EXECUTE FUNCTION public.ai_branch_assignment_guard();
CREATE TRIGGER ai_branch_settings_assignment BEFORE INSERT OR UPDATE ON public.business_ai_branch_settings FOR EACH ROW EXECUTE FUNCTION public.ai_branch_assignment_guard();