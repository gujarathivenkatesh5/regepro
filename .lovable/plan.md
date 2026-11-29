# Vouchers, discounts, marketing and Smart QR repair

## Audit findings

- The attachment is the actual request. The mobile hook already imports its React hooks correctly; the supplied `TS2686: .` text does not identify a reproducible compiler error. Current preview diagnostics report a successful build.
- Existing promotion offers, claims, redemptions, coupons, platform vouchers, discounts, marketing plans, custom pricing deals and promotional credit records already exist. Extend them rather than introducing competing modules.
- Existing redemption logic validates permissions, customer identity, minimum spend, validity, quantities and retry keys, and uses transaction locks. Preserve those protections and test any eligibility extensions in the same change.
- Smart Connect already has archive, soft-delete, restore, retire and permanent-removal operations, a history table and reserved retired identifiers. The problem is incomplete coverage and access, not a completely missing deletion system.
- Owner review QR codes and staff appreciation QR codes use separate existing registries. Owner review-QR deletion currently leaves the printed business review link usable, recovery always activates the record, and purge does not reserve its source code. Repair all three registries through a shared management view without conflating inventory or losing legacy links.
- The live QR overview still includes deleted records in generated totals, per-business counts and most-visited lists. Batch assigned/printed totals also include removed records. These are confirmed separation defects.
- QR soft deletion currently uses `removed_at`, `removed_by`, `removed_mode` and a saved previous status. Restore preserves the previous status. Permanent removal can cascade away QR history and is authorized by the general Smart Connect permission, rather than strictly by Master Admin identity.
- The inspected 17 module tables have row-level security enabled. Policies and foreign keys must be extended only for demonstrated gaps, with server-side authorization on every new action.
- Admin promotion creation currently hardcodes platform scope, while owner creation is single-code/public only. Marketing plans and custom deals are stored but do not yet enforce the requested limits or fulfillment. Manual redemption totals must not be presented as verified collected revenue.
- All 35 existing QR/promotion rule tests pass. This establishes a baseline, not proof that the requested new workflows work.
- Your own account could not be used for signed-in inspection because no matching app account was available. Full UI verification will use an authorized disposable test account where allowed, without altering your access.

## 1. Repair the database and QR separation first

1. Establish consistent lifecycle semantics across the existing Smart Connect, owner review and staff QR registries. Add missing `deleted_at` and `deleted_by` metadata, backfill existing soft deletions, and keep legacy lifecycle fields synchronized during the transition. Use one shared management view, not a second QR inventory; preserve legacy printed identifiers.
2. Separate normal, archived, deleted and retired records in listing queries, dashboard totals, search, pagination, exports, assignment selectors, printing, analytics lists and bulk eligibility. All operational queries exclude deleted records before counting or pagination; the recycle bin explicitly includes only deleted records.
3. Repair live overview and batch aggregates. Keep historical event reporting distinct from operational rankings, and show separate active, inactive, suspended/disabled, archived and deleted counts.
4. Require current tenant/action permission inside each mutation. Owners can manage only their own eligible QR records; Master Admin can manage platform records. Reject reassignment, activation and ordinary editing of deleted records.
5. Preserve configuration, previous status and valid assignments during deletion. Restoration rechecks current business, branch, staff and destination eligibility; do not activate a previously inactive QR or resurrect an unavailable assignment.
   Owner review links carrying a deleted QR source must resolve to unavailable rather than silently falling back to the ordinary review page; ordinary business review links remain unaffected. Reserve deleted owner QR source identifiers as well as Smart Connect identifiers.
6. Make permanent deletion strictly Master Admin-only, require explicit confirmation and a reason, and block linked financial/legal records or retention holds. Preserve required audit/history separately before removing eligible operational records. Keep every identifier permanently reserved, with old printed links resolving to an unavailable page.

**Decision held:** no permanent deletion will be enabled or exercised until the required history-retention period is supplied. Soft deletion, filtering and restoration do not depend on that answer.

## 2. Complete centralized admin and owner controls

- Extend the current admin promotions area into **Vouchers, Discounts & Marketing**, using its existing records for overview, vouchers, coupons, discounts, unified rules, marketing plans, custom deals, credits, campaigns, distribution, redemptions, analytics, reports, incentives and settings.
- Extend the current owner promotion and QR screens rather than adding parallel modules. Apply existing tenant permissions and plan entitlements to creation, editing, distribution, redemption, credits and QR upgrades.
- Add working forms, details, duplication, activation/pause/resume, revocation, soft deletion, restoration, histories, search, date/business/branch/type/status filters, pagination, selection and exports where missing.
- Make the QR actions discoverable in lists and details. Provide individual and bulk deletion/restoration and a dedicated **Deleted QR Codes** section with previous assignment, previous status, actor, date, reason and history.
- Use confirmed mutation results and reload saved records after each operation. Supporting-read failures must never render replacement forms with empty or incomplete data.

## 3. Complete vouchers, coupons and discount enforcement

- Use existing promotion offers as the campaign/template source. Extend existing issued-code/claim records where possible; add child issuance/distribution/event records only when the existing schema cannot represent an individually revocable unique voucher.
- Support individual/bulk unique codes, public/private/customer-specific issuance, branch/staff/product/service restrictions, validity, quantities, per-customer limits, minimum spend, discount caps and terms.
- Extend the current backend discount calculation with reusable policies, assignment scopes, priorities and deterministic conflict/stacking rules. Preserve the separation between business-sale promotions and platform subscription benefits.
- Use authoritative invoice/order/booking items for transaction-linked eligibility and pricing. Keep manual sale entry explicitly labeled and separate from paid checkout. Do not treat cashback, BOGO, wallet credits, bundles, free services or upgrades as interchangeable fixed discounts; implement the matching fulfillment and quantity rules.
- Implement validation and redemption inside a single transaction: lock eligible offer/issued code, check customer and all scopes, calculate the capped discount, enforce remaining quantity, record the sale reference and consume usage atomically. Retries return the same result only for the same authorized request.
- Reversals append audit/ledger evidence and restore eligible quantities atomically; never overwrite settled payment records or erase redemption history.
- Record shared, opened, viewed, claimed, redeemed, expired, cancelled and revoked lifecycle events separately. Copy, WhatsApp and QR sharing must not count as a purchase; opening never redeems a voucher.

## 4. Integrate plans, deals, credits and campaigns

- Extend existing marketing plan assignments with tool/issuance/reach limits, validity, pricing and renewal/upgrade/downgrade/suspension/cancellation history. Enforce limits on the backend.
- Extend existing custom deals with assignment, acceptance, activation, usage and expiry tracking.
- Extend the existing promotional credit ledger with eligible transfers, expiry restrictions, reversals and bulk issuance. Use append-only entries and atomic balance checks; keep marketing/voucher/campaign credits distinguishable from money and AI credits.
- Harden concurrent wallet deductions and coupon reservations so simultaneous requests cannot overspend or exceed quantities; preserve the existing settled-payment pipeline.
- Link existing campaigns to business, branch, audiences, budgets, voucher codes and dynamic QR records. Track only observed share/open/scan/claim/redemption/form events, and label conversion only when supported by a completed transaction.
- Keep WhatsApp/direct-link sharing usable without claiming automated delivery. Other channels use only connected integrations.

## 5. Complete QR destinations and attribution

- Extend the existing destination model for direct Google review, AI review, staff/department review, digital card, landing page, enquiry/feedback forms, vCard/contact, WhatsApp, appointment, product, service, coupon, voucher, campaign and custom URL destinations. NFC uses the same stable resolver where applicable.
- Add owner basic QR registration and permitted Smart QR upgrades using current pricing/checkout records; do not invent fees or force premium features onto basic review QR codes.
- Reuse current business/branch/staff relationships and add validated references only for genuinely missing department, campaign, item, customer, form or voucher assignments.
- Keep the printed URL stable across authorized destination and assignment changes, with complete assignment history.
- Report scans, visits, clicks, submissions, claims and redemptions independently by QR/staff/branch/campaign. Distinguish repeat visitors only where reliably identifiable and collect approximate location only with lawful consent/availability.
- Base staff rankings, targets and incentives on measurable platform events; never label engagement as an attributed Google review without reliable evidence.

## Technical approach

- Preserve TanStack Start routes, existing design components/tokens, complete-read pagination and current permission helpers.
- Use authenticated server functions for management and narrow public functions for QR resolution and customer voucher actions. Never trust browser-supplied ownership, discount totals or billing state.
- Apply additive Lovable Cloud migrations with explicit grants, row-level policies, indexes, tenant validation and history backfills; do not remove customer records or alter managed auth structures.
- Keep the existing QR resolver, promotion rule helpers and transaction functions as the single enforcement points. Record structural decisions in the appropriate existing project rules file.
- Preserve current route metadata; every new content route receives its own title, description and social metadata.

## Verification and completion report

1. Add concrete rule tests for deleted-record exclusion, previous-state restoration, admin-only purge, immutable identifiers, tenant isolation, discount eligibility, stacking, usage limits, plan limits and credit reversals.
2. Test voucher create → assign → owner edit → bulk issue → share → open → claim → validate → redeem → retry → reverse; confirm quantities, references, history and analytics read back after refresh.
3. Test QR register → activate → assign → scan → edit destination → rescan the same printed link → individual/bulk delete → confirm absence from every operational surface → restore → confirm prior state.
4. Test eligible permanent removal only after retention is configured, including rejected linked/held records and permanent identifier non-reuse.
5. Use isolated test fixtures and authorized admin, owner and staff sessions; verify another business cannot read or mutate either operational or deleted records. Remove test grants and disposable records without touching customer data.
6. Verify desktop/mobile layouts, errors, empty states, filters, pagination, exports, QR downloads and persisted state after refresh/re-login.
7. Run affected regressions and inspect preview diagnostics. Provide a completion report covering implemented features, repaired bugs, database/API/permission changes, deletion/redemption evidence and remaining limitations. Physical NFC hardware and unconnected external integrations remain explicitly unverified.