-- Modules & Features registry: every owner-dashboard section is now a row in the existing permission catalogue,
-- so Master Admin can see it, switch it off for the platform, tie it to plans and override it per business.
alter table public.access_permissions add column if not exists area text;
alter table public.access_permissions add column if not exists status text not null default 'live';
alter table public.access_permissions add column if not exists created_at timestamptz not null default now();
alter table public.access_permissions add column if not exists updated_at timestamptz not null default now();
alter table public.access_permissions add constraint access_permissions_status_check check (status in ('live','partial','planned'));
alter table public.access_permissions add constraint access_permissions_area_check check (area is null or char_length(area) <= 60);

insert into public.access_permissions (key, category, label, description, parent_feature, plan_gated, enforcement, position, area, status) values
('overview', 'feature', 'Dashboard', '', null, false, 'menu', 1000, 'Business Management', 'live'),
('profile', 'feature', 'Business profile', '', null, false, 'menu', 1001, 'Business Management', 'live'),
('setup', 'feature', 'Business setup', '', null, false, 'menu', 1002, 'Business Management', 'live'),
('links', 'feature', 'Public links & QR codes', '', null, false, 'menu', 1003, 'Business Management', 'live'),
('access', 'feature', 'Access & permissions', '', null, false, 'menu', 1004, 'Business Management', 'live'),
('activity', 'feature', 'Activity log', '', null, false, 'menu', 1005, 'Business Management', 'live'),
('organisation', 'feature', 'Branches & departments', '', null, false, 'menu', 1006, 'Business Management', 'live'),
('org_units', 'feature', 'Regions, zones & teams', '', null, false, 'menu', 1007, 'Business Management', 'live'),
('approvals', 'feature', 'Approvals', '', null, false, 'menu', 1008, 'Business Management', 'live'),
('workflows', 'feature', 'Workflows', '', null, false, 'menu', 1009, 'Business Management', 'live'),
('templates', 'feature', 'Industry templates', '', null, false, 'menu', 1010, 'Business Management', 'live'),
('custom_fields', 'feature', 'Custom fields', '', null, false, 'menu', 1011, 'Business Management', 'live'),
('marketplace', 'feature', 'Professional services', '', null, false, 'menu', 1012, 'Business Management', 'live'),
('agency', 'feature', 'Agency & franchise', '', null, false, 'menu', 1013, 'Business Management', 'live'),
('responses', 'feature', 'Review reply studio', '', 'reviews', false, 'menu', 1014, 'Reviews & Reputation', 'live'),
('platforms', 'feature', 'Review platforms', '', 'reviews', false, 'menu', 1015, 'Reviews & Reputation', 'live'),
('drafts', 'feature', 'Customer review drafts', '', 'reviews', false, 'menu', 1016, 'Reviews & Reputation', 'live'),
('feedback', 'feature', 'Customer feedback', '', 'reviews', false, 'menu', 1017, 'Reviews & Reputation', 'live'),
('journey', 'feature', 'Customer journey', '', 'reviews', false, 'menu', 1018, 'Reviews & Reputation', 'live'),
('checklist', 'feature', 'Review checklist', '', 'reviews', false, 'menu', 1019, 'Reviews & Reputation', 'live'),
('ai', 'feature', 'AI review settings', '', null, true, 'menu', 1020, 'Reviews & Reputation', 'live'),
('google_profile', 'feature', 'Google Business Profile', 'Each business''s own Google connection needs Google''s API approval before syncing works.', 'marketing', false, 'setup', 1021, 'Reviews & Reputation', 'partial'),
('qr', 'feature', 'QR poster & card', '', 'reviews', false, 'menu', 1022, 'QR Management', 'live'),
('invite', 'feature', 'Staff QR & invitations', '', 'reviews', false, 'menu', 1023, 'QR Management', 'live'),
('print_cards', 'feature', 'Design Studio', '', 'marketing', false, 'menu', 1024, 'QR Management', 'live'),
('appreciation_qr', 'feature', 'Employee QR codes', '', 'staff', false, 'menu', 1025, 'QR Management', 'live'),
('growth', 'feature', 'Growth dashboard', '', 'marketing', false, 'menu', 1026, 'Website & Marketing', 'live'),
('landing', 'feature', 'Landing pages', '', null, true, 'menu', 1027, 'Website & Marketing', 'live'),
('seo_audit', 'feature', 'Website check (SEO)', '', 'marketing', false, 'menu', 1028, 'Website & Marketing', 'live'),
('repairs', 'feature', 'Repair Centre', '', 'marketing', false, 'menu', 1029, 'Website & Marketing', 'live'),
('listings', 'feature', 'Listings manager', '', 'marketing', false, 'menu', 1030, 'Website & Marketing', 'live'),
('keywords', 'feature', 'Keywords & rank tracking', 'Real rank and search-volume numbers need a paid data provider.', 'marketing', false, 'setup', 1031, 'Website & Marketing', 'partial'),
('competitors', 'feature', 'Competitors', '', 'marketing', false, 'menu', 1032, 'Website & Marketing', 'live'),
('campaigns', 'feature', 'Campaigns', '', 'marketing', false, 'menu', 1033, 'Website & Marketing', 'live'),
('content_calendar', 'feature', 'Content calendar', '', 'marketing', false, 'menu', 1034, 'Website & Marketing', 'live'),
('media', 'feature', 'Media library', '', 'marketing', false, 'menu', 1035, 'Website & Marketing', 'live'),
('client_approvals', 'feature', 'Client approvals', '', 'marketing', false, 'menu', 1036, 'Website & Marketing', 'live'),
('shop', 'feature', 'Online shop', '', 'inventory', false, 'menu', 1037, 'Online Store', 'live'),
('menu', 'feature', 'Menu & catalogue', '', null, false, 'menu', 1038, 'Online Store', 'live'),
('orders', 'feature', 'Table & online orders', '', null, false, 'menu', 1039, 'Online Store', 'live'),
('crm', 'feature', 'Sales dashboard', '', null, true, 'menu', 1040, 'CRM & Leads', 'live'),
('leads', 'feature', 'Pipeline & leads', '', 'crm', false, 'menu', 1041, 'CRM & Leads', 'live'),
('customers', 'feature', 'Customers', '', 'crm', false, 'menu', 1042, 'CRM & Leads', 'live'),
('quotes', 'feature', 'Quotations', '', null, true, 'menu', 1043, 'CRM & Leads', 'live'),
('sales_reports', 'feature', 'Sales reports', '', 'crm', false, 'menu', 1044, 'CRM & Leads', 'live'),
('promotions', 'feature', 'Vouchers & coupons', '', 'marketing', false, 'menu', 1045, 'Customer Engagement', 'live'),
('loyalty', 'feature', 'Loyalty & referrals', '', 'marketing', false, 'menu', 1046, 'Customer Engagement', 'live'),
('tickets', 'feature', 'Support tickets', '', null, false, 'menu', 1047, 'Customer Engagement', 'live'),
('staff', 'feature', 'Staff', '', null, true, 'menu', 1048, 'People & Staff', 'live'),
('roles', 'feature', 'Roles & permissions', '', 'staff', false, 'menu', 1049, 'People & Staff', 'live'),
('performance', 'feature', 'Staff performance', '', 'staff', false, 'menu', 1050, 'People & Staff', 'live'),
('tasks', 'feature', 'Tasks', '', 'staff', false, 'menu', 1051, 'People & Staff', 'live'),
('announcements', 'feature', 'Announcements', '', 'staff', false, 'menu', 1052, 'People & Staff', 'live'),
('attendance', 'feature', 'Attendance', '', 'staff', false, 'menu', 1053, 'People & Staff', 'live'),
('leave', 'feature', 'Leave requests', '', 'staff', false, 'menu', 1054, 'People & Staff', 'live'),
('shifts', 'feature', 'Shifts & time zone', '', 'staff', false, 'menu', 1055, 'People & Staff', 'live'),
('payroll', 'feature', 'Payroll', '', 'staff', false, 'menu', 1056, 'People & Staff', 'live'),
('hr_documents', 'feature', 'HR documents', '', 'staff', false, 'menu', 1057, 'People & Staff', 'live'),
('appreciation', 'feature', 'Appreciation dashboard', '', 'staff', false, 'menu', 1058, 'People & Staff', 'live'),
('awards', 'feature', 'Recognition & awards', '', 'staff', false, 'menu', 1059, 'People & Staff', 'live'),
('invitations', 'feature', 'Staff invitations', '', 'staff', false, 'menu', 1060, 'People & Staff', 'live'),
('exits', 'feature', 'Exits & handover', '', 'staff', false, 'menu', 1061, 'People & Staff', 'live'),
('attendance_insights', 'feature', 'Attendance insights', '', 'staff', false, 'menu', 1062, 'People & Staff', 'live'),
('appointments', 'feature', 'Appointments', '', 'bookings', false, 'menu', 1063, 'Operations', 'live'),
('calendars', 'feature', 'Staff & room calendars', '', 'bookings', false, 'menu', 1064, 'Operations', 'live'),
('booking_page', 'feature', 'Online booking page', '', 'bookings', false, 'menu', 1065, 'Operations', 'live'),
('booking_rules', 'feature', 'Blocked times & special days', '', 'bookings', false, 'menu', 1066, 'Operations', 'live'),
('queue', 'feature', 'Queue tokens', '', 'bookings', false, 'menu', 1067, 'Operations', 'live'),
('projects', 'feature', 'Projects', '', null, false, 'menu', 1068, 'Operations', 'live'),
('rooms', 'feature', 'Rooms & stays', '', 'bookings', false, 'menu', 1069, 'Operations', 'live'),
('shoots', 'feature', 'Photo shoots & galleries', '', 'bookings', false, 'menu', 1070, 'Operations', 'live'),
('products', 'feature', 'Products & services', '', 'inventory', false, 'menu', 1071, 'Inventory & Purchasing', 'live'),
('stock', 'feature', 'Stock & ledger', '', 'inventory', false, 'menu', 1072, 'Inventory & Purchasing', 'live'),
('warehouses', 'feature', 'Warehouses', '', 'inventory', false, 'menu', 1073, 'Inventory & Purchasing', 'live'),
('suppliers', 'feature', 'Suppliers', '', 'inventory', false, 'menu', 1074, 'Inventory & Purchasing', 'live'),
('purchase_orders', 'feature', 'Purchase orders', '', 'inventory', false, 'menu', 1075, 'Inventory & Purchasing', 'live'),
('finance', 'feature', 'Finance dashboard', '', null, true, 'menu', 1076, 'Finance', 'live'),
('invoices', 'feature', 'Invoices & payments', '', 'finance', false, 'menu', 1077, 'Finance', 'live'),
('expenses', 'feature', 'Expenses', '', 'finance', false, 'menu', 1078, 'Finance', 'live'),
('budgets', 'feature', 'Budgets', '', 'finance', false, 'menu', 1079, 'Finance', 'live'),
('advances', 'feature', 'Staff advances & loans', '', 'finance', false, 'menu', 1080, 'Finance', 'live'),
('content', 'ai', 'Content studio', '', 'ai', false, 'menu', 1081, 'AI & Integrations', 'live'),
('ai_studio', 'ai', 'AI Studio', '', 'ai', false, 'menu', 1082, 'AI & Integrations', 'live'),
('ai_chat', 'ai', 'AI Chat', '', 'ai', false, 'menu', 1083, 'AI & Integrations', 'live'),
('aiconfig', 'ai', 'AI & API configuration', '', 'ai', false, 'menu', 1084, 'AI & Integrations', 'live'),
('automations', 'integration', 'Automations', '', 'integrations', false, 'menu', 1085, 'AI & Integrations', 'live'),
('integrations', 'integration', 'Integrations & Social Media', 'Social accounts need each provider''s developer app and approval; posting and scheduling are not built yet.', null, true, 'setup', 1086, 'AI & Integrations', 'partial'),
('plan', 'subscription', 'Plan payments', '', null, false, 'menu', 1087, 'Subscription & Billing', 'live'),
('billing', 'subscription', 'Plan & billing', '', null, false, 'menu', 1088, 'Subscription & Billing', 'live'),
('insights', 'feature', 'Review insights', '', 'reviews', false, 'menu', 1089, 'Analytics', 'live'),
('reports', 'feature', 'Report builder', '', null, true, 'menu', 1090, 'Analytics', 'live')
on conflict (key) do nothing;

-- Which registered modules one business may use, decided by the existing has_feature_for engine for the caller.
create or replace function public.business_module_access(_business_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare res jsonb := '{}'::jsonb; k text;
begin
  if auth.uid() is null or not (public.can_manage_business(_business_id) or public.is_business_staff(_business_id)
      or public.view_as_active_for(_business_id) or public.has_platform_permission('businesses.view')) then
    raise exception 'Not allowed';
  end if;
  for k in select key from public.access_permissions where area is not null and status <> 'planned' loop
    res := res || jsonb_build_object(k, public.has_feature_for(_business_id, k, auth.uid()));
  end loop;
  return res;
end $$;
revoke execute on function public.business_module_access(text) from public, anon;
grant execute on function public.business_module_access(text) to authenticated, service_role;
