CREATE TABLE public.icon_assignments (
  entity_key text PRIMARY KEY CHECK (char_length(entity_key) BETWEEN 4 AND 200 AND entity_key ~ '^(dir|name):'),
  icon_key text NOT NULL CHECK (char_length(icon_key) BETWEEN 1 AND 120),
  label text CHECK (label IS NULL OR char_length(label) <= 200),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.icon_assignments TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.icon_assignments TO authenticated;
GRANT ALL ON public.icon_assignments TO service_role;

ALTER TABLE public.icon_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone reads icon assignments" ON public.icon_assignments
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Master Admin manages icon assignments" ON public.icon_assignments
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE INDEX icon_assignments_icon_key_idx ON public.icon_assignments (icon_key);

GRANT SELECT ON public.svg_icon_assets TO anon, authenticated;