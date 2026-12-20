# Data management and plans: audit and first repair batch

## Status
The full file-157 brief is **not complete**. This report distinguishes source inspection from runtime verification. Nothing was published, no migration was made, no external payment was sent, and no live deletion was attempted.

## Existing systems confirmed
- Master Admin Data Management is already mounted inside Deleted items (`src/routes/_authenticated/admin.tsx:334`). Legal holds, deletion history, force deletion, recovery and loyalty closeout exist. Public database definitions independently confirm administrator authorization, typed confirmation, legal holds, retired business identifiers, dependency reporting and recovery actions.
- Customer deletion policy already keeps loyalty cards and balances by default. The current optional policies remain unchanged.
- Plan management already supports create/edit/copy, activation, archive/restore, reference-protected deletion, monthly/annual prices, trial configuration, feature lists and eight central numeric limits. Business overrides and history exist.
- Billing already has server-priced checkout, provider-confirmed payment handling, subscription history, immediate upgrades, renewal eligibility, scheduled downgrades and cancellation of scheduled changes. This audit did not exercise the external provider.

## Repairs in this batch
1. Both permanent-deletion handlers reject incomplete staff-file inventories before deletion. This is a fail-closed boundary, not a complete large-job implementation.
2. Missing counts and failed verification reads are never treated as evidence of deletion.
3. Failed receipt removals are counted as files remaining, never files erased.
4. Failed or capped receipt listings produce an unverified HR/receipt-cleanup result. Flags and messages explicitly cover only those two categories. Design Studio, other files and backup copies are disclosed as unverified; a complete manifest/job for all buckets remains required.
5. Force-deletion confirmation is disabled when dependency or legal-hold reads have not succeeded. Completion messages distinguish processed actions from fully checked completion, and warn against repeating a destructive operation just to verify it.
6. Failed deletion-history and retention-settings reads no longer look like empty history/default success.
7. Plan usage read failures are visible with a retry. Numeric usage displays the existing remaining allowance and percentage.
8. Billing changes invalidate effective entitlement reads. Scheduled downgrade wording states that later payment is required rather than promising automatic activation.
9. The owner selected eligible renewal/upgrade while a downgrade is scheduled. The conflicting TypeScript blocker was removed; the live purchase guard already permits this and the live payment application atomically cancels the scheduled change. Rollback-only database regressions checked pending checkout, failed payment, application, repeat application and preserved renewal time. No provider payment was made.

## Remaining scope and decision gates
- Central category-wide owner/branch/customer data management, supported imports/exports and universal deletion requests/approvals are not completed by this batch.
- Business closure needs a documented retention/obligation policy, request and review workflow, provider disconnect semantics and customer-benefit handling. Existing legal holds are not a legal-compliance certification.
- Full file cleanup needs a durable manifest, every relevant bucket, capped-page handling, accurate retries and durable completion tracking. Backup expiry and external erasure must be documented separately; no immediate backup erasure is claimed.
- Central entitlement coverage remains eight numeric limits. Additional discovered commercial resources, storage usage and atomic quota checks are not finished. Count-before-insert guards require concurrency verification.
- Branch usage is inconsistent between entitlement display and enforcement. Changing the lifecycle counting policy requires a deliberate decision, not a frontend-only correction.
- Scheduled-downgrade eligibility is now aligned with the owner's choice: eligible renewal/upgrade is permitted and payment application cancels the pending downgrade. The seven-day renewal window, immediate-downgrade restriction and contract restrictions are unchanged.
- Public/private plan integration, configurable grace/renewal/cancellation policies, trial activation, overages, effective-dated approved overrides, price snapshots, unknown refunds and provider-order concurrency require further work. No arbitrary prices, allowances or retention periods were invented.
- Hostinger migration is conditional in the brief. No infrastructure was moved; this project still uses Lovable Cloud and its existing application stack.

## Verification
- Initial full TypeScript check exited successfully: reported TS2686 in the mobile hook did not reproduce.
- Targeted initial checks: 46 tests passed across deletion handlers/rules, mobile hook, entitlements and billing rules; mocked deletion handlers exercised failures without deleting actual records.
- Baseline read: 24 businesses, 12 CRM customers, 12 stamp cards, 0 balance cards, 1 attendance record, 1 plan payment, 5 locations.
- Independent review found one medium reporting issue: Design Studio files were outside the verified cleanup scope. Fixed by narrowing the flag and wording and explicitly disclosing other unverified files/backups. No second review was requested.
- Owner confirmed keeping current retention protections. No automatic erasure or new retention duration was introduced.
- Final full suite: **168 test files, 1,472 tests passed**. Latest compilation entry reports **build OK**.
- Post-change counts match the baseline: 24 businesses, 12 CRM customers, 12 stamp cards, 0 balance cards, 1 attendance record, 1 plan payment, 5 locations; zero disposable payment-test businesses remain. Count equality is not a complete row-by-row checksum verification.
- Signed-in owner/admin browser flows, actual file erasure and real provider transactions were not exercised. No live deletion or real payment was run, and no migration or publish occurred.

## Second batch (file-158): deletion requests and closure approvals
- Added one request record with database functions for raising, deciding, cancelling and checking completion. No existing table, permission or record was changed; both migrations are additive.
- Owners are stored as one main owner per business plus optional co-owners; owner-removal requests therefore apply to co-owners only, and the main or last owner cannot be put forward.
- Approval never removes a record. Removal still runs through the existing guarded delete screens; a request is completed only when the database shows the record is gone (customer, co-owner), in its recovery period (staff) or in Deleted items / permanently deleted (business). Completion reports state that stored files and backups are not covered.
- Verification: privileged self-undoing database check passed for stranger, staff, owner and admin cases, typed confirmation, duplicates, legal hold, visibility and every completion path; all fixtures rolled back. Rule tests (8) and screen tests (4) pass.
- Not verified: signed-in browser use by owner, staff or admin. Sections 2 to 7 of file-158 are not started.
