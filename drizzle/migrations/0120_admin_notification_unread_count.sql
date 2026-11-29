CREATE OR REPLACE FUNCTION public.admin_notification_unread(_user uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM public.admin_notifications n
  WHERE NOT EXISTS (SELECT 1 FROM public.admin_notification_reads r WHERE r.notification_id = n.id AND r.user_id = _user)
    AND NOT (n.category = ANY (coalesce((SELECT muted FROM public.admin_notification_prefs p WHERE p.user_id = _user), '{}'::text[])))
$$;
REVOKE ALL ON FUNCTION public.admin_notification_unread(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_notification_unread(uuid) TO service_role;
CREATE INDEX IF NOT EXISTS admin_notification_reads_user ON public.admin_notification_reads(user_id);