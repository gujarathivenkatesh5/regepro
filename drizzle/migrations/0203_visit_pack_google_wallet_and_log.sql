CREATE TABLE public.visit_pack_wallet_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pack_id uuid NOT NULL REFERENCES public.loyalty_visit_packs(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'google' CHECK (platform = 'google'),
  object_id text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_synced_at timestamptz,
  UNIQUE (pack_id, platform)
);
ALTER TABLE public.visit_pack_wallet_passes ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.visit_pack_wallet_queue (
  pack_id uuid PRIMARY KEY REFERENCES public.loyalty_visit_packs(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  last_error text
);
ALTER TABLE public.visit_pack_wallet_queue ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.wallet_integration_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('test','pass_created','sync','error')),
  ok boolean NOT NULL DEFAULT true,
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_integration_log_created_idx ON public.wallet_integration_log (created_at DESC);
ALTER TABLE public.wallet_integration_log ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.visit_pack_wallet_enqueue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
begin
  if (new.visits_used, new.visits_total, new.status, new.expires_at) is distinct from (old.visits_used, old.visits_total, old.status, old.expires_at)
     and exists (select 1 from public.visit_pack_wallet_passes w where w.pack_id = new.id and w.status = 'active') then
    insert into public.visit_pack_wallet_queue (pack_id) values (new.id)
    on conflict (pack_id) do update set queued_at = now(), attempts = 0, last_error = null;
  end if;
  return new;
end $$;
REVOKE EXECUTE ON FUNCTION public.visit_pack_wallet_enqueue() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER visit_pack_wallet_enqueue AFTER UPDATE ON public.loyalty_visit_packs
FOR EACH ROW EXECUTE FUNCTION public.visit_pack_wallet_enqueue();

CREATE OR REPLACE FUNCTION public.admin_wallet_pass_overview()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if not (public.has_platform_permission('wallets.view') or public.has_platform_permission('wallets.manage')) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'apple_passes', (select count(*) from wallet_passes where platform='apple' and status='active'),
    'google_passes', (select count(*) from wallet_passes where platform='google' and status='active'),
    'google_pack_passes', (select count(*) from visit_pack_wallet_passes where status='active'),
    'apple_devices', (select count(*) from apple_wallet_devices),
    'queue', (select count(*) from wallet_sync_queue) + (select count(*) from visit_pack_wallet_queue),
    'queue_errors', (select count(*) from wallet_sync_queue where last_error is not null) + (select count(*) from visit_pack_wallet_queue where last_error is not null),
    'last_error', coalesce((select last_error from visit_pack_wallet_queue where last_error is not null order by queued_at desc limit 1),
                           (select last_error from wallet_sync_queue where last_error is not null order by queued_at desc limit 1)),
    'last_synced_at', greatest((select max(last_synced_at) from wallet_passes), (select max(last_synced_at) from visit_pack_wallet_passes)),
    'last_pass_created_at', greatest((select max(created_at) from wallet_passes), (select max(created_at) from visit_pack_wallet_passes)),
    'last_test_ok_at', (select max(created_at) from wallet_integration_log where kind='test' and ok),
    'recent', coalesce((select jsonb_agg(x order by x.created_at desc) from (select kind, ok, message, created_at from wallet_integration_log order by created_at desc limit 15) x), '[]'::jsonb)
  );
end $function$;