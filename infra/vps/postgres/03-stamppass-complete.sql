-- =============================================================================
-- StampPass 1.4.2 Complete Native Loyalty Suite (Additive, Idempotent)
-- Adds: Spin-to-Win wheels, Challenge streak cards, Gifts/Prizes collection,
--       Card enhancements (treats, earn_by, double days, stamp style, pattern,
--       expiry, counter station token, phone swipe-to-use), Loyalty automations
--       (birthday, win-back, quiet hours, weekly cap), and immutable ledger.
-- =============================================================================

-- 1. Spin-to-Win Programs
CREATE TABLE IF NOT EXISTS public.loyalty_spin_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  visits_per_spin integer NOT NULL DEFAULT 3 CHECK (visits_per_spin BETWEEN 1 AND 50),
  prizes jsonb NOT NULL DEFAULT '[
    {"title":"Free drink","weight":10,"blank":false},
    {"title":"10% off today","weight":40,"blank":false},
    {"title":"Better luck next time","weight":50,"blank":true}
  ]'::jsonb,
  color text NOT NULL DEFAULT '#26D9E8' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  allow_phone_spin boolean NOT NULL DEFAULT true,
  double_days integer[] NOT NULL DEFAULT '{}'::integer[],
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_spin_programs_biz ON public.loyalty_spin_programs(business_id);

-- 2. Spin-to-Win Customer Cards
CREATE TABLE IF NOT EXISTS public.loyalty_spin_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.loyalty_spin_programs(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,12}$'),
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 80),
  phone_key text NOT NULL CHECK (char_length(phone_key) BETWEEN 6 AND 20),
  visits_balance integer NOT NULL DEFAULT 0 CHECK (visits_balance >= 0),
  total_spins integer NOT NULL DEFAULT 0 CHECK (total_spins >= 0),
  last_visit_at timestamptz,
  frozen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, phone_key)
);
CREATE INDEX IF NOT EXISTS idx_loyalty_spin_cards_biz ON public.loyalty_spin_cards(business_id);

-- 3. Gifts & Won Prizes Collection Queue (30-day expiry, staff collect & undo)
CREATE TABLE IF NOT EXISTS public.loyalty_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  card_kind text NOT NULL CHECK (card_kind IN ('stamp', 'spin', 'challenge', 'birthday', 'manual')),
  card_code text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  source text NOT NULL DEFAULT 'phone_spin',
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  redeemed_at timestamptz,
  redeemed_by_phone boolean NOT NULL DEFAULT false,
  redeemed_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_gifts_biz ON public.loyalty_gifts(business_id, redeemed_at);
CREATE INDEX IF NOT EXISTS idx_loyalty_gifts_code ON public.loyalty_gifts(card_code);

-- 4. Challenge Streak Programs (9th Card Type)
CREATE TABLE IF NOT EXISTS public.loyalty_challenge_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  reward text NOT NULL CHECK (char_length(reward) BETWEEN 1 AND 80),
  days integer NOT NULL DEFAULT 30 CHECK (days BETWEEN 3 AND 60),
  layout text NOT NULL DEFAULT 'weeks' CHECK (layout IN ('weeks', 'calendar', 'count', 'ring', 'stamps')),
  count_after_minutes integer NOT NULL DEFAULT 0 CHECK (count_after_minutes IN (0, 15, 30, 60, 120)),
  rest_per text NOT NULL DEFAULT 'week' CHECK (rest_per IN ('week', 'total')),
  rest_days integer NOT NULL DEFAULT 1 CHECK (rest_days BETWEEN 0 AND 10),
  closed_days integer[] NOT NULL DEFAULT '{}'::integer[],
  reminder_hour integer CHECK (reminder_hour IS NULL OR reminder_hour BETWEEN 12 AND 22),
  finish_label text CHECK (finish_label IS NULL OR char_length(finish_label) <= 40),
  finish_url text CHECK (finish_url IS NULL OR char_length(finish_url) <= 500),
  color text NOT NULL DEFAULT '#5574FF' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  allow_phone_redeem boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_challenge_programs_biz ON public.loyalty_challenge_programs(business_id);

-- 5. Challenge Customer Cards
CREATE TABLE IF NOT EXISTS public.loyalty_challenge_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.loyalty_challenge_programs(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,12}$'),
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 80),
  phone_key text NOT NULL CHECK (char_length(phone_key) BETWEEN 6 AND 20),
  balance integer NOT NULL DEFAULT 0 CHECK (balance >= 0),
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  counts_at timestamptz,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_check_in_at timestamptz,
  frozen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (program_id, phone_key)
);
CREATE INDEX IF NOT EXISTS idx_loyalty_challenge_cards_biz ON public.loyalty_challenge_cards(business_id);

-- 6. Stamp/Program Enhancements (treat_at, earn_by, double_days, style, pattern, expiry, station_token)
CREATE TABLE IF NOT EXISTS public.loyalty_card_enhancements (
  program_id uuid PRIMARY KEY,
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  treat_at integer CHECK (treat_at IS NULL OR treat_at BETWEEN 1 AND 49),
  treat text CHECK (treat IS NULL OR char_length(treat) <= 60),
  earn_by text NOT NULL DEFAULT 'visit' CHECK (earn_by IN ('visit', 'item', 'amount')),
  amount_per_stamp numeric(12,2) NOT NULL DEFAULT 100 CHECK (amount_per_stamp >= 0),
  double_days integer[] NOT NULL DEFAULT '{}'::integer[],
  stamp_style text NOT NULL DEFAULT 'ink_seal' CHECK (stamp_style IN ('ink_seal', 'badge', 'postage')),
  bg_pattern text NOT NULL DEFAULT 'none' CHECK (bg_pattern IN ('none', 'rings', 'grid', 'dots', 'stripes', 'waves')),
  allow_phone_redeem boolean NOT NULL DEFAULT true,
  stamp_again text NOT NULL DEFAULT 'owners' CHECK (stamp_again IN ('owners', 'anyone')),
  expire_after_days integer NOT NULL DEFAULT 0 CHECK (expire_after_days BETWEEN 0 AND 1825),
  station_token text UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loyalty_card_enhancements_biz ON public.loyalty_card_enhancements(business_id);

-- 7. Loyalty Automations & Messaging Guardrails (Birthday, Win-back, Quiet hours, Weekly cap)
CREATE TABLE IF NOT EXISTS public.loyalty_automation_settings (
  business_id text PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  birthday_enabled boolean NOT NULL DEFAULT false,
  birthday_gift text NOT NULL DEFAULT 'Free birthday treat' CHECK (char_length(birthday_gift) <= 120),
  birthday_message text NOT NULL DEFAULT 'Happy Birthday! Show this message on your next visit for a special treat.' CHECK (char_length(birthday_message) <= 300),
  win_back_enabled boolean NOT NULL DEFAULT false,
  win_back_days integer NOT NULL DEFAULT 30 CHECK (win_back_days BETWEEN 7 AND 365),
  win_back_message text NOT NULL DEFAULT 'We miss you! Visit us soon and enjoy a warm welcome back.' CHECK (char_length(win_back_message) <= 300),
  challenge_reminder_enabled boolean NOT NULL DEFAULT true,
  quiet_start_hour integer NOT NULL DEFAULT 21 CHECK (quiet_start_hour BETWEEN 0 AND 23),
  quiet_end_hour integer NOT NULL DEFAULT 8 CHECK (quiet_end_hour BETWEEN 0 AND 23),
  weekly_message_limit integer NOT NULL DEFAULT 2 CHECK (weekly_message_limit BETWEEN 1 AND 3),
  expire_warning_days integer NOT NULL DEFAULT 7 CHECK (expire_warning_days BETWEEN 1 AND 30),
  station_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Immutable Ledger for Spin, Challenge, Gift, Import & Expiry Events
CREATE TABLE IF NOT EXISTS public.loyalty_transactions_ext (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  card_kind text NOT NULL CHECK (card_kind IN ('spin', 'challenge', 'gift', 'stamp', 'import', 'expiry')),
  card_code text NOT NULL,
  tx_type text NOT NULL CHECK (tx_type IN ('earn', 'spin', 'redeem', 'gift', 'check_in', 'expire', 'adjust', 'reversal')),
  amount integer NOT NULL DEFAULT 0,
  balance_after integer NOT NULL DEFAULT 0,
  title text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  by_customer_phone boolean NOT NULL DEFAULT false,
  reverses_id uuid REFERENCES public.loyalty_transactions_ext(id),
  idempotency_key text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_loyalty_tx_ext_biz ON public.loyalty_transactions_ext(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loyalty_tx_ext_code ON public.loyalty_transactions_ext(card_code, created_at DESC);

-- Enable RLS on all 8 tables
ALTER TABLE public.loyalty_spin_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_spin_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_challenge_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_challenge_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_card_enhancements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_automation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_transactions_ext ENABLE ROW LEVEL SECURITY;

-- Policies (strict tenant isolation: manager of business or Master Admin only)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'loyalty_spin_programs',
    'loyalty_spin_cards',
    'loyalty_gifts',
    'loyalty_challenge_programs',
    'loyalty_challenge_cards',
    'loyalty_card_enhancements',
    'loyalty_automation_settings',
    'loyalty_transactions_ext'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_manage', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role)) WITH CHECK (public.can_manage_business(business_id) OR public.has_role(auth.uid(), ''admin''::public.app_role))',
      t || '_manage', t
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);
  END LOOP;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
