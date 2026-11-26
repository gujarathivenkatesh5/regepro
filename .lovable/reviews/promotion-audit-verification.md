# Promotion audit verification

## Completed
- Repaired action-specific server permissions, inactive staff-role checks, tenant authorization, redemption/reversal authorization, retry handling, validation, and complete-read reporting.
- Added independent owner/staff promotion navigation and manual sale redemption with history and reversal.
- Repaired public offer availability and business-name reads without widening private business-table access.
- Verified browser read-back: admin offer creation, pause/resume; owner offer creation; anonymous customer claim at 390 × 844; owner ₹1,000 sale with 10% discount resulting in ₹100 discount and ₹900 final amount; reversal shown in history.
- Verified a temporary view-only admin cannot create or update offers, privately list another business's promotions, directly redeem, or directly reverse a redemption.
- No browser runtime errors during the successful promotion walkthrough. Screenshots reviewed for customer, owner, and admin screens.
- Full regression suite: 610 tests passed across 69 files. Latest preview diagnostics are green; the reported mobile-hook React error was not reproduced.

## Coverage limits
- The complete project was inventoried and public routes sampled; this is not exhaustive behavioral verification of every application workflow.
- Real requesting-user admin access was unavailable; controlled temporary accounts were used instead.
- Manual sale redemption is not an automatic paid-checkout discount. Existing payment and legacy voucher workflows remain unchanged.
- Customer contact is supplied by the claimant, not OTP-verified. No real payments, refunds, provider credentials, or physical NFC operations were exercised.
- Cleanup removes disposable offers/business and temporary role assignments, while retaining security/audit evidence.