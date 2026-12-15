ALTER TABLE public.loyalty_programs ADD COLUMN IF NOT EXISTS status_before_archive text, ADD COLUMN IF NOT EXISTS archive_reason text;

CREATE OR REPLACE FUNCTION public.business_dependency_report(_business_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  return jsonb_build_object(
    'owners', (select count(*) from public.business_members where business_id = _business_id and role = 'owner'),
    'branches', (select count(*) from public.branches where business_id = _business_id),
    'staff', (select count(*) from public.staff_members where business_id = _business_id),
    'customers', (select count(*) from public.customers where business_id = _business_id),
    'leads', (select count(*) from public.leads where business_id = _business_id),
    'quotations', (select count(*) from public.quotations where business_id = _business_id),
    'invoices', (select count(*) from public.invoices where business_id = _business_id),
    'appointments', (select count(*) from public.appointments where business_id = _business_id),
    'feedback', (select count(*) from public.feedback where business_id = _business_id),
    'review_drafts', (select count(*) from public.review_drafts where business_id = _business_id),
    'landing_pages', (select count(*) from public.landing_pages where business_id = _business_id),
    'hr_files', (select count(*) from public.staff_documents where business_id = _business_id),
    'payroll_runs', (select count(*) from public.payroll_runs where business_id = _business_id),
    'qr_codes', (select count(*) from public.smart_codes where business_id = _business_id and retired_at is null)
              + (select count(*) from public.bulk_qr_inventory where business_id = _business_id and deleted_at is null)
              + (select count(*) from public.review_qr_codes where business_id = _business_id and deleted_at is null),
    'nfc_chips', (select count(*) from public.nfc_chips where business_id = _business_id),
    'loyalty_programs', (select count(*) from public.loyalty_programs where business_id = _business_id),
    'stamp_cards', (select count(*) from public.loyalty_cards where business_id = _business_id),
    'points_cards', (select count(*) from public.loyalty_accounts where business_id = _business_id and card_type in ('points','rewards')),
    'prepaid_cards', (select count(*) from public.loyalty_accounts where business_id = _business_id and card_type in ('prepaid','cashback','custom')),
    'gift_cards', (select count(*) from public.loyalty_accounts where business_id = _business_id and card_type = 'gift'),
    'membership_cards', (select count(*) from public.loyalty_accounts where business_id = _business_id and card_type = 'membership'),
    'visit_packs', (select count(*) from public.loyalty_visit_packs where business_id = _business_id),
    'vouchers_issued', (select count(*) from public.customer_vouchers where business_id = _business_id),
    'vouchers_active', (select count(*) from public.customer_vouchers where business_id = _business_id and status = 'active'),
    'voucher_redemptions', (select count(*) from public.customer_voucher_events e where e.business_id = _business_id and e.kind = 'redeem'),
    'loyalty_transactions', (select count(*) from public.loyalty_card_events where business_id = _business_id)
              + (select count(*) from public.loyalty_account_events where business_id = _business_id)
              + (select count(*) from public.loyalty_visit_pack_events where business_id = _business_id)
              + (select count(*) from public.loyalty_ledger where business_id = _business_id),
    'outstanding_stamps', (select coalesce(sum(stamps),0) from public.loyalty_cards where business_id = _business_id),
    'outstanding_money', (select coalesce(sum(public.loyalty_account_balance(a)),0) from public.loyalty_accounts a where a.business_id = _business_id and a.card_type not in ('points','rewards','membership')),
    'outstanding_points', (select coalesce(sum(public.loyalty_account_balance(a)),0) from public.loyalty_accounts a where a.business_id = _business_id and a.card_type in ('points','rewards')),
    'referrals', (select count(*) from public.loyalty_referrals where business_id = _business_id),
    'google_wallet_passes',
        (select count(*) from public.wallet_passes w join public.loyalty_cards c on c.id = w.card_id where c.business_id = _business_id and w.platform = 'google')
      + (select count(*) from public.visit_pack_wallet_passes w join public.loyalty_visit_packs p on p.id = w.pack_id where p.business_id = _business_id)
      + (select count(*) from public.customer_voucher_wallet_passes w join public.customer_vouchers v on v.id = w.voucher_id where v.business_id = _business_id)
      + (select count(*) from public.loyalty_account_wallet_passes w join public.loyalty_accounts a on a.id = w.account_id where a.business_id = _business_id),
    'apple_wallet_passes', (select count(*) from public.wallet_passes w join public.loyalty_cards c on c.id = w.card_id where c.business_id = _business_id and w.platform = 'apple'),
    'wallet_pending',
        (select count(*) from public.wallet_sync_queue q join public.loyalty_cards c on c.id = q.card_id where c.business_id = _business_id)
      + (select count(*) from public.visit_pack_wallet_queue q join public.loyalty_visit_packs p on p.id = q.pack_id where p.business_id = _business_id)
      + (select count(*) from public.customer_voucher_wallet_queue q join public.customer_vouchers v on v.id = q.voucher_id where v.business_id = _business_id)
      + (select count(*) from public.loyalty_account_wallet_queue q join public.loyalty_accounts a on a.id = q.account_id where a.business_id = _business_id),
    'audit_logs', (select count(*) from public.audit_logs where business_id = _business_id));
end $function$;

CREATE OR REPLACE FUNCTION public.soft_delete_business(_business_id text, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare b public.businesses; n int;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is not null then raise exception 'This business is already in Deleted items'; end if;
  update public.businesses set status_before_delete = b.account_status, account_status = 'archived',
    deleted_at = now(), deleted_by = auth.uid(), delete_reason = left(trim(coalesce(_reason, '')), 300)
  where id = _business_id;
  update public.loyalty_programs set status_before_archive = status, archive_reason = 'Business archived', status = 'archived'
    where business_id = _business_id and status <> 'archived';
  get diagnostics n = row_count;
  update public.view_as_sessions set ended_at = now(), end_reason = 'Business moved to Deleted items', ended_by = auth.uid(), revoked = true
    where business_id = _business_id and ended_at is null;
  insert into public.audit_logs (actor_id, business_id, action, details)
  values (auth.uid(), _business_id, 'business.soft_deleted', jsonb_build_object('name', b.name, 'reason', left(trim(coalesce(_reason, '')), 300), 'loyalty_programs_archived', n));
end $function$;

CREATE OR REPLACE FUNCTION public.restore_business(_business_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare b public.businesses; n int;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Only the main admin can do this'; end if;
  select * into b from public.businesses where id = _business_id for update;
  if not found then raise exception 'Business not found'; end if;
  if b.deleted_at is null then raise exception 'This business is not in Deleted items'; end if;
  update public.businesses set deleted_at = null, deleted_by = null, delete_reason = '',
    account_status = coalesce(nullif(b.status_before_delete, ''), 'active'), status_before_delete = null
  where id = _business_id;
  update public.loyalty_programs set status = status_before_archive, status_before_archive = null, archive_reason = null
    where business_id = _business_id and archive_reason = 'Business archived' and status = 'archived' and status_before_archive is not null;
  get diagnostics n = row_count;
  insert into public.audit_logs (actor_id, business_id, action, details) values (auth.uid(), _business_id, 'business.restored', jsonb_build_object('name', b.name, 'loyalty_programs_restored', n));
end $function$;