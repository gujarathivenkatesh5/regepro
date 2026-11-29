# Review Writer lifecycle
- A customer request begins only in an explicit click handler; stream effects subscribe to one promise per request so StrictMode cannot start another inference.
- Public generation paths share `generateReviewDraft`; private jobs reserve IDs, stage the completed output, and atomically save one draft/result. Recovery reads never replay inference and ambiguous results stay locked to prevent duplicate billing.
- Result/history identity comes from committed draft IDs, not partial streamed text; session storage holds private request capabilities only, and history is read back from the server.
