ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS suggest_edit_enabled boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.businesses.suggest_edit_enabled IS 'Shows "Suggest an edit on Google Maps" on the public review page (uses maps_direction_link or google_place_id).';
GRANT SELECT (suggest_edit_enabled) ON TABLE public.businesses TO anon;
GRANT SELECT (suggest_edit_enabled), UPDATE (suggest_edit_enabled) ON TABLE public.businesses TO authenticated;