# Smart Connect complete repair

## Confirmed findings
- The reported mobile-hook error is stale: the hook already imports React hooks correctly. All 672 existing tests pass.
- QR activation, batch lists, NFC chips, orders, histories, and audit logs contain fixed read limits. Search, exports, printing, and bulk selection can consequently omit saved records.
- Several panels hide read failures behind empty lists or endless loading; assignment forms can open before their supporting business/branch/staff/page lists finish loading.
- QR print sheets open their window after asynchronous image generation, making popup blocking likely. Bulk printing can omit selected codes outside the displayed list.
- Stock history uses stale product data after a movement. NFC registration can partially succeed without a clear completed-count report.
- Your signed-in account currently has no Smart Connect administrator access. The access restriction worked correctly and will not be bypassed or changed for your account.

## Repair in one pass
1. **Complete reads and reliable states:** remove silent record ceilings using the project's complete-read helper and stable ordering; add visible failure/retry states throughout all seven tabs. Keep supporting forms unavailable until their required reads succeed.
2. **QR batches and activation:** make filtering, selection, exports, and printing agree on the same complete records; clear stale selections on filter changes; use bounded bulk requests with confirmed result counts. Preserve permanent identifiers and lifecycle safeguards.
3. **Printing and settings:** open the print window directly from the click, then fill it safely; report empty selections and rendering failures. Keep printed links on the public website, preserve NFC versus QR attribution, and confirm settings saves actually affect the singleton row.
4. **NFC:** make registration results explicit when a multi-chip operation partially succeeds, prevent accidental duplicate resubmission, and show fresh chip/log states before encoding decisions. Keep write/readback/lock checks and distinguish physical success from a failed record save.
5. **Products, stock, and orders:** refresh stock values and movement history after saves, use safe numeric validation, prevent overlapping updates, and restore saved values when an update fails. Keep prices, order totals, and stock enforcement in the database.
6. **Permissions and public destinations:** compare live database functions, table grants, and policies with the existing permission model. Repair only demonstrated mismatches, preserving tenant boundaries, immutable codes, retirement history, and public narrow resolution.
7. **Known issues:** resolve reproducible test, page, and validation failures discovered during this audit. Do not add the outstanding reseller programme or claim provider billing/hardware issues can be fixed in code.

## Verification
- Add focused tests for repaired selection, numeric validation, bulk results, and NFC recording rules alongside the existing Smart Connect tests; run the full regression suite.
- Exercise all tabs on desktop and mobile using an authorized disposable test account, if available; verify unauthorized access remains refused.
- Create disposable QR/NFC/product/order fixtures to check generate → assign → activate → public resolution, archive/restore, stock movement, order updates, CSV, and print rendering; remove fixtures and temporary grants afterward.
- Confirm public destinations and QR/NFC attribution through real UI flows. Physical NFC writing/readback/locking remains unverified without a real chip and compatible device.
- Check current preview diagnostics and save the completed changes inside this repository.

## Technical approach
Reuse the current TanStack routes, existing design components/tokens, complete-read pagination, database RPCs, and RLS permissions. Use authenticated server functions only where privileged scoped reads are necessary; load privileged clients only after the caller's permission is verified. Add a migration only for a confirmed database defect, with explicit grants and regression coverage. Do not alter generated integration files.