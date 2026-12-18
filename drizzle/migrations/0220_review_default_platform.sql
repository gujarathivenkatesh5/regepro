CREATE TABLE public.review_default_platform (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  display_name text NOT NULL DEFAULT 'Google' CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 40),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT, UPDATE ON public.review_default_platform TO authenticated;
GRANT ALL ON public.review_default_platform TO service_role;
ALTER TABLE public.review_default_platform ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Main admin reads default review platform" ON public.review_default_platform
  FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
CREATE POLICY "Main admin updates default review platform" ON public.review_default_platform
  FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
INSERT INTO public.review_default_platform (id) VALUES (true);

CREATE OR REPLACE FUNCTION public.review_default_platform_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  NEW.id := true;
  NEW.display_name := btrim(NEW.display_name);
  NEW.note := btrim(NEW.note);
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;
CREATE TRIGGER review_default_platform_touch BEFORE UPDATE ON public.review_default_platform
  FOR EACH ROW EXECUTE FUNCTION public.review_default_platform_touch();

CREATE OR REPLACE FUNCTION public.public_default_review_platform()
RETURNS TABLE(enabled boolean, display_name text, note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT d.enabled, d.display_name, d.note FROM public.review_default_platform d WHERE d.id;
$$;
REVOKE EXECUTE ON FUNCTION public.public_default_review_platform() FROM public;
GRANT EXECUTE ON FUNCTION public.public_default_review_platform() TO anon, authenticated, service_role;