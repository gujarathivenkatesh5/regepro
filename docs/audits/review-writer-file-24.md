# Review Writer repair audit — 2026-11-29

## Rule
A customer's explicit click creates at most one AI generation, one committed draft, and an immediately visible saved result. Opening, refreshing or changing options never generates. Interrupted connections recover the original job instead of replaying it. Drafts remain distinct from published reviews.

## Places read and outcome
- Customer `/r/$businessId`, `ReviewWriter`, `ReviewOptions`, `ReviewDialog`: click-only writer, synchronous submission guard, shared stream promise across effect cleanup, prior review preserved. Saved-ID history updates immediately and reads back private request capabilities on refresh.
- Public review-stream route and legacy `generateReview` function: now share `generateReviewDraft`; database claim precedes inference; removed similarity-triggered second inference. Browser disconnect no longer aborts the server's provider request.
- `review_generation_jobs`, `claim_review_generation`, `finish_review_generation`, `review_drafts`: private service-role-only jobs, request uniqueness, one active visitor/business, atomic draft/result commit and duplicate protection. Existing drafts untouched.
- Recovery function: private unguessable request ID plus business scope; reads saved record, or finishes persistence of already-staged/AI-idempotency output; never invokes a model. Unknown outcomes stay locked.
- Owner `DraftsTab` and `OverviewTab`: business-filtered complete pagination; automatic five-second read refresh. No subscription deduplication is needed: whole queries replace results.
- Shared AI router and provider adapters: preserved configured models, caps and timeouts. Customer review calls now single-attempt once inference starts. Configured providers retain their existing setup; no key/model changes.
- Owner replies: `ResponsesTab`, authenticated streaming route, `generateReviewReply`, `review-reply.server`: explicit clicks, owner permission checks, immediate state/history refresh. Added synchronous double-click guard and throw on failed history insertion rather than report success. Reply-specific durable recovery is not implemented by this customer-draft change.
- Scheduled automation `ai_reply`: distinct owner-configured automation, not the customer Review Writer; existing queue request IDs and unanswered-status guard read. No automation settings or settled replies changed.
- Customer polishing (`ReviewDialog` -> `refineReviewDraft`): separate explicit action with existing rate limit; not a saved new customer generation job. No automatic request on option change.
- Leaf route metadata for changed content route and index inspected; titles, descriptions, Open Graph and Twitter metadata already present. New recovery function is not a content page.
- `use-mobile.tsx` read: no reported TS2686 defect. Actual request came from file-24.

## Observed production-like verification
Real Apple Dental Care customer requests, default configured routing, desktop and 390×844 phone:
- Opening, refresh, rating/input changes: zero generation POSTs.
- Two immediate clicks: one generation POST.
- Result visible without refresh; exact clipboard match; history visible immediately.
- History recovered from saved database results after refresh; no new generation.
- Phone refresh while generating: original result recovered; one generation POST across refresh; no page errors or horizontal overflow.
- Database verification: each of four exercised requests succeeded with exactly one provider log and one saved draft.
- Focused regression tests passed; latest preview build OK.

## Not fully certified
- Actual provider timeout, reverse-proxy timeout and complete Worker termination were not injected. Lost browser connection recovery passed; a remotely unknown result cannot be fetched if the provider offers no result lookup. Those jobs deliberately stay locked rather than replay an ambiguous/billed call.
- No external durable executor is configured; disconnect independence was observed in local preview, not proven after production Worker termination.
- Gemini/OpenAI/Groq/custom provider switching was not exercised with generation. Provider configs were not changed to force tests.
- No authorized owner browser walkthrough of reply writing or dashboard counts; their code was read, not called end-to-end.
- Database insert failure was handled in implementation but not injected in live production data.
- Completed-request HTTP replay passed: returned the existing saved review; provider-call and draft counts both remained one.
- Provider inventory read: external OpenAI/Groq have no active keys; Gemini has saved/tested keys but its provider is inactive for platform routing. Live verification used the unchanged built-in route, not provider switching.
