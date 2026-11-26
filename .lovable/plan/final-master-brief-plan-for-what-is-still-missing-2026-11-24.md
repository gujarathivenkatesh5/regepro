# Final master brief — plan for what is still missing

The app already has most of what the brief asks for: admin AI hub, business AI keys, Razorpay checkout and webhook, quotes with print-to-PDF, appointments, queues, hotel stays, plan limits for staff and AI, View-As, the admin email, and light/dark themes. This plan covers only the real gaps found by comparing the brief with the code. Everything is built in one go, with no pauses between parts.

## 1. AI: business key first, admin key only as backup
- When a business has a working key, it is always used first. "Optional" and "preferred" stop being two settings that do the same thing.
- New admin switch: **Platform backup on/off**, with a chosen backup provider and model. When it is off, businesses without their own key get a clear message instead of a silent switch to the admin key.
- Every request records whether the backup was used and why (no key, key off, key failed, limit reached, rate-limited).
- **Real model test:** a "Test model" button sends one tiny request to that model. It saves the result (Available / Tested OK / Failed / Unsupported), the time, and the exact error. A model only counts as working after it passes this test.
- No double charges: each action gets a request ID, so repeating the same action reuses the result. Saving usage figures can no longer trigger a second AI call. Failed built-in AI calls are now logged too.
- Overview for both admin and owner: success and failure rates, a 30-day trend chart, totals by provider, model and feature, own-key vs backup usage, and recent errors. The owner sees the same layout, but only for their own business.

## 2. Razorpay
- Remove the old "not connected yet" wording once a payment connection exists. Otherwise show the real status.
- Each webhook event is recorded once and duplicates are ignored. The order is still re-checked with Razorpay before anything is marked paid.
- New admin Payments monitor: connection status, test or live mode, transactions, failed payments, refunds, and webhook events.
- Admins can make full or partial refunds, with a check that stops the same payment being refunded twice.
- Needs your Razorpay connection; I'll open the connect card. I can't make a real test payment without it.

## 3. Quotes
- The other copy's "price list" is not a list of fixed prices. It fills in item prices from the business's own menu, services, packages and products. I'll bring over that same picker, adding products, units and tax. No prices are invented.
- Quote lines keep their unit and the product they came from. Discounts can be an amount or a percentage.
- Shareable customer link (`/q/<code>`): the customer can view, accept or decline. Every status change is recorded, and quotes past their expiry date are marked expired automatically.
- "Convert to invoice": turns an accepted quote into an invoice, linked back to the quote.

## 4. Restaurant booking capacity
- New venue settings: total guest capacity, guest limit for each time slot, maximum guests per booking, buffer time, blocked periods, and special-day hours or closures.
- Bookings take a guest count. The database locks the time slot while it checks capacity, so two people booking at the same moment cannot overbook it.
- Cancelling frees the seats. Customers get a cancel link.
- A manager can override the limit only by ticking a box and giving a reason, and the override is recorded.
- Also fixes the current appointment double-booking risk.

## 5. Plans, custom plans and limits
- Plans move into one place in the database: monthly and yearly price, free trial days, active or archived, and limits for staff, AI, bookings, quotes and storage. Any limit can be set to unlimited.
- New admin Plans screen: create, edit, copy, archive and switch plans on or off. The pricing page and checkout read prices from it.
- Custom plan for one business: its own price, billing period, end date, limits and features. Admin can extend, renew, cancel or switch back to a standard plan. Every change is kept in the subscription history.
- One place works out each business's access, in this order: security blocks → admin overrides (which can expire) → custom plan → standard plan → defaults. Every feature check on the server uses it.
- Feature switches are now enforced by the server for key modules (AI hub, bookings, quotes, CRM, landing pages, integrations), not just hidden from the menu.
- The staff limit also applies when staff are re-activated. Lowering a limit never deletes existing staff.
- Owner "Plan & usage" page: what's used and what's allowed for every limit, plus any override and when it ends.

## 6. Admin business page
- One page per business showing its details, status, plan or custom plan, overrides, feature access, usage, payments, staff, activity, and a View-As button.

## 7. Checks
- New automated checks for: the AI key order and backup reasons, capacity and override rules, quote totals and conversion, the order access is decided in, and plan price maths. The full test set plus browser checks of the new screens.

## Blockers
- Razorpay connection, for live payment testing.
- Real AI provider keys, for real model tests.

## Technical details
- Migrations: `ai_platform_fallback` settings plus fallback columns on `ai_request_logs`; model test columns (`test_status`, `test_error`); `ai_idempotency`; `razorpay_webhook_events`, `payment_refunds`; quotation `share_token`, `quote_events`, invoice `quotation_id`, line `unit`/`product_id` in the sanitizer; `venue_capacity`, `slot_capacity`, `booking_blocks`, `booking_special_days`, `appointments.guests` and override columns, an advisory-lock trigger; `plans` columns (prices, trial, status, features, booking/quotation/storage limits), `custom_plans`, `business_overrides` (expires_at), `subscription_history`; `business_entitlements(bid)` and `has_feature(bid, key)` security-definer functions; staff trigger on update.
- Pure rules plus tests: `src/lib/ai-features.ts` (order, reasons), `src/lib/capacity-rules.ts`, `src/lib/quote-rules.ts`, `src/lib/entitlements.ts`.
