-- ============================================================================
-- Patch 35: Full StampPass 1.4.2 Parity (Design, Palette, Cover, Terms, Join Page & Extra Questions)
-- Purely additive & idempotent. Excludes payment gateways / licensing / installer.
-- ============================================================================

ALTER TABLE public.loyalty_card_enhancements
  ADD COLUMN IF NOT EXISTS icon text NOT NULL DEFAULT 'coffee',
  ADD COLUMN IF NOT EXISTS shape text NOT NULL DEFAULT 'circle',
  ADD COLUMN IF NOT EXISTS watermark boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS palette_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS cover_image_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terms_text text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS join_headline text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS join_welcome text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS welcome_bonus integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS phone_mode text NOT NULL DEFAULT 'required',
  ADD COLUMN IF NOT EXISTS phone_label text NOT NULL DEFAULT 'phone',
  ADD COLUMN IF NOT EXISTS email_mode text NOT NULL DEFAULT 'optional',
  ADD COLUMN IF NOT EXISTS birthday_mode text NOT NULL DEFAULT 'optional',
  ADD COLUMN IF NOT EXISTS extra_questions_json jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_shape_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_shape_check CHECK (shape IN ('circle', 'square', 'none'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_phone_mode_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_phone_mode_check CHECK (phone_mode IN ('required', 'optional', 'hidden'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_phone_label_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_phone_label_check CHECK (phone_label IN ('phone', 'whatsapp'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_email_mode_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_email_mode_check CHECK (email_mode IN ('required', 'optional', 'hidden'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_birthday_mode_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_birthday_mode_check CHECK (birthday_mode IN ('optional', 'hidden'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_card_enh_welcome_bonus_check') THEN
    ALTER TABLE public.loyalty_card_enhancements
      ADD CONSTRAINT loyalty_card_enh_welcome_bonus_check CHECK (welcome_bonus BETWEEN 0 AND 100);
  END IF;
END $$;

-- Optional answers collected from StampPass custom join page fields (extra questions, email, birthday)
CREATE TABLE IF NOT EXISTS public.loyalty_card_join_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  program_id uuid NOT NULL,
  card_code text NOT NULL,
  email text NOT NULL DEFAULT '',
  birthday text NOT NULL DEFAULT '',
  answers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, card_code)
);
CREATE INDEX IF NOT EXISTS idx_loyalty_join_answers_biz ON public.loyalty_card_join_answers (business_id, created_at DESC);
ALTER TABLE public.loyalty_card_join_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.loyalty_card_join_answers FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.loyalty_card_join_answers TO authenticated;
GRANT ALL ON public.loyalty_card_join_answers TO service_role;
GRANT ALL ON public.loyalty_card_enhancements TO service_role;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'loyalty_card_join_answers' AND policyname = 'loyalty_card_join_answers_manage') THEN
    CREATE POLICY loyalty_card_join_answers_manage ON public.loyalty_card_join_answers
      FOR ALL TO authenticated
      USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role))
      WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), 'admin'::public.app_role));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
