# Plan: Complete Business ID and AI Repairs

## Findings
- The mobile hook already imports the React functions it uses; the supplied diagnostic does not identify a reproducible hook error.
- Business IDs are currently six characters. Several admin filters still discard letters or require six numeric digits.
- Both “Test all & assign” actions stop at 30 candidates and skip previously verified models. Business assignment also relies on shared model results instead of proving that each model works with that business’s key.
- Route replacement ignores save errors and resets existing fallback policies. Provider denials intentionally stop generation; bypassing the denial is not a safe fix.
- Current focused regression checks passed: 53 tests.

## 1. Ten-character business IDs throughout the application
- Generate new uppercase, ten-character alphanumeric business IDs for admin creation and business signup.
- Update business-ID validation, entry fields, filters, reports, links and error messages consistently, without changing unrelated identifiers such as staff codes, organization IDs or verification codes.
- Preserve existing six-character IDs, records and QR links. Do not renumber existing primary keys or break customer bookmarks.

## 2. Complete and trustworthy model testing
- Repair the existing admin and business actions rather than add duplicate buttons.
- Process the full eligible model list in bounded, resumable batches; test each eligible model once per run, including previously verified models.
- Record model results against the actual provider/key scope so another business’s successful test cannot certify this business’s key.
- Show progress, passed/failed/skipped totals and recovery details; keep verified working models first and failed or unavailable models last.
- Do not retry generation with an unknown outcome or continue automated testing after a provider-access denial.

## 3. Applicable task assignment and AI recovery
- Assign only approved, successfully tested models that the business is allowed to use and that support the task’s required capability.
- Use the working eligible model pool across supported tasks, with distinct eligible backups when available; do not claim unsupported models are usable.
- Save assignments safely and report failures. Preserve existing own-key requirements and fallback settings rather than silently enabling platform backup.
- Trace denial and unavailable states through key testing, model discovery, activation, circuit state and task routes; correct confirmed application defects and provide safe, actionable reasons.
- Keep existing model choices, prompt wording, permissions and no-duplicate-billing safeguards unless a repair specifically requires a change.

## 4. Verification and credential handling
- Run the full regression suite and inspect app diagnostics; fix confirmed errors found within this request’s ID and AI scope.
- Verify admin and business model testing, saved task assignments and a real AI generation through signed-in screens; check affected public links on desktop and mobile.
- The Gemini key in the attachment has been exposed. Request a replacement through the secure secret form after approval, then test it server-side without printing or committing it. Do not claim Google access is restored unless a live request succeeds.
- Report any remaining account/provider restrictions or missing credentials explicitly.

## Technical details
- Keep all changes inside the imported repository and retain the existing TanStack Start/Lovable Cloud architecture.
- Introduce shared business-ID validation rules and concrete tests for ten-character IDs and legacy compatibility; update database constraints and both ID generators through the migration tool.
- Reuse the existing scoped AI job and encrypted-key infrastructure where applicable; persist progress without storing raw keys.
- Add scoped model-verification and assignment regression tests, including more than 30 models, failed saves, tenant boundaries and preserved fallback policies.
- Check affected content-route metadata, update architecture rules and commit the completed repairs in one implementation pass.
