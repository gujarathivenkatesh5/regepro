-- =============================================================================
-- 24-roles-access-sync.sql
-- Sync platform_permission_catalog() with all 67 PLATFORM_PERMISSIONS keys
-- (adds redirects.view & redirects.manage), sync built-in role defaults for
-- super_admin, finance_admin, support_admin, and auditor (only when unmodified
-- by a Master Admin), and prevent staff-row must_change_password flags
-- from locking out Master Admin or active Super Admin accounts.
-- Safe, additive, idempotent.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.platform_permission_catalog()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT ARRAY[
  'businesses.view','businesses.manage','activity.view','payments.view','payments.manage','support.view','security.manage','templates.manage','redirects.view','redirects.manage','ai.manage',
  'smart_connect.manage','viewas.start','viewas.assist','admins.manage','access.manage','growth.manage','accounts.manage','accounts.access','ai_logs.view','ai_logs.delete',
  'promotions.view','promotions.manage','promotions.approve','promotions.export',
  'smart.view','smart.qr.generate','smart.qr.edit','smart.qr.status','smart.qr.revoke','smart.qr.delete','smart.qr.export',
  'smart.batch.manage','smart.batch.pause','smart.batch.archive','smart.batch.delete',
  'bulk.view','bulk.generate','bulk.campaigns.manage','bulk.campaigns.delete','bulk.batches.manage','bulk.batches.delete','bulk.recipients.manage',
  'bulk.distribute','bulk.pause','bulk.recall','bulk.revoke','bulk.archive','bulk.delete','bulk.settings.manage','bulk.reports.view','bulk.export',
  'bulk.leads.view','bulk.leads.manage','bulk.leads.export','bulk.notifications.view','bulk.audit.view','bulk.requests.manage','bulk.activated.override',
  'revoked.view','revoked.history','revoked.restore','revoked.delete','revoked.export','revoked.policy.manage',
  'wallets.view','wallets.manage'
]::text[] $function$;

-- Sync built-in role defaults so fresh/unmodified roles match BUILTIN_ROLE_DEFAULTS in src/lib/platform-admin.ts.
-- Least-privilege only: sensitive, destructive, financial, AI-key, override, and security permissions
-- remain off until Master Admin enables them temporarily (and can reset back to default anytime).
-- Guarded against audit_logs so intentional Master Admin edits via Admin Team & Roles are never overwritten on deploy.
-- (Master-exclusive tabs like businesses, deleted, brand, marketplace, categories,
-- svg, qr_templates, and ads remain enforced as master-only in app/server guards.)
UPDATE public.platform_admin_roles r
SET permissions = d.perms,
    updated_at = now()
FROM (
  VALUES
    ('auditor', ARRAY['activity.view','businesses.view','payments.view','support.view']::text[]),
    ('finance_admin', ARRAY['businesses.view','payments.manage','payments.view']::text[]),
    ('support_admin', ARRAY['businesses.view','support.view','viewas.start']::text[]),
    ('super_admin', ARRAY[
      'accounts.manage','activity.view','admins.manage','ai_logs.view',
      'bulk.archive','bulk.audit.view','bulk.batches.manage','bulk.campaigns.manage',
      'bulk.distribute','bulk.export','bulk.generate','bulk.leads.export','bulk.leads.manage',
      'bulk.leads.view','bulk.notifications.view','bulk.pause','bulk.recall',
      'bulk.recipients.manage','bulk.reports.view','bulk.requests.manage','bulk.settings.manage',
      'bulk.view','businesses.manage','businesses.view','payments.view',
      'promotions.export','promotions.view','redirects.view','revoked.export',
      'revoked.history','revoked.view','smart.batch.archive','smart.batch.manage',
      'smart.batch.pause','smart.qr.edit','smart.qr.export','smart.qr.generate',
      'smart.qr.status','smart.view','support.view','templates.manage','viewas.start','wallets.view'
    ]::text[])
) AS d(role_key, perms)
WHERE r.key = d.role_key
  AND r.is_system = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.audit_logs al
    WHERE al.action = 'platform_role.saved'
      AND al.details ->> 'role' = r.id::text
  )
  AND r.permissions IS DISTINCT FROM d.perms;

-- Prevent a test staff row's must_change_password flag from locking out the
-- Master Admin or an active delegated Super Admin from managing businesses.
-- Regular staff and owner_accounts with temporary passwords remain enforced.
CREATE OR REPLACE FUNCTION public.password_change_pending()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select auth.uid() is not null
    and not public.has_role(auth.uid(), 'admin')
    and not exists (
      select 1
      from public.platform_admins a
      join public.platform_admin_roles r on r.id = a.role_id
      where a.user_id = auth.uid()
        and a.active
        and r.active
        and 'admins.manage' = any(r.permissions)
    )
    and (
      exists (select 1 from public.owner_accounts o where o.user_id = auth.uid() and o.must_change_password)
      or exists (
        select 1 from public.staff_members s join public.businesses b on b.id = s.business_id
        where s.user_id = auth.uid() and s.must_change_password and s.status = 'active'
          and s.deleted_at is null and s.archived_at is null
          and (s.access_expires_at is null or s.access_expires_at > now())
          and b.deleted_at is null and b.archived_at is null and b.account_status = 'active')
    )
$function$;

-- Fix "Couldn't record the handoff. No message was sent." on Review invitations:
-- authenticated had SELECT/INSERT/DELETE but was missing UPDATE privilege on
-- status and handoff_opened_at (both recordReviewInvitationHandoff and
-- sendReviewInvitationEmail update those two columns).
GRANT UPDATE (status, handoff_opened_at) ON public.review_invitations TO authenticated;

-- Fix "Save role" in Admin -> Admin Team & Roles:
-- platform_role_save() audits with target_type = 'platform_role', which was
-- missing from permission_audit_logs_target_type_check.
ALTER TABLE public.permission_audit_logs
  DROP CONSTRAINT IF EXISTS permission_audit_logs_target_type_check;
ALTER TABLE public.permission_audit_logs
  ADD CONSTRAINT permission_audit_logs_target_type_check
  CHECK (target_type = ANY (ARRAY[
    'business'::text,
    'organization'::text,
    'user'::text,
    'ai_access'::text,
    'platform_role'::text
  ]));
