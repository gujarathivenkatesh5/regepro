CREATE TABLE public.print_card_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'card' CHECK (kind IN ('card','template')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  source jsonb,
  qr_url text CHECK (qr_url IS NULL OR char_length(qr_url) <= 2000),
  nfc_mode text NOT NULL DEFAULT 'same' CHECK (nfc_mode IN ('same','custom','none')),
  nfc_url text CHECK (nfc_url IS NULL OR (char_length(nfc_url) <= 2000 AND nfc_url ~ '^https://')),
  size_preset text NOT NULL DEFAULT 'cr80',
  width_mm numeric(6,2) NOT NULL CHECK (width_mm BETWEEN 20 AND 300),
  height_mm numeric(6,2) NOT NULL CHECK (height_mm BETWEEN 20 AND 300),
  orientation text NOT NULL DEFAULT 'landscape' CHECK (orientation IN ('landscape','portrait')),
  double_sided boolean NOT NULL DEFAULT true,
  template_key text,
  design jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(design::text) < 1500000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX print_card_designs_business_idx ON public.print_card_designs (business_id, kind, updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.print_card_designs TO authenticated;
GRANT ALL ON public.print_card_designs TO service_role;
ALTER TABLE public.print_card_designs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Managers read card designs" ON public.print_card_designs FOR SELECT TO authenticated USING (public.can_manage_business(business_id));
CREATE POLICY "Managers add card designs" ON public.print_card_designs FOR INSERT TO authenticated WITH CHECK (public.can_manage_business(business_id));
CREATE POLICY "Managers edit card designs" ON public.print_card_designs FOR UPDATE TO authenticated USING (public.can_manage_business(business_id)) WITH CHECK (public.can_manage_business(business_id));
CREATE POLICY "Managers delete card designs" ON public.print_card_designs FOR DELETE TO authenticated USING (public.can_manage_business(business_id));

CREATE TRIGGER print_card_designs_touch BEFORE UPDATE ON public.print_card_designs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();