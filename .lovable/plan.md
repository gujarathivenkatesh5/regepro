# Vouchers, discounts, marketing and Smart QR repair

## Audit findings

- The mobile hook already imports React hooks correctly; the supplied error is not reproducible. Preview diagnostics show a successful build.
- Existing promotion, coupon, voucher, discount, plan, deal and credit records provide reusable functionality across separate screens.
- The newer redemption function already authenticates, validates eligibility and retry keys, and locks transactions. Its current UI records manually entered sales, not independently verified checkout revenue.
- Smart Connect already supports archive, soft-delete, restore, retire, bulk actions, history and reserved identifiers. Primary activation lists exclude deleted records, but overview totals, top-code/per-business lists, batch assigned/printed totals and NFC views still include them.
- Smart Connect uses removal metadata and saves previous status. Permanent removal can destroy detailed history and accepts the general Smart Connect permission rather than strictly Master Admin identity.
- Owner review QR and staff appreciation QR use separate registries. Owner review-QR deletion leaves the printed business review link usable; recovery always activates the QR; permanent deletion does not reserve its source code.
- Admin promotion creation hardcodes platform scope; owner creation is single-code/public only. Marketing plans and custom deals are stored but lack requested quota and fulfillment workflows. Share/open/view attribution is missing from the offer flow.
- All 35 existing QR/promotion tests pass. New workflows remain unverified; your account had no matching app login for inspection.

## 1. Repair database and QR separation first

1. Establish consistent lifecycle semantics across existing Smart Connect, owner review and staff QR registries. Add missing `deleted_at`/`deleted_by` metadata, backfill soft deletions and synchronize legacy lifecycle fields. Aggregate management without introducing a second inventory or changing printed identifiers.
2. Exclude deleted records in operational queries before pagination/counting: lists, search, dashboards, exports, selectors, printing, assignments, analytics and bulk eligibility. The dedicated recycle bin includes only deleted records. Keep archived and retired records distinct.
3. Repair overview/batch aggregates; show separate active, inactive, suspended/disabled, archived and deleted counts. Separate historical event reports from operational rankings.
4. Enforce current tenant and action permissions inside every mutation. Reject ordinary editing, activation and reassignment of deleted records; owners manage only their own eligible records.
5. Preserve configuration, previous status, history and assignments. Restoration rechecks business/branch/staff/destination eligibility and never activates a previously inactive QR or restores an unavailable assignment.
6. Deleted owner review links must resolve to unavailable instead of falling back to the business review page; ordinary business review links remain unaffected. Keep all deleted source identifiers reserved.
7. Make permanent deletion Master Admin-only with explicit confirmation/reason, retention checks and financial/legal dependency checks. Preserve required history/audit before eligible removal. Old printed codes remain unavailable and cannot be reused.

**Held decision:** permanent deletion is not enabled or tested until you supply the required history-retention period. Soft deletion, filtering and restoration can proceed independently.

## 2. Complete admin and owner controls

- Extend existing admin panels into **Vouchers, Discounts & Marketing**: overview, vouchers, coupons, discounts, unified rules, marketing plans, custom deals, business credits, campaigns, distribution, redemptions, analytics, reports, incentives and settings. Reuse their existing records.
- Extend owner promotion/QR screens with creation, permitted editing, targeting, bulk issuance, sharing, redemption and reports, respecting tenant permissions and plan limits.
- Complete missing forms, details, duplication, status changes, pause/resume, revocation, soft deletion, restoration and histories. Add business/branch/type/status/date filters, search, pagination, bulk selection and exports.
- Provide prominent QR Actions/Delete controls in lists/details, bulk deletion/restoration, and **Deleted QR Codes** with previous assignment/status, deletion actor/date/reason and history.
- Refresh confirmed saves; supporting-read failures must not render empty replacement forms.

## 3. Complete voucher, coupon and discount enforcement

- Keep existing promotion offers as the campaign/template source. Extend existing issuance/claim records; add child code/distribution/event records only where needed for individually revocable unique vouchers.
- Support individual/bulk codes, public/private/customer targeting, branch/staff/product/service eligibility, validity, quantity, per-customer limits, minimum spend, caps and terms.
- Extend the backend calculation with reusable discount policies, scope assignments, priorities and deterministic stacking/conflict rules. Preserve the distinction between business-sale offers and platform subscription benefits.
- Use authoritative invoice/order/booking items for transaction-linked eligibility and totals. Keep manual sale entry explicitly labeled and separate from paid checkout. Implement real fulfillment for cashback, BOGO, wallet credits, bundles, free services and upgrades rather than treating all as fixed discounts.
- Validate and redeem atomically: lock offer/code, check all eligibility, calculate capped discount, record the sale reference and consume quantity. Retry replay requires the same authorized request. Prevent duplicate consumption and concurrent overuse.
- Reverse eligible redemptions atomically with audit/ledger evidence and restored quantities; never overwrite settled payments or erase transaction history.
- Track shared/opened/viewed/claimed/redeemed/expired/cancelled/revoked separately. WhatsApp, copy-link/code and QR sharing record actual events; opening never redeems or proves purchase.

## 4. Integrate plans, deals, credits and campaigns

- Extend marketing plans/assignments with typed tool, campaign, voucher, coupon, QR and reach limits; validity/pricing; renewal, upgrade, downgrade, suspension and cancellation history. Enforce quotas on the backend.
- Extend custom deals with assignment, acceptance, activation, fulfillment, usage and expiry tracking.
- Extend the existing immutable promotional ledger with eligible transfers, bulk issuance, expiry/restrictions and reversals. Distinguish marketing/voucher/campaign credits from monetary and AI credits. Use atomic balance checks.
- Harden concurrent wallet deductions and coupon reservations without changing settled-payment history.
- Connect existing campaigns to businesses, branches, audiences, budgets, vouchers and QR records. Derive reports from observed events; call something a conversion only when supported by a completed transaction.
- Do not claim automated delivery; external channels require connected integrations.

## 5. Complete QR destinations and attribution

- Extend the existing destination model for direct Google review, AI review, staff/department review, digital card, landing page, enquiry/feedback, vCard/contact, WhatsApp, appointment, product, service, coupon, voucher, campaign and custom URL. NFC uses stable resolver links where applicable.
- Add owner basic QR registration and permitted Smart QR upgrades through existing pricing/checkout records. Do not invent fees or force premium features onto basic review codes.
- Reuse business/branch/staff relationships; add validated references only for missing department, campaign, item, customer, form, voucher, manager or role assignments.
- Preserve printed URLs and assignment history after authorized edits.
- Report scans, visits, clicks, submissions, claims and redemptions independently by QR, staff, branch and campaign. Identify repeat visitors only when reliable; approximate location requires availability and lawful consent.
- Base staff targets/rankings/incentives on measurable events. Never claim attributed Google reviews without reliable evidence; reuse payroll fields for approved payouts.

## Technical approach

- Preserve TanStack routes, existing design tokens/components, pagination and permission helpers. New content routes receive individual title/description/social metadata.
- Use authenticated server functions for management and narrow public functions for QR resolution/customer voucher actions. Browser ownership, totals and billing state are never authoritative.
- Use additive Lovable Cloud migrations with grants, policies, indexes and backfills; preserve customer data and managed auth.
- Reuse existing QR resolvers, promotion rule helpers, ledgers and transaction functions as enforcement points. Record structural decisions in the appropriate project rules file.

## Verification and completion report

1. Add concrete tests for deleted exclusion, previous-state restoration, admin-only purge, identifier non-reuse, tenant isolation, eligibility, stacking, quantities, quotas and reversals.
2. Exercise voucher create → assign → owner edit → bulk issue → share → open → claim → validate → redeem → retry → reverse. Confirm quantity, references, history and analytics after refresh.
3. Exercise QR register → activate → assign → scan → edit destination → rescan the same link → individual/bulk delete → verify absence from every operational surface → restore previous state.
4. Test eligible permanent removal only after retention is configured; reject held/linked records and identifier reuse.
5. Use authorized disposable admin/owner/staff fixtures; verify cross-business reads/writes are refused, including deleted records. Remove test grants/fixtures without touching customer data.
6. Verify desktop/mobile, failure/empty states, search, pagination, exports, downloads and refresh/re-login persistence.
7. Run regressions and diagnostics. Report features, fixes, database/API/permissions, deletion/redemption evidence and limitations. Physical NFC and unconnected integrations remain unverified.
