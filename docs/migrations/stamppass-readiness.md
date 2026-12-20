# StampPass native loyalty migration: initial mapping

## Status

The owner supplied StampPass 1.4.2, authorized implementation and reports personally checking the daily snapshot dated **2026-12-19 18:50:51 UTC**. This is owner-reported evidence; no production restore or isolated recovery test was performed. The first native integration is implemented and verified, not the complete loyalty replacement.

Optional points-per-unit/reward-catalogue and prepaid minimum/bonus rules now live on existing programmes. Permission-checked source actions calculate amounts server-side, reuse existing account/points ledgers, append immutable private receipts, reject stale confirmed rules, and replay original results for completed requests. Existing programmes retain their behavior until enabled. No real programme is enabled, no live receipt exists, and all 12 existing stamp cards remain.

Verification: 163 test files / 1,441 tests passed; rollback-only SQL checked points, bonus rounding, reward redemption, duplicate/stale confirmations, immutable receipts and outsider/visitor refusal. The owner browser enabled, saved and reopened prepaid rules in a disposable business; it was removed. Independent review's stale-catalogue finding was fixed and covered by SQL/UI tests. Full TypeScript compilation passed. Nothing was published.

The migration ledger is the `loyalty_migration` section of `.lovable/migrate-external-project/ledger.json`; the original platform migration history is preserved. The source index is `stamppass-source-index.json`: 555 first-party text files indexed by path, hash, methods and schema-table references. Indexing does not mean every file received a complete semantic review. Imported code was not executed, and no PHP dependencies were installed.

## Source capabilities confirmed

The source enum defines **nine**, not eight, card types: stamps, spin-to-win, points, levels, prepaid, membership, visit pack, coupon and challenge. The README's eight-type wording is outdated relative to the enum.

The main loyalty service locks the card, checks an idempotency key, updates the balance, writes a transaction and queues Wallet refresh after commit. Reversals append an opposing transaction and refuse already-reversed or already-spent entries. Source rules include weighted prizes and blank outcomes, intermediate stamp treats, phone-won gifts awaiting staff collection, purchase-based earning, lifetime tier progression and delayed challenge check-ins.

Challenges include rest days, closed weekdays, delayed counting, streak catch-up/reset and finish notices. Campaign/automation sources cover consent, quiet hours, birthdays and inactivity. API documentation includes shop/customer/card operations and integration webhooks.

## Existing architecture to preserve

- Native TypeScript server functions and API routes; no separate PHP or Node server.
- Current authentication, business IDs, CRM customers, staff roles and permission checks.
- Current stamp cards/events, customer points ledger, balance/membership accounts/events, per-sale visit packs/events and customer vouchers/events.
- Existing corrections, holds, reason requirements, immutable histories and request IDs.
- Current centralized Apple/Google Wallet credentials, builders, PassKit routes and synchronization queues.
- Existing full-platform installation and customer Wallet sign-in area.
- Public review pages remain login-free and untouched. Loyalty rewards never depend on positive reviews.

Existing helpers and schema were inspected for initial reuse; this is not certification of full source parity or runtime permission behavior.

## Initial source-to-target map

| Source concept | Target approach | Remaining work |
| --- | --- | --- |
| shops / shop_locations | businesses / branches | Map source fields and source IDs without changing current IDs |
| users / shop_staff | Current authentication and staff permissions | Map roles; do not import source passwords, sessions or PINs |
| card_templates | loyalty_programs | Map validated per-type rules without replacing existing programs |
| customer_passes (stamps) | loyalty_cards | Compare balance/reward representation and preserve existing card codes |
| customer_passes (points/levels/prepaid/membership) | loyalty_accounts plus existing points ledger | Compare minor-unit money, reward catalogue, lifetime thresholds and membership dates |
| customer_passes (visit_pack) | loyalty_visit_packs | Preserve one pack per sale and reconcile platform bounds |
| customer_passes (coupon) | customer_vouchers | Compare offer/value/uses/validity fields |
| spin / challenge / gifts | Extend existing loyalty engine | Design new capabilities with separate access rules where necessary |
| stamp_transactions | Existing type-specific event histories | Map source transactions and retain before/after, reversal links and idempotency |
| push campaigns / automation runs | Existing notifications and jobs | Map consent, quiet hours, audiences and deduplication |
| mobile passes | Current Wallet infrastructure | Add type-specific parity; verify provider configuration and real-device behavior |
| webhooks / API tokens | Native authenticated API routes | Map contract, caller verification, tenant isolation and delivery retries |
| reports / art / card sharing | Existing reports, exports and design tools | Compare dimensions, output formats and customer privacy |
| source SaaS billing/admin | Current platform billing and administration | Reuse rather than replacing unrelated platform features |

## Backup and cutover gate

Ask the owner for the newest UTC timestamp from **More → Database → Manage → Backups** and how recoverability was verified. A claimed backup alone does not verify a restoration. Cloud daily snapshots cover schema/data, not storage files; storage requires separate preservation.

Do not restore production merely to test recovery. A production restore loses writes after the snapshot and reverts the schema as well. An isolated recovery test uses the supported database export in a separate owner-controlled project, with sign-in settings configured there.

Before structural work, document reversible additive steps and a code/schema compatibility rollback. Preserve old routes, identifiers, balances, programs and histories throughout cutover. Do not hard-delete old loyalty tables or substitute a new database.

## Cost and integration considerations

Do not transplant the source's minute-level campaign/heartbeat/queue polling or fifteen-minute challenge job. Evaluate event-driven/lazy settlement and bounded existing jobs first; any required faster schedule needs the owner's decision and a runs-per-day explanation. Existing automation frequency stays unchanged until measured requirements justify changes.

Provider credentials and physical Wallet testing are verification prerequisites, not permission to invent results. No imported secrets are copied into app files. Source demo seeders are not production data.

## Remaining verification

Points purchase/catalogue redemption and prepaid top-up are partially verified in the ledger; all remaining source parity and full functional verification are pending. Required checks include enrollment, earning, redemption, duplicate/concurrent actions, balance reconciliation, gifts/spins/challenges, expiry, reversal/refund behavior, consent, tenant isolation, staff permissions, Wallet updates and old-link compatibility. No claim is made that the original loyalty implementation has been replaced.


## Safe disable / rollback

Disable source rules on a programme to remove source action buttons and refuse new source transactions. Existing ledgers and corrections remain available. Restoring the previous frontend commit leaves existing workflows intact because all additions are optional. Do not drop receipts, source columns or original loyalty structures, and do not attempt to reverse settled balances by reverting code. Previously completed receipts retain their original outcome. The deprecated six-argument source RPC is revoked; the confirmed-rules overload is the only authorized source entry point.

## Remaining scope

Spin-to-win, challenges, gifts, source-equivalent tiers, all card customization, source campaign/automation and API/webhook parity, customer imports, granular roles, all-type Wallet delivery and complete cutover are not implemented by this phase. Existing customer review flows and scheduling remain untouched. Physical Wallet verification requires authorized provider configuration and devices. Full replacement must wait for parity and migration/retention checks, not merely this first feature set.
