# Review Writer lifecycle
- A customer request begins only in an explicit click handler; stream effects subscribe to one promise per request so StrictMode cannot start another inference.
- Public generation paths share `generateReviewDraft`; private jobs reserve IDs, stage the completed output, and atomically save one draft/result. Recovery reads never replay inference and ambiguous results stay locked to prevent duplicate billing.
- Result/history identity comes from committed draft IDs, not partial streamed text; session storage holds private request capabilities only, and history is read back from the server.
- Committed stream completion displays immediately; only interrupted delivery polls recovery. A synchronous streaming guard prevents double-click recovery from racing a new explicit generation; recorded explicit provider rejections may unlock a fresh customer request, never timeouts.
- An explicit provider refusal before any text (busy/rate-limit/4xx) passes the same request to the next allowed writer in the business's plan; timeouts and unclear outcomes never fall back, so only one review is ever written.
- Live text is revealed smoothly from what actually streamed and continues from that point once the saved result arrives; reduced-motion users see it at once.

- Unknown outcomes retain their private pending capability on live delivery and refresh; only confirmed failed or committed results unlock another request. Bounded retries apply solely to explicit pre-execution refusals.
- Opening or reloading the page is silent: one read-only status check of a pending request, no writer window, spinner or polling; a still-unsettled request is checked when the customer next taps Write.
- A request whose every recorded writer call ended with an error (not a timeout) is closed as failed on the next status read, and a request the server never recorded is released after three empty reads, so the customer is not left waiting for a review that cannot arrive.
