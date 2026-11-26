-- Feature switches are only managed and read from the admin screen; signed-in users no longer read them.
drop policy if exists "flags read" on public.feature_flags;