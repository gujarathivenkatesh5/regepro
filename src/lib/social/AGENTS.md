# Owner OAuth boundaries
- Reuse integration_credentials for encrypted app settings and business grants; reserved oauth_app_ and owner_oauth_ records are server-only so generic credential reveals cannot expose customer tokens.
- Bind each single-use OAuth session to the initiating user, business, provider and application revision; exchange codes only in the authenticated opener so callback popups require no app session.
- Never use the legacy shared Google connection for business actions; Google Business Profile calls go only through `owner-google.server.ts` (the business's own grant + owner-selected location, renewed under a lease), so one business's token can never act for another.
- Provider adapters request only implemented scopes and return narrow asset projections; publishing, inbox and metrics remain unavailable until their adapters and approvals are implemented.
