ALTER TABLE public.bulk_qr_recipients ADD CONSTRAINT bulk_qr_recipients_qr_id_fkey FOREIGN KEY (qr_id) REFERENCES public.bulk_qr_inventory(id) NOT VALID;
DO $$ BEGIN
  IF (SELECT is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_referrals' AND column_name='code_id')='YES' THEN
    ALTER TABLE public.platform_referrals ADD CONSTRAINT platform_referrals_code_id_fkey FOREIGN KEY (code_id) REFERENCES public.referral_codes(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';