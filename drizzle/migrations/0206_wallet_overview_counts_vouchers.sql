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
    'google_voucher_passes', (select count(*) from customer_voucher_wallet_passes where status='active'),
    'apple_devices', (select count(*) from apple_wallet_devices),
    'queue', (select count(*) from wallet_sync_queue) + (select count(*) from visit_pack_wallet_queue) + (select count(*) from customer_voucher_wallet_queue),
    'queue_errors', (select count(*) from wallet_sync_queue where last_error is not null) + (select count(*) from visit_pack_wallet_queue where last_error is not null)
                  + (select count(*) from customer_voucher_wallet_queue where last_error is not null),
    'last_error', coalesce((select last_error from customer_voucher_wallet_queue where last_error is not null order by queued_at desc limit 1),
                           (select last_error from visit_pack_wallet_queue where last_error is not null order by queued_at desc limit 1),
                           (select last_error from wallet_sync_queue where last_error is not null order by queued_at desc limit 1)),
    'last_synced_at', greatest((select max(last_synced_at) from wallet_passes), (select max(last_synced_at) from visit_pack_wallet_passes), (select max(last_synced_at) from customer_voucher_wallet_passes)),
    'last_pass_created_at', greatest((select max(created_at) from wallet_passes), (select max(created_at) from visit_pack_wallet_passes), (select max(created_at) from customer_voucher_wallet_passes)),
    'last_test_ok_at', (select max(created_at) from wallet_integration_log where kind='test' and ok),
    'recent', coalesce((select jsonb_agg(x order by x.created_at desc) from (select kind, ok, message, created_at from wallet_integration_log order by created_at desc limit 15) x), '[]'::jsonb)
  );
end $function$;