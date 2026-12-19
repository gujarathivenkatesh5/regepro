-- Visitors must not read an order by ID alone: only the token-checked server handler (service role) may call this.
select has_function_privilege('anon', 'public.customer_order_status(uuid)', 'execute') as anon_can,          -- expect false
       has_function_privilege('authenticated', 'public.customer_order_status(uuid)', 'execute') as user_can, -- expect false
       has_function_privilege('service_role', 'public.customer_order_status(uuid)', 'execute') as server_can; -- expect true
