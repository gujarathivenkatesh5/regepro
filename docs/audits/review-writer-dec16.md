# Review Writer resilience — December 16, 2026

## Confirmed causes
- The production AI log for request `da2ce968-0805-4eb5-aaff-abba448868c5` recorded a Gemini native HTTP 503, not a client timeout. That job remained unknown, with no saved review or provider answer found. The next request succeeded. A bare 503 does not establish whether generation was accepted or billed.
- Other requests recorded interrupted streams without completion markers. Their partial output must not be committed or replayed.
- Both the stream completion handler and refreshed-page recovery treated unknown as permission to start again and incorrectly said no review arrived. Unknown now retains the pending capability.
- The caller independently calculated the provider recovery hash before `generateText` appended place-name protection/task preferences. The saved key could therefore differ from the actual AI claim. The shared writer now supplies its exact final key before inference.
- Review-specific provider timers could abort slow requests before first byte or after stream silence. Review calls now await completion without these application timers; platform execution limits remain external.

## Changes
- `review-job.ts`: terminal-state rules, shared recovery notice, bounded pre-execution retry delays, all-attempt rejection reconciliation.
- `review-job.server.ts`: all recorded attempts must be explicit refusals before unknown can become failed; success or ambiguity prevents release.
- `ai-providers.server.ts`: typed redacted HTTP rejection with Retry-After; review-only await-completion option.
- `ai.server.ts`: retries capped by existing provider setting and three-attempt maximum, exponential delay/jitter, explicit pre-execution 429 or Gemini high-demand refusal only. Resets provider-start guard only after confirmed rejection. Supplies exact AI claim identity.
- `public-review.server.ts`: saves exact actual claim key before generation; request/business/model/outcome/timing diagnostics without customer content or secrets.
- `ReviewDialog.tsx` and `r.$businessId.tsx`: live and refreshed recovery keep unknown locked, preserve prior drafts, offer Check original request, and do not label an empty unresolved result ready.
- Added/updated tests for locks, retry safety, Retry-After, slow streams, incomplete output and post-protection claim identity. No migration or database function change.

## Verification
- Focused tests: 161 passed, including the existing three phone-detection tests.
- Browser: unknown original request remained locked after refresh with zero generation calls; saved original result appeared after refresh with zero generation calls; one real Gemini draft completed, double-click submitted one request. No review was posted to Google.
- Final full suite: 147 files, 1,234 tests passed after the Gateway timer cleanup.
- The second real request was refreshed during generation. Gemini returned an incomplete stream; it stayed unknown and was not replayed. That real-provider scenario did not produce a completed review.
- Updated the existing Gateway SDK and generated model declarations; removed built-in Gateway timer aborts without changing the selected model or output limits.

## Limits
- Generic 500/502/503, lost connections, timeouts and incomplete streams are deliberately NOT automatically replayed. Missing local output is not proof that the provider did not bill.
- Existing configured/tested fallback routing remains unchanged; no model, key, output cap, prompt wording, language, tone or SEO option changed.
- Real provider errors are not artificially injected into production. Error and slow-stream behavior use mock transport tests.
- No new scheduled monitoring/alerts or durable external executor was added. Production Worker termination remains unverified; local preview disconnect recovery does not guarantee execution after production termination.
- Historical unknown jobs with incorrectly stored keys cannot be safely reconstructed from current settings and are not auto-unlocked.

## Final observations
- New request `7cab3859-15ac-4209-80f3-d019d5f2ce3f` correctly stored an existing exact provider claim key; Gemini failed with an incomplete stream in 1,484 ms, no committed draft and no successful provider call. It remained unknown rather than being automatically resent.
- First browser generation `6d96e9bd-3aea-47b4-ba02-e9f1bbcabd72`: one successful provider call and one committed draft; no Google publication. Its key preceded the identity repair.
- Tests used clearly labeled verification input. These two test requests are retained as unposted drafts/job history, not customer feedback.
