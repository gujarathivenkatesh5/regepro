# Independent bulk QR module
- Keep inventory and distribution separate from legacy QR tables; registration creates a new business atomically and never reassigns a claimed QR.
- Store invitation tokens encrypted and compare hashes server-side; Master Admin alone receives share links, while public RPCs return narrow projections.
- Free Basic QR uses a non-AI plan and its public profile ignores subscription expiry; Smart trial activation requires explicit consent and server-side eligibility.
- New branding is centrally loaded only on these new experiences; direct Google QR payloads remain Google URLs rather than platform redirects.