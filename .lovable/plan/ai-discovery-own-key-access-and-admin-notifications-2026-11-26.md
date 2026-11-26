# AI discovery, own-key access, and admin notifications

## Existing gaps
- Automatic discovery currently starts from platform-enabled providers and can use just one business key. It does not cover every key-owning business, agency, or enterprise.
- Missing AI-access settings still default to allowing platform-funded AI instead of own-key-only access.
- Model tests correctly record key-specific results, but a failed retest can leave the shared model marked enabled.
- Permission requests are recorded and audited, but do not currently notify the administrators who can decide them.

## Changes
1. **Automatic model discovery:** discover complete model lists when keys are added, tested, or replaced, and refresh them automatically for each authorized key-owning scope. Keep discovered models inactive until a successful generation test. Show clear states for providers that cannot list models or require billing.
2. **Own keys by default:** businesses, agencies, and enterprises use their own keys. Platform-funded usage requires a recorded administrator approval; no missing settings or fallback path can silently grant it. Preserve existing explicit approvals and individual model choices.
3. **Responding models only:** use successful verification for the exact active key and its current version. Failed or empty answers remove that key/model pair from generation eligibility. Keep another tenant’s successful model usable without inheriting its verification.
4. **Admin notifications and requests:** deliver new permission/access requests to eligible administrators, notify requesters of decisions, and connect notifications to the correct request screen. Repair unread counts, refresh, read actions, and notification preferences for these alerts. Preserve private per-user visibility.
5. **Agency and enterprise coverage:** connect their existing organization permissions and AI controls to the same ownership and verification rules; never borrow a member business’s key without explicit authorization.

## Verification
- Add focused tests for own-key defaults, required administrator approval, activation after a real response, complete discovery, and notification recipients.
- Verify owner request submission, eligible administrator notification and decision, requester notification, and model discovery through signed-in screens where accounts are available.
- Run the regression suite and check app diagnostics. Google generation remains dependent on restored billing/quota; provider restrictions cannot be bypassed.

## Technical details
- Reuse the existing AI provider adapters, scoped verification runs, organization authorization, and database-trigger notification system.
- Apply additive database changes with explicit grants and tenant-scoped policies. Enforce access on the server, not only in menus.
- Discovery is read-only; generation tests stay bounded and explicitly initiated, with no retries for unknown or potentially billed outcomes.
- Keep all changes inside the imported repository. The mobile-hook diagnostic is not currently reproduced; the attachment defines the requested work.