CREATE TABLE IF NOT EXISTS public.platform_vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  voucher_kind TEXT NOT NULL DEFAULT 'gift' CHECK (voucher_kind IN ('gift','compensation','partner','promotional')),
  discount_type TEXT NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('fixed','percent')),
  value_paise BIGINT NOT NULL DEFAULT 0 CHECK (value_paise >= 0),
  remaining_paise BIGINT NOT NULL DEFAULT 0 CHECK (remaining_paise >= 0),
  percent_value NUMERIC(5,2) CHECK (percent_value IS NULL OR (percent_value >= 0 AND percent_value <= 100)),
  max_uses INT NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  target_business_id TEXT REFERENCES public.businesses(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','exhausted','expired','archived')),
  expires_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_vouchers TO authenticated;
GRANT ALL ON public.platform_vouchers TO service_role;
ALTER TABLE public.platform_vouchers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage platform vouchers" ON public.platform_vouchers;
CREATE POLICY "Admins manage platform vouchers" ON public.platform_vouchers
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
