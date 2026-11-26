# Platform audit before reseller work (Nov 2026)

## Checked
- Code checks (TypeScript): clean. Automated tests: 633/633 pass. Preview build: OK.
- Every public page opened on desktop and phone size (home, pricing, features, about, FAQ, contact, legal pages, blog, industries, products, India pages, sitemap, sign-in, review page, offer page, smart QR, staff QR, landing page): all load, no page errors, no sideways scrolling on phone. Wrong links show proper "not found" pages.
- Signed-in screens (admin, owner, agency/organization, affiliate) redirect to sign-in correctly; they were reviewed in code, not clicked through live.

## Bugs found and fixed
1. Affiliate payouts could be recorded twice for the same commissions if two payouts were recorded at once. Now locked; second attempt is refused. (Verified in a rolled-back database test: 1 payout of ₹35, second refused.)
2. A referral the admin rejected could still earn the affiliate a commission when that business later paid. Now rejected/reversed referrals never earn, and rejecting a referral cancels its unpaid commissions (paid ones untouched). (Verified in a rolled-back test.)
3. Recovery Center archive / delete / restore said "done" even if saving failed. Now shows the real error (32 saves).
4. Same silent-failure problem fixed for: refund status and refunded total, starting a plan payment, account suspend/ban status, admin owner-password reset.

## Architecture (no duplicates found that conflict)
- Business = the paying customer. Agency/Enterprise = an organization that manages linked businesses with owner consent. Affiliates = separate earning identity (referral codes, commissions, payouts).
- Admin roles: main admin role + platform admin role sets, combined (either grants access). Business roles: owners/managers + custom staff roles. Organization roles: organization members with client scope. Overlapping names, separate scopes.

## Reseller readiness
| Capability | Status |
|---|---|
| White-label branding | Partial — organization name/colour/logo used on client approvals only; no full rebranded app |
| Reseller client management | Works — agencies link, request and manage client businesses |
| Reseller-specific plans | Partial — plans have agency fields but agencies can't buy a plan online |
| Wholesale pricing | Partial — custom deals exist but aren't applied at checkout and can't target an agency |
| Commission tracking | Works (after fixes above) |
| Payout management | Partial — payouts are recorded; money is sent outside the app |
| Custom domains | Missing |
| Reseller analytics | Partial — client ratings/feedback counts; no reseller revenue or margin reports |

## Not done
- Signed-in screens not clicked through live; lint not run (slow on this project).
