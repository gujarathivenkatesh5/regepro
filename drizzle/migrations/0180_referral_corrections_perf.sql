create index on public.affiliate_referral_corrections (referral_id);
drop policy "admins read referral corrections" on public.affiliate_referral_corrections;
create policy "admins read referral corrections" on public.affiliate_referral_corrections for select to authenticated using ((select public.has_role((select auth.uid()), 'admin')));