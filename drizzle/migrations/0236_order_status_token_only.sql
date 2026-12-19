revoke execute on function public.customer_order_status(uuid) from public, anon, authenticated;
grant execute on function public.customer_order_status(uuid) to service_role;