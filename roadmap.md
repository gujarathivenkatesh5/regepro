# Roadmap

## Current request: reported mobile-hook error and finish remaining work (file-160)
- [x] Read attachment: finish all remaining carefully. Preserve live data and the existing no-publish rule.
- [x] Mobile hook now imports the React hooks directly; no global React reference or viewport behavior change.
- [x] Compilation after the hook edit is build OK; full regression suite passed: 171 files / 1,488 tests, including mobile breakpoint, resize and listener-cleanup checks.
- [ ] Remaining platform work below is still open, not completed by this hook repair. Structural changes wait on verified recovery evidence; external Wallet/provider delivery waits on real credentials/devices.
- [x] Owner supplied isolated test BID BIZ-9R5L2HQG, resolved to V42KDDKRBU (Review Genie Pro, active, Setup completed). Authorized browser checks: registered owner opened Roles and Staff and was refused Admin; no page errors in owner check. Admin session opened Admin and test-business Roles/Staff; signed-out visitor redirected to Auth with no role controls. No actions submitted or business records changed.
- [ ] Manager/staff browser checks wait on owner-specified test emails; this business has no staff records with linked accounts. Asked separately for manager and staff emails; do not invent accounts or grant roles without authorization.
- [ ] Admin/signed-out combined check reported recoverable React rendering/hydration errors despite passing access assertions; not a clean overall browser pass. Owner-only check passed cleanly. Root cause remains unconfirmed; diagnostics under /tmp/browser/test-business-permissions.
- [x] Previously started deep security scan completed and its full findings were read: 17 warnings, not a clean result.
- [ ] Validate scan warnings before changes: self-awarded appreciation/referral/promo credits; three read-only Wallet sync paths; revoked organization/approval access; plan-gated customer reads; public AI guidance/appreciation; public replies; affiliate invitation URLs; owner website audit; metered place lookup; admin invitation emails. Some findings describe intentional manager powers or login-free public features; do not remove those without checking requirements. Database fixes remain recovery-gated.
- Basic, database and dependency scan results contain no findings; this does not supersede the 17 deep warnings or certify all workflows.

## Current request: complete platform audit and verification (file-159)
- [x] Read the new Parts 2–7 brief; preserve existing systems and live records. TypeScript passes; reported TS2686 does not reproduce.
- [x] Basic security scan returned no findings; live baseline is 24 businesses and 12 customers.
- [x] Deep permission/security scan completed: 17 warnings read; validation and any justified fixes remain open under file-160.
- [x] Repaired shared product/staff pickers with complete-read pagination, stable ordering and surfaced read failures. Historical staff names remain available, retired staff stay out of current choices. Deletion-request pages fill through smaller API caps and staff choices no longer stop at 500. All 171 test files / 1,488 tests passed; latest platform compilation check is build OK.
- [x] Browser: requester's authorized session opened My businesses; Admin correctly refused this non-admin account. Signed-out public review for A3NE7NSEJY opened at phone width without horizontal overflow or page errors. No data or review was submitted. Admin/owner/co-owner/manager/staff action workflows remain unverified; this session does not have admin access and no isolated multi-role environment was created.
- [ ] Parts 2–7 remain incomplete: comprehensive six-role/two-business permission matrix; whole-schema/function/storage audit; all-module workflows; location/QR coverage; full loyalty/referral and real device Wallet verification; atomic quotas/payment/refund reconciliation; Design Studio, imports/exports and backups.
- Rules: preserve production rows, public reviews remain login-free, no new automatic erasure or publication. Existing owner-reported backup is not an agent-verified restore.
- No schema, storage, payment or credential changes in this batch. Whole-platform completion and real Wallet/device/provider checks are not claimed; deep scan will report separately.

## Current request: complete remaining data management and subscription repair (file-158, continues file-157)
- [x] Reported mobile-hook error: full TypeScript check passed again; TS2686 not reproduced. Every file is covered by that check.
- [x] 1. Deletion requests and closure approvals: tracked requests for a customer record, a staff member, a co-owner's access or closing the business account; typed confirmation, reason, one open request per record, legal-hold block, last-owner/main-owner protection; business owner/manager decides customer and staff requests, main admin decides co-owner and closure requests; approval removes nothing; completion is recorded only when the database confirms the record is gone or in Deleted items; history on each request plus audit log. Owner section "Data & deletion requests" (Settings), main admin list in Data Management. Self-undoing database check passed (src/test/sql/deletion-requests.sql, run with privileged SQL); rule and screen tests added. Not opened in a browser as a signed-in owner, staff member or admin (no test sign-ins available).
- [ ] 1b. Not built: customers asking for their own data to be removed from the customer Wallet; a one-click "approve and remove" (removal stays in the existing delete screens); email/bell notice to the requester when decided (admin gets a notice for closure/co-owner requests only).
- [ ] 2. Complete file cleanup (every bucket and reference, orphan detection, retry, cleanup history): not started. Design Studio and other files remain outside verified cleanup.
- [ ] 3. Category-wide imports/exports with preview, mapping, duplicate detection and background processing: not started.
- [ ] 4. Atomic plan limits across all modules, resets, override expiry, reconciliation: not started.
- [ ] 5. Configurable plan policies (grace, renewal, cancellation, effective dates): not started. Rule kept: only a verified renewal/upgrade payment cancels a pending downgrade.
- [ ] 6. Payment reconciliation reports, refunds, duplicate-webhook checks: not started. No payment simulated.
- [ ] 7. Signed-in browser tests as Master Admin / owner / branch manager / staff: need authorised test sign-ins from the owner.
- Rules: no publishing without approval, no destructive production operations, no invented retention periods, additive database changes only.

## Current request: universal data management, deletion and subscription completion (file-157; owner answered "all by care")
- [x] Reported mobile-hook error: current hook imports React; full TypeScript check passed without reproducing TS2686.
- [x] Audit existing data-management/recovery, legal holds, dependency checks, loyalty protection, plan catalogue, overrides, usage and billing paths; reuse these systems, no duplicate modules.
- [x] First safeguards: deletion verification fails closed, failed file removals are not counted as erased, incomplete staff-file inventory blocks deletion, missing dependency/hold reads disable confirmation, deletion-history/retention read errors are visible. No live deletion exercised.
- [x] Usage display: visible read failure and retry, remaining allowance/percentage; refresh after billing changes; scheduled downgrade wording no longer promises automatic activation.
- [x] Verification: 168 files / 1,472 tests passed, latest build OK; independent review's cleanup-scope finding fixed; live baseline counts unchanged, zero disposable payment-test businesses remain. Signed-in owner/admin browser flows and actual file erasure/provider payments not exercised. Audit saved in docs/audits/data-management-and-plans-dec20.md.
- [ ] Complete universal request/approval and business-closure workflows, category-wide data management/export/import, resumable file cleanup including Design Studio, retention propagation and granular branch permissions. Retention durations, legally required record classes and external-erasure requirements need owner-confirmed policy; no compliance certification claimed.
- [x] Owner chose eligible renewal/upgrade while a downgrade is scheduled, cancelling it only after verified payment. Retention protections stay as they are; no new automatic erasure. Removed the conflicting purchase blocker; the live purchase guard already allows this, and live payment application already resolves the scheduled change atomically. Rollback-only database check passed for checkout, failure, application, repeat application and preserved renewal time. No external payment sent.
- [ ] Complete entitlement catalogue/atomic limits and reconcile branch usage with enforcement. Existing counting and price policies stay unchanged.
- [ ] Configurable plan policies, effective-dated/approved overrides, automatic transitions, refund reconciliation and provider-order concurrency verification remain outside this first repair batch. No provider payment or refund was executed.
- Rules: preserve all data, IDs, histories, permissions, balances and connections; never silently delete on expiry/downgrade/cancellation; no publishing or infrastructure migration without explicit approval.

## Current request: attendance upgrade with live QR + remaining loyalty permissions (file-156)
- [x] Independent review follow-up: terminal-only staff can open Team attendance without loading team records; branch terminal changes check both existing and target locations; unchanged archived locations no longer block rename/on-off. Attendance UI tests and rollback-only branch-access checks retained. No publishing.
- [x] Audit: one attendance system exists (attendance records, corrections, shifts, leave requests, button check-in/out with location flags, owner Attendance tab, staff My work). No breaks, holidays, overtime or terminals existed. Nothing duplicated.
- [x] Live attendance QR: terminals per business/location (add, rename, location, on/off, archive/restore, renew link), login-free display screen with a code that changes every 15 seconds (countdown, clock, connection status, self-recovery), staff "Scan attendance QR" on My work using the existing camera scanner. Codes are signed and checked only in the database, nothing is stored per code; many staff per code; one check-in and one check-out per person; refusals logged and rate-limited. New staff right "Manage attendance QR terminals". Self-undoing database check passed; display opened in a browser (code changed, offline error, recovery, wrong link). Staff camera scan not done on a real phone.
- [ ] Attendance still to build: breaks (paid/unpaid), state "on break", overnight and rotating shifts, overtime/early-leave rules, holidays and weekly offs, leave balances, manual entry by managers, dashboard counters/filters/paging, reports and Excel export, notifications, more attendance staff rights, optional "QR only" setting, Master Admin attendance overview, single Attendance menu with ten sections.
- [ ] Remaining loyalty permissions from the same file (edit holder, hold/release, hold history, issue/edit/revoke vouchers, programme settings, reports/export, referral reports, permission history): not started.
- Not published. Printed/copied display links point to the live site, so they work on a TV only after publishing; "Open display" works in the preview.

## Current request: complete loyalty, referral and permission system (file-155, owner answered "all by care")
- [x] 1. Staff loyalty permissions: seven separate rights (see, add card holders, add stamps/points, redeem, sell packs/load balances, correct/undo/refund, friend referrals) plus full loyalty control; every loyalty action and read rule checks them in the database; owners assign them in People -> Roles; loyalty screens show only the buttons a person may use. Self-undoing database check passed (stamp-only staff, changed role, switched-off role, another shop, signed-out visitor); 12 stamp cards unchanged, no existing role had loyalty rights. Not opened in a browser as a staff member (no staff sign-in available).
- [ ] 1b. Still full-control only: editing a holder's details, hold/release, wallet unlink, issuing personal vouchers, programme settings. No separate "export/reports" right yet (exports read the same records as viewing).
- [ ] 2. Referral programmes: reward types, qualifying purchase, limits, expiry, approve/reject waiting referrals, analytics/export.
- [ ] 3. Spin-to-win and challenges (source card types not yet present), gifts, source-equivalent tiers.
- [ ] 4. One loyalty navigation (no duplicate menus), dashboards, transactions, imports/exports, analytics.
- [ ] 5. Permission management screen extras (groups, history, staff activity), Master Admin oversight, role-by-role verification and feature-by-feature completion report.
- Rules: nothing published until verified; existing balances, history, IDs, wallet references and login-free public pages preserved; additive database changes only.

## Current request: StampPass native loyalty migration (file-153 / file-154)
- [x] Rechecked reported use-mobile TS2686: full TypeScript check passed; no hook change needed.
- [x] Inspected archive safety and indexed 555 first-party text files; recorded 19 migration capability groups. Indexing is not a complete semantic audit.
- [x] Initial mapping to existing stamp cards, points/accounts, memberships, visit packs, vouchers, corrections, customer records and centralized Wallet infrastructure; source has nine card types, including spin-to-win and challenges.
- [x] Owner reports personally checking the daily backup dated 2026-12-19 18:50:51 UTC and authorizes native integration. No production restore performed; storage preservation and isolated recovery are not agent-verified. Preserve all existing IDs, histories and balances.
- [x] First native integration: optional points-per-currency purchase rules + reward catalogue and prepaid minimum/bonus rules on existing programmes, calculated actions through current ledger, immutable private receipts, repeat-safe/stale-rule protection. SQL regressions rolled back; owner settings saved/reopened in browser; disposable UI business removed. Full suite 163 files / 1,441 tests passed. No real programme enabled, 12 stamp cards retained, no source receipts left.
- [ ] Complete remaining source rules/schema/API/role mapping and native functionality: spin-to-win, challenges, gifts, tiers, campaigns, imports, customization and granular staff roles. First integration is not a full replacement. Retain existing business IDs, card codes, balances, history and public links.
- [ ] Verify tenant isolation, concurrent/repeated transactions, refunds/reversals, expiry, campaigns and all customer/owner/staff flows; Wallet delivery needs authorized provider/device checks. No publishing without explicit approval.

## Current request: complete platform brief (file-146, owner answered "everything")
- [x] Future image uploads: shared bounded compression for Setup/QR activation logos, staff photos and Design Studio; preserved existing URLs/files/data. Real browser encoding verified byte/dimension limits and unreadable-file rejection.
- [x] Queue Board: targeted query, hidden-tab pause, shared request deduplication, active/idle/error cadence, manual refresh and stale-data notice. Signed-out browser manual-refresh check passed. Owner Overview/Drafts now use 30-second visible refresh with manual retry and failed-export guards.
- [ ] Database performance: verified missing global date and service/team ordering indexes; production structural changes blocked: owner confirmed "No backup yet"; require a recoverable backup before any structural modification. Preserve automation frequency until measured workload justifies a change.
- [ ] Customer loyalty, owner corrections, granular staff access, notifications, privacy/recovery and sponsored campaigns: extend existing engines; verification and any required structural changes wait on the backup prerequisite. External SMS/WhatsApp/push and physical Wallet delivery wait on authorized provider credentials/devices.
- [ ] Installability/offline: standalone manifest, existing icons, truthful browser prompt/instructions and generated guarded offline fallback added; browser preview/manifest checks and isolated actual-worker offline/private-cache checks passed. Published/physical installation verification waits on explicit publishing authorization/device tests. Nearby discovery and new customer relationships wait on backup-gated data design.
- [x] External migration readiness checkpoint: docs/operations/platform-readiness.md inventories current catalog counts, privileged auth triggers, services, schedules, storage prerequisites, ordering and rollback; no independent target, live migration or provider replacement.
- [ ] Full role-by-role/module verification remains backup/provider-gated for new workflows. Full suite 159 files / 1,421 tests passed; phase report saved in docs/operations/platform-readiness.md; no publishing without explicit authorization.
- [x] Owner chose solid reference cards: Overview plus shared statistics/section cards use solid theme surfaces; controls and data preserved. Owner browser verification blocked: requester has no accessible businesses; no permission changes made.

## Current request: whole-platform finishing brief (file-142)
- [x] Audit of owner control over card holders, loyalty and referrals. Visit packs (sell, use, undo, refund), balance/membership cards (credit, redeem, adjust, reverse, details, revoke, restore) and personal vouchers (issue, cancel, undo) were already owner-run. The gap was stamp cards: hold/release, wallet unlink and detail edits existed only for Master Admin, the owner list had no search, history or export, owners could not add a card holder, and friend referrals were read-only.
- [x] Stamp-card holders: search, status and programme filter, paging with total, export of all matches, add at the counter, card window with history, edit name/mobile, put on hold / release (own holds only), remove from wallet account, correct stamps/rewards. Friend referrals: decline, undo decline, reverse reward (bonus stamps taken back from both cards). Checked with self-undoing database tests (all assertions passed; live data unchanged: 12 cards, 1 referral) and unit tests. Not opened in a browser as a signed-in owner.
- [ ] Not built from file-142: card holders are not hard-deleted or merged; the CRM customer record is not changed when a card's name/mobile is edited; referral campaigns beyond "bonus stamps for sharing" (other reward types, qualifying purchase, per-campaign expiry); separate staff permissions for enrol / stamp / redeem / correct / reports (one loyalty permission today); manual "approve now" for a waiting referral.
- [ ] Not done from file-142: the app-wide audit of the other ~40 modules, the seven-role permission test matrix and the Master Admin screen-by-screen pass. Each needs its own round.

## Current request: owner control system (file-140, owner answered "all in order")
- [x] Part A — deleting or archiving a location or service area now removes its own QR codes in the same database step from every screen (cause: the location was only marked deleted and its QR rows were never touched). Restore brings them back; 5 leftover QR codes of one business repaired, 24 history events kept. Checked with a self-undoing database test (src/test/sql/location-delete-qr.sql); not opened in a browser.
- [ ] Open point: the brief says "permanently delete" these QR codes; they currently follow the saved 90-day recovery rule and are then permanently deleted. Smart QR / NFC codes linked to a deleted branch were not changed.
- [x] Part A — inheritance: service area can sit under a parent location; every location/service area sets each review platform and each social link (Facebook, Instagram, YouTube, X, LinkedIn, WhatsApp) as own / switched off / inherited, through one shared rule (`resolveInherited` + the public locations read); any listed review platform can be added for one location; optional default social link per business shown first; customer review page shows the chosen location's social links. Unit tests + self-undoing database test passed; owner screens and customer page not opened in a browser (no test owner sign-in this round).
- [ ] Part A left: business-level Setup still shows all its social fields and review platforms (nothing removed; "default review link" is the existing default marker in Review platforms); Pinterest and custom social links per location; opening hours, website and staff per location; Business Card page and landing pages still show business-level social links only.
- [ ] Part B — loyalty and referrals: stamp-card holder and referral control done under file-142 above; campaign settings and staff permission split remain. Stock-take done: stamp cards, visit packs, balance/membership cards (points, prepaid, cashback, tiers as card types), personal vouchers, owner corrections, programme lifecycle and wallet passes already exist and are owner-run. Gaps found: referrals are only "friend bonus stamps" on a stamp card (no campaign settings such as qualifying purchase, validity, per-customer cap, other reward types; no referral dashboard, top referrers, or owner correction of a referral); staff have a single loyalty permission (`loyalty.manage`) instead of separate ones for enrol / stamp / redeem / correct / reports.
- [ ] Part C — self-service correction centre: one owner screen for failed operations with retry / resync / reverse, plus wallet error inspection and escalation report.
- [ ] Part D — notification settings, unified dashboard summaries, report filters.

## Current request: locations + QR code system (file-139, owner answered "Full attachment")
- [x] Independent review follow-up: replaced QR history no longer consumes the live marketing-plan allowance; active and switched-off codes still count. Setup-team staff identity is retained on direct QR requests and review steps, including earlier events in the same session. Rollback-only database regressions passed; no test records remain. All businesses have BIDs, so the review-destination redirect concern does not apply to current data.
- [x] One Main Business QR and one QR per customer-visible location/service area, created automatically and never duplicated; staff, location-linked and custom QR codes; permanent `/qr/<code>` links; replace, switch off, PNG/SVG/print PDF and multi-QR sheet. Checked signed in as a test owner (10 checks).
- [x] Scanning: location and service-area QR choose their own location, Main QR asks; switched-off, replaced, unknown and unavailable-location codes stop with a message. Checked on a phone-sized screen.
- [x] Locations inside Business Setup (same records as the dashboard); platform switched off per location; optional Google Place ID per location.
- [x] Tracking and reports per QR, type, location and staff for owners; platform totals and diagnostics for Master Admin. 29 access checks passed.
- [ ] Not opened in a browser: the Locations section inside Business Setup, the Master Admin QR panel (its data was read directly), the QR & card poster with the new main link.
- [ ] Not built: logo/colour/frame styling inside the new QR window (existing poster and Design Studio do this); operating hours per location; campaign link on custom QR; QR link requests for unknown codes are not logged; private feedback still does not store the location; Google Place IDs are not verified with Google.
- [ ] Existing businesses get their Main and location QR codes when the owner next opens Locations & Service Areas (24 businesses have none yet).
- [ ] Not published: printed QR codes use the public website address, so new `/qr/` codes only work for customers after publishing.

## Current request: Locations & Service Areas (file-138)
- [x] Existing branches extended into locations (10 types incl. service area, online, event, custom), with display name, address parts, coverage, dates, default, customer visibility; service areas/online don't use the plan's branch allowance.
- [x] Owner section "Locations & Service Areas": stats, add/edit, activate, show/hide, default, reorder, search/filter/sort, delete (history kept), per-location review links with custom / inherited / not configured, "Not listed" switch. Checked signed in as a test owner.
- [x] Customer review page: location question after rating (hidden with none, automatic with one, searchable with many, service areas grouped, optional "Not listed"); links follow the chosen location. Checked on a phone-sized screen.
- [x] Chosen location stored on the draft and every tracking event; location report for owners and Master Admin; deleted location keeps history. Tenant isolation checked (16 access checks).
- [ ] AI wording with a chosen location was not seen live: the test business had no AI writer access. Prompt content is unit-tested and the server accepted and recorded the location.
- [ ] Not built: private feedback does not store the location; the standalone "choose a platform" page and staff appreciation page list every visible location's link with its name instead of asking the location first; review QR codes cannot pre-select a location; owner-defined extra attributes per location.
- [ ] Not published: waits for explicit owner go-ahead.

## Current request: universal review tracking (file-137)
- [x] Existing growth_events now records repeat-safe per-session/destination lifecycle events; generation/job triggers record actual starts, completion and failure. Historical acceptance/open flags preserved separately, never inferred copies/submissions.
- [x] Customer selection, copy, open-attempt, return, instructions and explicit customer-reported submission wired for all configured platforms. Direct public links share the same events and pending return recovery; reload never opens the writer or starts inference.
- [x] Owner overview/drafts/growth and destination counters use universal tracking; Master Admin Jobs & Health has global platform/business aggregates and paginated event history. Counts use SQL aggregates, owner/global authorization enforced in the database.
- [x] Browser: Google/Facebook/Justdial/Zomato/Swiggy/custom synthetic-review flows and direct links; return/reload, repeat deduplication, owner drafts/counters and Master Admin. Wrong token/business/destination and unauthorized global/other-business/anonymous reports refused. Full suite 152 files / 1338 tests passed, plus three retained direct-return tests; compilation passed. Independent review's three findings fixed and checked. Temporary business/data and admin grant removed.
- [ ] External publication verification is not claimed: external destinations were intercepted during tests, no real reviews submitted. Live platform publication requires each business's legitimate supported integration.
- [ ] Not published: waits for explicit owner go-ahead.

## Current request: adopt the reference design across the app (file-133/134/135, owner answered "all")
- [x] Shared look: exact reference dark colours for the default theme, Inter + JetBrains Mono, inset/raised surface and second-accent tokens, "tile" button; every screen picks these up. Other palettes, light mode and personal colours still work.
- [x] Customer loyalty card (/stamp-card/<code>) and join page (/join/<id>) rebuilt to the reference layout with real data; checked on a 390px screen in dark and light, no sideways scroll, copy-code and form validation work.
- [ ] Owner dashboard rebuilt to the reference layout (sticky business bar, quick actions, KPI cards, review inbox, QR performance, promotions, leaderboard, loyalty activity, bottom phone navigation) — not started; it currently only has the new colours and fonts.
- [ ] Customer review page (/r/<id>) rebuilt to the fourth reference layout — not started.
- [x] Other customer cards (visit pack, personal voucher, balance/membership card, customer wallet) and the owner's card previews use the same card layout. Not opened in a browser: no visit pack, voucher or balance card exists in the data yet, and the wallet needs a customer sign-in.
- [ ] Screen-by-screen pass of owner modules and Master Admin for spacing, tables and phone layouts — not started; signed-in screens were not opened in a browser this turn.
- [ ] Not published: the owner asked for no publishing without explicit go-ahead.

## Current request: cloud cost and background jobs (file-130, part 1 of 3)
- [x] Audit of all 8 jobs; schedules reduced as the owner's table asked: wallet pass updates every 15 min → daily, Google review sync every 30 min → daily, AI model refresh hourly → weekly (Sunday), automations hourly → every 6 hours; the four daily database jobs now run in one window (02:23–02:39 UTC). About 196 scheduled starts a day → about 10.
- [x] One shared runner for the four app jobs: records each run, refuses overlapping starts, honours a Master Admin pause switch; Master Admin → Jobs & Health lists all 8 jobs with Run now and Pause/Resume for the four app jobs. Checked by calling each job as the scheduler does (done / already running / paused). The screen itself was not opened in a browser (no admin login available).
- [ ] Not possible from the app: reading or changing the real schedule (the platform blocks it), so "schedule configuration" and pausing the four database jobs stay with Lovable's Jobs page / chat.
- [ ] Not done: database size change (documented sizes start at Tiny; current size not confirmed), credit-per-job tracking (the app has no access to billing figures), screens that refresh every 5–30 s while open were left as they are.
- [ ] Found, not fixed: the AI model refresh reported 20 providers checked, 20 errors and took 47 s when run from the test environment; not yet checked on the published site.
- [ ] Remaining parts of file-130: full UI/UX redesign; expanded owner control over loyalty and referrals.

## Current request: backup, offline fallback and failover (file-129)
- [x] Outage detection that ignores ordinary refusals (sign-in, permission, validation, limits), with a site-wide "not saved to the cloud" notice, spaced reconnect checks and automatic refresh on recovery.
- [x] On-device pending queue (per person and business, one key per action, removed only after cloud confirmation, credentials refused) with tests. Not yet connected to any counter action.
- [x] Outage is detected on every screen (backend calls, failed page loads, saves), and sign-in / change-password say "service unavailable" instead of "wrong password" during an outage.
- [ ] Found, not fixed: during the outage the public review page (/r/<id>) takes about a minute to answer before showing an error, on the published site too. The data reads fail within seconds; the cause of the wait is not identified.
- [ ] Not covered: a screen that saves only through a server call and handles its own error shows that call's message; the notice then appears at the next read or page load, not instantly.
- [ ] Connect counter actions (stamps first) to the pending queue and add the sync history: needs the hosted database running to confirm each action is repeat-safe and to add tables. Waits on Cloud credits.
- [ ] Automatic off-site backup copies with retention, verification and failure alerts: owner chose their own cloud storage (S3 / R2 / Backblaze). Waits on its access keys (bucket, region/endpoint, key ID, secret) and on the database running.
- [ ] Standby PostgreSQL database, failover and failback: owner answered "No, skip it for now" — not being built.
- [ ] Master Admin "Database Health & Recovery" screen and the 12 recovery scenarios: after the items above.

## Current request: Google sign-in failure (file-128)
- [x] Reproduce the managed Google handoff; identify the paused Lovable Cloud backend and exhausted Cloud credits as the current sign-in outage.
- [x] Add shared safe OAuth error messages, callback-error handling, saved-session confirmation and duplicate-click guards on both `/auth` and `/wallet`.
- [x] Verify cancellation, callback refresh, sensitive-detail redaction and wallet behavior in the browser; the production Google button reaches Google's real sign-in page.
- [ ] After Cloud credits are available and the backend is resumed, verify new/existing Google account sign-in, production/preview callbacks, session persistence and logout. This cannot be certified while auth is paused.

## Current request: Review Writer recovery (file-127)
- [x] Repair unresolved-request handling on live and refreshed customer pages.
- [x] Remove premature review-provider timers; add bounded retries only for confirmed pre-execution refusals.
- [x] Verify focused tests, browser recovery and one real customer generation; document remaining external-provider limits.
- [ ] Full production termination/reliability certification and new automated alerts remain unverified; Gemini incomplete streams and historical unknown outcomes cannot safely be replayed.

## Current request: file-119 — navigation and loyalty management
- [x] Expose registered admin modules plus Growth, AI and API subsections; preserve deep links and verify all 31 admin sections, refresh and phone navigation.
- [x] Add audited owner stamp/points corrections and balance/membership cards; preserve history and reuse existing visit-pack/voucher corrections.
- [x] Add customer Google Wallet links for balance/membership cards, owner synchronization status/retry and bounded queue handling.
- [x] Verify owner balance correction, overspend refusal, use, cancellation/restoration, stamp correction and signed-out customer-card privacy; remove temporary grants and pause test programmes.
- [ ] Real-device Wallet saves and Apple support for additional types wait on Apple Developer credentials and authorized phone testing; Google publishing approval remains external.
- [ ] Broader brief remains: complete specialized wizards/Design Studio, all-type customer-wallet aggregation, campaigns/consent, import/merge, multi-location and near-location reminders. These are not completed by this change.

## Brief "Unified Voucher & Loyalty Wallet" (file-117 / file-118)
- [x] Personal (customer-specific) vouchers: own private code + link /my-voucher/<code>, issue from a shop voucher or typed offer, use once at the counter (double-tap safe, min order), owner undo-a-use and cancel with reason, full history, Google Wallet pass with instant push + retry queue, Master Admin pass counts
- [x] Points, gift/prepaid, membership tiers, reward credits, cashback and custom balance cards: issue/use/correct/details/cancel/restore, immutable history and Google Wallet save links (real-device saves unverified)
- [x] Stamp-card owner corrections (remove an extra stamp) without Master Admin
- [ ] Apple Wallet for visit packs and vouchers — waits on Apple Developer details

## Brief file-107 (8-type card wizard + customer campaigns + consent)
- [x] Loyalty screen → "Create a loyalty card": all 8 card types with icon, explanation and example; Stamp Card opens a 5-step wizard (name & reward, rules, share with a friend, look & terms, review) with live card preview, defaults (10 stamps, 60 min apart, no expiry), per-step checks against platform limits, autosaved drafts with Continue/Delete, Skip on optional steps, Publish and activate → join link + QR; Points Card points to the existing points programme
- [x] Visit Pack (file-108): wizard (name & service, visits/price/validity/visits per use, look, review), sell at counter (agreed price, customer matched by mobile), use visits (double-tap safe), undo a visit once with reason, refund with amount ≤ paid and reason, sell another pack (renew), pause/resume sales, sold packs list + stats, customer private page /visit-pack/<code> with QR, visits left, expiry, history
- [ ] Wizards + ledgers for prepaid balance, membership, coupon, gift and rewards cards
- [ ] Visit packs in Apple/Google Wallet, the customer wallet, Customer Wallet Management and Master Admin limits/Loyalty Centre
- [ ] Assign existing customers / invite / restricted enrolment at publish; pause, cancel, reissue and reports per programme
- [ ] Customer marketing consent per channel (email/SMS/WhatsApp/push) with history, unsubscribe links and suppression — must come before campaigns
- [ ] Campaigns: templates, audiences, offers, message variables, scheduling, frequency limits, automations, analytics, Master Admin campaign controls (SMS/WhatsApp wait on provider accounts)

## Brief file-106 (full Apple Wallet & Google Wallet integration)
- [x] Stamp cards: signed Apple .pkpass (Store Card) + PassKit web service (register/unregister/changed serials/latest pass); Google Wallet LoyaltyObject via signed Save link + REST updates; update queue (trigger on stamps/rewards/name/hold), counter pushes instantly, 15-min job; hold = Google INACTIVE + "On hold" on Apple; Master Admin → Apple & Google Wallet status/test screen
- [ ] Waits on owner: Apple Developer account (Team ID, Pass Type ID .p12, WWDR) and Google Wallet issuer + service account, added as secrets; then a real-device test
- [ ] Apple push (APNs) for instant lock-screen updates — needs HTTP/2 push service; iPhones refresh on open/pull until then
- [ ] Other 7 card types (points, prepaid, membership, visit pack, coupon, gift, rewards) — those cards don't exist yet; location relevance, per-business pass designs, revocation controls in admin

## Brief file-105 (add all Fourth Visit features: 8 card types, wallet, admin wallet management, simple owner menu, counter QR, campaigns, import/merge, reports)
- [x] Master Admin → Customer Wallet Management: search stamp cards across businesses (name, mobile, card code, business), status filters, page CSV export (masked mobiles), card detail with full history (opening is logged), put on hold / release, correct stamps and rewards (reason, no double-apply, never below zero), remove from a wallet; new admin permissions "View customer wallets" / "Manage customer wallets"; held cards refused at the counter and get no friend bonuses; customers see "on hold" but never the admin reason
- [ ] Wallet Management for points, prepaid, memberships, visit packs and coupons (those card types aren't built yet); reversing a single history entry
- [ ] Remaining brief sections: other 7 card types + card wizard, simplified owner menu, rotating counter QR / Counter Station, multi-location loyalty, automated campaigns, nearby reminders, import/export/merge, loyalty reports, Apple/Google Wallet (waits on accounts)

## Brief file-103 (simple Fourth Visit-style interface, Master Admin wallets/referrals/wallet management, universal loyalty)
- [x] Master Admin → Referral Settings: platform on/off, most bonus stamps for sharer and friend, most friends per customer per 30 days and ever, invitation validity days; per-business switch-off / lower monthly limit; enforced on owner save, friend join and counter bonus; customer pages show the capped offer; analytics (joined, rewarded, waiting, rejected by reason, expired, bonus stamps, conversion, per business)
- [ ] Master Admin → Digital Wallets (Apple/Google credentials, validation, status) — waits on Apple Developer / Google Wallet issuer accounts to test
- [x] Master Admin → Customer Wallet Management (file-105)
- [ ] Simplified owner navigation and 8-step card creation wizard with live preview and 8 card-type picker
- [ ] Points, prepaid, memberships, visit packs and coupons inside the customer wallet
- [ ] Automated campaigns, nearby reminders, rotating counter QR codes
- [ ] Customer table with profile/history, import/export, merge duplicates

## Brief file-102 (customer wallet, Apple/Google Wallet, share with a friend, universal loyalty)
- [x] Customer web wallet `/wallet`: sign in by email link, Google or Lovable; add cards by code or "Save to my wallet"; QR, progress, rewards, history; one wallet per card
- [x] Share with a friend on stamp cards: share code/link/QR, WhatsApp/SMS/email/copy/native share; bonuses for both on the friend's first counter stamp; same-number, monthly cap, 90-day expiry; owner settings + invites list
- [ ] Mobile OTP sign-in for the wallet (waits on an SMS provider account)
- [ ] Master Admin → Digital Wallets settings (Apple/Google credential inputs, validation, status) — waits on Apple Developer / Google Wallet issuer accounts to test
- [x] Master Admin referral configuration + analytics (file-103)
- [ ] Customer Wallet Management screen
- [ ] Points, prepaid wallet, memberships, visit packs and coupons inside the customer wallet
- [ ] Universal loyalty brief: spin-to-win, campaigns, win-back/birthday automation, nearby reminders, rotating counter QR, multi-location loyalty


## Brief file-101 (Master Admin audit: loyalty limits, overrides, registry audit, clickable metrics)
- [x] Loyalty Defaults & Limits (stamp cards on/off, points on/off, programmes per business, stamps per card, shortest wait, stamps at once, points per entry), enforced by the database; stricter-only business overrides with reason and end date; change history.
- [x] Automatic check that every Master Admin menu item opens a screen (alongside the existing check that every owner section and module is registered).
- [ ] Still open: reward catalogue / wallet / games / campaign / Apple & Google Wallet limits (those features aren't built yet), clickable dashboard numbers, a dedicated Module & Feature Audit page with history, regrouped admin navigation.

## Brief file-100 (Master Admin control centre + loyalty ecosystem)
- [x] Master Admin "Loyalty Centre": platform totals and per-business counts for stamp cards and points, period filter, search, CSV; totals only, no customer details.
- [ ] Still open: loyalty plan limits/defaults set by Master Admin, automated module-to-admin consistency check, admin dashboard drill-downs, and the loyalty items listed under file-99.

## Brief file-99 (universal loyalty, wallet & retention ecosystem)
- [x] Digital stamp cards: programmes (stamps needed, reward, waiting time, colour), public join link + QR, customer phone card with QR and code, counter find/scan with camera, add stamps, use reward, members list; linked to existing customers by mobile.
- [ ] Apple Wallet / Google Wallet passes: wait on the owner's Apple Developer pass certificate and Google Wallet issuer account.
- [ ] Still open from the brief: spin-to-win and games, prepaid wallet and visit packs, segments and retention automations, WhatsApp/SMS campaigns, AI loyalty insights, nearby alerts, POS sync, Master Admin loyalty centre and plan limits, multilingual card pages.

## Brief file-77 (SVG icons everywhere + universal Digital Shop)
- [x] Emoji icons replaced with SVG on every screen that showed them (business categories in setup/admin/QR templates, services on review page, business card, checklist, setup); every one of the 50 categories has its own icon; automatic source check added.
- [x] Digital Shop on the existing shop: products, services and digital products; picture links only (no uploads, https, up to 8, broken links show an icon); sale price, "from" and "price on request"; service duration; tags; featured; enquiry-only shops; WhatsApp enquiry; search, type/category filters, sorting; item detail page with gallery, share and related items; shop name/description/cover/SEO settings.
- [ ] Master Admin: Digital Shop plan limits (listings, categories, picture links) and usage per business; icon picker on category/service admin screens (an SVG library screen already exists).
- [ ] Shop: nested shop categories with icons, variants with own prices, online payment, enquiries saved into CRM leads, sitemap entries for shop pages.

## Brief file-74 (subscription plans duplicates & delete; complete Master Admin module system)
- [x] Duplicate plans: same name/type/currency/business blocked by the database (archived excluded); Copy now opens the editor with a free "(copy N)" name instead of instantly creating a record; double-click guarded; edits update the existing row only.
- [x] Permanent Delete for Master Admin (type-the-name confirm, usage shown, blocked with reasons + Archive instead when linked to subscriptions/payments/history/deals/groups/coupons/discounts); Archived plans view with Restore and Delete; Possible duplicates review list; archive/restore/delete audit-logged.
- [x] Part 2 / brief file-76: one Modules & Features registry (91 sections), Master Admin screen with counts, filters, platform switches, plan control, warnings and change history; owner and staff menus follow it; automatic registration + test.
- [ ] Still open from file-76: add-on management tied to modules, per-module usage statistics, feature-specific settings pages per module, server-side blocking inside each module (today the menu/screen is hidden; data stays protected by business access).

## Brief file-73 (WhatsApp numbers, ambassadors & field sales, landing pages & store) — user chose "make all"
- [x] WhatsApp fields store phone numbers only (Business setup, QR registration, QR webpage edit, QR lead edit; database check on businesses + QR leads); buttons, review page, card contact file and QR webpage generate the chat link from the number. 2 businesses with saved group/channel links are listed for Master Admin review (not changed).
- [ ] Master Admin screen for the WhatsApp review list (database list exists; no screen yet).
- [ ] Student ambassador / field sales system run by Master Admin: applications, reps, territories, leads, visits, follow-ups, conversions, commissions, payouts, reports.
- [ ] Landing pages & online store upgrade: image links, products/variants, orders, checkout incl. WhatsApp ordering, stock, coupons, themes, SEO.

## Worldwide location autofetch brief (file-67/68)
- [x] One shared location lookup used by free QR registration and the owner Business profile; results now include ISO country/region codes and the IANA time zone; repeated lookups cached.
- [x] Business profile: search once to fill address, city, district, state, country and postal code; map with movable pin (click/drag re-fills fields); coordinates, time zone with live UTC offset, today's sunrise/sunset; nothing saved until Save; empty results never wipe typed fields.
- [x] Business setup "Location" and Register business "City / area" now use the same search (register also saves country/state/postal/coordinates/time zone once picked).
- [ ] Still free-text: CRM/leads, bulk QR distribution leads/targeting, shoots, staff addresses, landing enquiry forms (one form at a time, each needs its own columns checked).
- [ ] Panchanga (tithi, nakshatra, yoga, karana, Rahu Kalam etc.): needs an accurate moon-position calculation; not started, never AI-guessed.
- [ ] Admin geocoding controls (provider priority, usage, failed lookups) and location change history.

## Owner-owned integrations brief (file-62)
- [x] Audited existing credential vault, owner/API screens, Google profile reads/edits/performance, review sync/replies, admin linking and scheduled sync. Shared Google calls are blocked centrally, admin assignment is disabled and customer review links/history are unchanged.
- [x] Reused encrypted integration_credentials for developer applications and business grants; server-only vault policies, single-use user/business/provider/app-revision-bound state and encrypted PKCE verifier added in 0157.
- [x] Added direct consent/code exchange and authorized account discovery for Facebook Pages, YouTube and Pinterest; business-scoped selection, refresh leases/rotation, and explicit local disconnect (provider grant revocation is not implemented).
- [x] Added existing API Center developer-application tab and owner connected-accounts tab; renamed existing module to Integrations & Social Media without changing its saved navigation key. Ten provider statuses reflect real setup/adapter availability, never shared credentials or fabricated connections.
- [x] Twenty-three mobile/OAuth/directory/Google-rule tests pass; signed-in temporary owner saw setup-required states, no Connect buttons with missing applications, cross-business read denied, phone had no overflow/runtime errors. Admin application screen showed empty secret inputs and no customer Connect controls. Invalid callback rejected; live provider consent was not exercised.
- [ ] Direct Google Business Profile: owner-scoped transport unavailable in current connector support; do not fall back to workspace Google tokens or prohibited direct endpoints. Google application/API approval alone does not unblock that transport.
- [ ] LinkedIn/TikTok/X: workspace owner-consent clients must be created/linked before implementing their managed calls. None were configured at discovery.
- [ ] Meta/YouTube/Pinterest: registered application IDs/secrets and approved provider access required to verify actual consent, token renewal and real account readback. Apps can be configured through API Center → Developer applications; use the published callback addresses shown there.
- [ ] Publishing, durable scheduling, inbox/comments/messages, metrics, platform media adapters, provider-level grant revocation, independent Instagram/Threads/WhatsApp adapters and expanded subscription/granular permissions remain unimplemented. Complete provider-specific operations once approved application capabilities and authorized test accounts are available; do not describe this setup work as a production-complete integration platform.

## Current error report and implementation briefs file-60 / file-61
- [x] Reported use-mobile TS2686 not reproducible: current hook imports React functions explicitly, preview opens without errors, build OK; three viewport/resize/cleanup regression tests pass.
- [x] Consolidate the three Master Admin entries into Growth & Revenue; preserve gift-credit, business-voucher, subscription-coupon, campaign, marketing-plan, custom-deal, referral, wallet, affiliate and fraud tools. Legacy URLs redirect to their matching subsections; verified as a temporary test admin on desktop/phone.
- [x] Repair business approval-only promotion access; both platform and business approvers may activate pending/paused offers but cannot revive deleted/revoked/expired records or gain editing/redemption access. Existing transactional engines and financial tables remain intact.
- [x] Free QR registration: live Geoapify autocomplete, 400ms debounce, cancellation, keyboard selection, explicit geolocation/reverse lookup, attribution, editable country/postal/coordinate mapping, optional street address and manual failure fallback. Save into existing business columns only for new registrations; migration 0156. Verified city/village/locality/postal searches, real login-free activation and coordinate readback; existing Leaflet code unchanged.
- [x] Landing editor: drag ordering, independent section duplication, tablet-width preview, mobile overflow repair and validated section saves. Multiple enquiry forms have independent fields; real second-form submission saved to existing Leads. Published page uses an absolute canonical and one primary heading; save/reload/public phone checks passed.
- [ ] Full master brief remains incomplete: configurable dynamic field/form builder, conditional server/database validation, secure uploads, standalone/embed forms, scheduling/version rollback/custom domains, expanded plan limits/admin field controls, complete independent commercial permissions and full owner/agency/enterprise/staff isolation audit. These require further implementation and verification, not just external credentials.
- [ ] Existing map rendering and approval-only live staff flows were not browser-certified; current tests cover navigation, approval decisions, location/registration rules and landing ordering. Verification used temporary test accounts, not the requesting user's account. Test businesses suspended, campaigns paused, test landing archived and temporary grants removed; existing customer records untouched.

## Full platform audit brief (file-44) — done in priority order
- [x] Deleted review QR codes no longer appear in Vouchers, Discounts & Marketing or Smart Connect; Master Admin sees them under Deleted items (with Business ID).
- [ ] Priority 1: Master Admin controls check while signed in (needs a Master Admin test login).
- [x] Settings search "Vouchers, discounts & marketing plans" → Manage now opens Vouchers, Discounts & Marketing (it opened Legacy Gift Credits).
- [ ] Priority 2 follow-up: any other failing Manage button — needs a screenshot.
- [x] Review QR retention (file-53): 90-day recovery (Master Admin can change), restore only within it, permanent delete when it ends (Master Admin early with reason), daily automatic clean-up, IDs reserved forever.
- [ ] file-53 remaining: Master Admin signed-in audit (needs login), Manage button register, Google Business Profile, social media, automation centre, integration centre — one at a time.
- [x] Priority 4: duplicate-save audit — database logs show no duplicate-key or "already exists" errors; needs the exact screen if one still appears.
- [x] Per-business customer page theme (file-47): saved per business in Business Setup, Master Admin default + "use for every business" in Admin → Brand; applied on review, review options, card, landing, booking, shop, order, stay, queue, support, thanks and staff appreciation pages.
- [x] Theme now on public offer pages and Smart bulk-QR business pages.
- [ ] Theme not possible yet on support-ticket and Basic QR pages (no business link in their data); owner dashboard keeps the personal appearance; browser test with 2–3 businesses not done.
- [ ] Sections 3–9, 11+ (themes, AI writer/replies, Design Studio links, review platforms, Google Business Profile, billing, gift credits, module audit) — one at a time.

## Universal Design Studio (file-33)
- [x] "Design Studio" (was NFC & print cards): design types managed by Master Admin (add/hide/remove; in-use types can't be removed), grouped list, suggested size per type.
- [x] Any size in mm/cm/in/px/pt from 5 mm to 6 m, exact entered value kept, DPI choice, saved size presets (business + global), swap/lock ratio.
- [x] Designs without a QR (letterheads, menus, banners), blank canvas, templates scale to any size.
- [x] Editor: rotation, opacity, underline, letter spacing, shadow, alignment, snapping, copy/paste/duplicate, saved business colour palettes, transparent background.
- [x] Uploaded images stored privately per business (PNG/JPG/WebP, 10 MB).
- [x] Official templates can be shared with selected businesses; rename/duplicate/edit own templates.
- [x] Large-format PDF at exact size; PNG/JPG lower DPI automatically when a design is too big for the browser (message shown).
- [ ] Group / ungroup elements not built yet.
- [ ] Physical large-format print test (needs a printer).

## QR text colours + Master Admin template library (file-32)
- [x] Colours tab in the card designer: each text (heading, business/staff/department name, subtitle, description, instructions, CTA, button, footer, contact, labels, extra text, platform line) has its own picker, HEX, RGB, presets, design/brand colours, reset; button background separate; contrast warnings; same colours in preview, PNG/JPG/SVG/PDF and bulk.
- [x] Review QR poster (QR tab) gets per-text colours too (not saved between visits — the poster never saved its colours).
- [x] Admin → QR Template Management (Master Admin only): create from a style, edit in the same designer, settings (category, collection, global/industry/subcategory/private, featured, default), duplicate, archive/restore, unpublish, delete with typed confirm (not while published), preview with sample data/phone view, QR scan test, publish versions; database refuses unknown placeholders or unreadable QRs.
- [x] Business library "Official templates": only published templates for that business; using one makes the business's own copy; newer versions offered, never forced.
- [x] Staff appreciation QR print cards and Smart Connect/Bulk QR stock print sheets have per-text colours (session-only).

## NFC & print card designer (file-31)
- [x] Owner screen "NFC & print cards": pick any existing QR (review, Google, staff, department, campaign, platforms, Smart QR, Free Basic, employee, landing, website, card, enquiry, menu, booking, custom links, custom URL).
- [x] CR80 / 90×50 / 90×55 / custom sizes, portrait/landscape, front/back, bleed + safe guides, rounded preview, zoom/actual size/rotate.
- [x] Drag/resize editor, lock/hide, undo/redo, 10 templates + saved templates, reset to template, duplicate, delete.
- [x] Exports: vector PDF at exact size, PDF with bleed + crop marks (optional CMYK), 300 DPI PNG/JPG, SVG; QR scan check.
- [x] NFC link (same/custom), chip size check, encoding steps; bulk cards with duplicate detection, summary, PDF/ZIP, save designs.
- [ ] Physical print test of a real card (needs a printer); fonts are the standard PDF fonts, non-Latin text is placed as a 600 DPI image in PDFs.

## Public review page, languages, AI quality (file-28)
- [x] Other review platforms from the Review Platforms page shown on the public review page (no new inputs).
- [x] "Suggest an edit on Google Maps" switch in Business Setup; copies phone and opens the business's own listing.
- [x] Primary business phone with Copy ("Phone number copied!") and Call; starts from the owner's registered mobile when empty.
- [x] Language names in English everywhere; Kanglish, Manglish, Konkani, Nepali added; strict script rules + automatic script repair for reviews, polish and replies.
- [x] Coherence rules added to review and reply prompts.
- [x] Staff separation: review page uses Setup team; Setup only adds new names to Staff.

## Database pressure + remove India place data (attachment-2)
- [x] Check database pressure: Disk IO alert on Tiny, database unreachable; resized to Mini (approved).
- [x] Remove the India district/mandal/village pages and sitemaps; old links redirect to the state page.
- [x] Emptied the India mandal/village/locality tables (database now 39 MB).

## Review generation speed and Write another
- [x] Clear the existing stuck Gemini-rejection recovery through the saved-request check, without another AI call.
- [x] Verify live text delivery for the customer's configured Gemini provider (real text observed); rejected requests cannot supply live text.
- [x] Diagnose original-request warning: explicit Gemini overload rejection now reconciles to failed; genuine provider timeouts stay locked. Provider response times varied from 6 to 32 seconds, independent of completion polling.
- [x] Display committed completion immediately and shorten interrupted-stream status waits; fix explicit new-review requests, including after refresh, without replaying unresolved generation.
- [x] Verify real customer generation, Write another, duplicate-click protection and refreshed history on desktop/phone; 76 regression tests passed. Two deliberate clicks save two separate reviews; duplicate clicks do not start extra calls.

## AI speed, health and live writing (file-22)
- [x] Measured health per model+key: median time to first words, median full reply, success rate (last 20), last success/failure, automatic short pause after repeated failures or rate limits, recovery on next success.
- [x] Automatic modes: Preferred (manual), Fastest tested, Balanced (speed + reliability + price); admin minimum success rate; untested models never ranked ahead of proven ones.
- [x] Real customer requests and tests feed the same health numbers; paused keys are skipped and the backup is used.
- [x] Live writing: thinking stage with context messages until the first real text, live writing, completed state with Copy (no times or model names on customer screens, file-23); six writing styles; backlog skip; review "polish" results no longer fake-typed.
- [ ] Only review writing and review replies stream live; Content writer and other AI tools still return the full answer at once (each needs its own streaming endpoint).
- [ ] "Best quality" and "Smart routing" modes need a quality measure per model; not built to avoid inventing rankings.
- [ ] Business owners choosing their own selection mode and writing styles per business; per-feature model assignment UI already exists under Connected providers.
- [ ] Real speed numbers need working AI keys: no tested key currently answers, so rankings show "Not measured".

## Revoked-record isolation, granular admin permissions, Lovable badge (file-17)
- [x] Revoked QR codes, invitations, batches and campaigns leave every active list, selector, count and analytics; separate "Revoked & Retired Records" (Smart Connect) and "Revoked & Recalled" (Bulk QR) areas with search/date/reason/admin filters, details, history, reports, restore, move-to-Deleted and export.
- [x] Revoke always needs a reason; restore re-checks business link, batch, campaign (revoked/deleted/expired) and issues a brand-new activation link; activated QR codes are never returned to stock.
- [x] Granular permissions for Smart Connect QR/batch actions, every Bulk QR action, leads and revoked records; grouped role editor with read-only presets; append-only admin action audit including denied attempts.
- [ ] Smart Connect NFC chips, products, stock, orders and configuration still use the single "Smart Connect — full access" permission.
- [ ] Lovable badge: not in the app's code; hiding it needs an editor on a Pro plan or higher (Publish settings).
- [ ] Not checked in the browser with a limited (non-main) admin role; server/database denial is covered by tests of the permission mapping only.

## Bulk QR distribution management, lead capture and admin notifications (file-16)
- [x] Distribution records with edit, recipient/contact/channel/campaign changes, notes, salesperson, resend, copy link, download/print, activity, pause/resume, recall/reinstate, revoke, archive/restore, delete record, delete unclaimed QR; protected for activated businesses.
- [x] Bulk actions with selected count, effect explanation and processed/failed/skipped/protected results; campaign and batch edit/pause/archive/safe delete; recipient directory with CSV import/export and duplicate skipping; message templates per channel.
- [x] Leads & Business Acquisition: every registration (Free Basic and Smart AI) becomes a lead; consented contact capture, callback/enquiry, abandoned registrations, paid conversions; 18 lead views, follow-up, notes, timeline, export.
- [x] Admin notification center with bell, unread count, categories, search, mark read, mutes; every lifecycle event recorded with links to records.
- [ ] Email / WhatsApp / SMS alerts and daily or weekly summaries: need a sending service connected.
- [ ] Expired-invitation notifications (expiry is shown in lists, but no alert is sent when it happens; needs a scheduled job).
- [ ] Login-free owners cannot request NFC add-ons yet (the request needs a signed-in owner); trial activation untested while trial days are 0.

## Login-free QR activation, Smart Connect batch deletion, platform CTA (file-14)
- [x] Login-free registration and Free Basic activation; private expiring management links (edit, replace, switch off, admin reissue); abuse limits.
- [x] Smart AI step shows real trial/paid features and limits; no paid feature switches on without a plan purchase or admin grant; no automatic charge.
- [x] Smart Connect batches: delete batch only, delete with unclaimed codes (blocked for live/assigned codes), archive/restore; deleted batches leave every list and count.
- [x] One platform support CTA on customer pages, driven by one central admin setting; old footer wording removed.
- [x] Master Admin audit (file-15): all 26 admin sections, their sub-tabs and 7 Smart Connect tabs opened as main admin at desktop and phone size; no crashes or failed requests. Fixed: Bulk QR section hidden from the menu, main admin missing newer permissions, 5 sections overflowing on phones. Added batch edit, pause/resume, activity history.
- [ ] Not done from the admin brief: batch-level add/move codes and campaign assignment; per-button click-through of every create/edit form in every module.
- [ ] Optional OTP for sensitive actions and delivering management links by SMS/email: needs an SMS or email sending service.
Verified: logged-out mobile activation, edit, link replace/switch-off, claimed-QR replay; batch delete/refresh/archive/restore/protection; CTA count and number on 7 public pages at phone and desktop sizes; admin CTA validation. Not run end to end: Smart AI trial (trial days are 0) and direct-Google activation.

## Independent bulk QR distribution and self-activation (file-13)
- [x] Audit registration, plans, public pages, branding and permissions; preserve all existing QR records.
- [x] Add isolated inventory, campaigns, recipients, events, claim security and atomic registration/activation.
- [x] Build branded administrator generation/distribution/print/export controls and central new-experience branding settings.
- [x] Build two-product activation wizard, Basic webpage/direct-Google output and customer management.
- [ ] Integrate Smart AI plan/trial consent and actual feature availability; optional NFC requests.
- [ ] Verify bulk downloads, registration/claims, tenant isolation, branding and legacy-record preservation end-to-end.
Verified this stage: 61 regression tests; clean preview; real 100-code generation with 100 unique IDs and tokens; ZIP and PDF downloads; ordinary-owner Basic webpage activation and dashboard readback on mobile. Two existing registration incompatibilities were repaired. Direct-Google and Smart-trial end-to-end checks did not complete because the browser's captured invitation links did not advance to a fresh registration. Test batch revoked, test business suspended, temporary admin removed and trial setting restored; histories retained. Remaining master-brief work includes full cross-tenant and replay checks, draft recovery, accurate plan eligibility presentation, recipient handoff verification, larger-batch testing and paid upgrade/NFC fulfillment integration.

## Vouchers, discounts, marketing and Smart QR management
Current request: audit and repair the uploaded master brief using existing records, with strict deleted-QR separation and no destructive customer-data changes.
- [x] Inspect existing modules, live table structure, permissions and QR lifecycle functions; run existing QR/promotion tests.
- [x] Prepare the audit and staged repair plan.
- [x] Repair operational QR filtering and prior-state restoration; add separate owner/admin deleted-review-QR lists and assigned Smart QR owner controls.
- [ ] Preserve required history and permanently reserved QR identifiers; permanent deletion waits on the user's retention requirements.
- [x] Add bulk voucher settings, visibility/expiry validation, QR downloads, sharing/view events and history; verify claiming does not redeem.
- [x] Consolidate existing discounts, plans, deals, credits and campaigns under the admin promotion suite; add marketing issuance limits and lock wallet deductions.
- [ ] Complete payment-module promotion integration, recipient-specific distribution history and credit transfer/reversal workflows.
- [ ] Complete QR destinations, assignments, basic registration/upgrades and evidence-based analytics/incentives.
- [x] Verify Smart QR delete/disabled-link/restore and admin voucher settings/claim/share/download on desktop and mobile; 78 regression tests pass.
- [ ] Verify owner QR recycling, cross-business isolation and bulk lifecycle end-to-end with authorized business fixtures; the administrator tests do not establish owner coverage.

## AI platform rebuild
Current request: complete the uploaded AI-provider and durable request-lifecycle repair without deleting production settings or claiming untested connections.
- [x] Reproduce and repair AI credential saving and rotation; keep saved keys separate from tested connections.
- [x] Repair verified authentication, discovery, response validation, diagnostic privacy, model-test permissions and stale-test recovery defects.
- [x] Run AI regression tests and signed-in save/readback checks.
- [ ] Audit and repair provider request headers, adapter coverage, modality validation, status distinctions, and model lifecycle gaps.
- [ ] Add durable, idempotent AI request history and safe reconciliation where the existing schema and execution paths allow it.
- [ ] Add focused tests for request lifecycle, duplicate submissions, retry classification, and adapter/header validation.
- [ ] Verify protected request history and AI execution paths end-to-end; document live-provider limitations.
- [ ] Live provider certification: blocked until valid credentials are supplied for each provider; current saved Gemini credentials are rejected.
Done: central provider registry + directory seed, Gemini connection repair, address/protocol checks on every save, new two-area AI hub, connection health diagnostics.
Done: AI access modes — per-account-level switches, admin AI Access Management screen, configurable Hybrid order, billing owner on each request.
Open (waiting on user testing with a real key / go-ahead):
- Retire the legacy `ai_routes` table once `ai_feature_routes` covers every task.
- Merge business-side hub (BusinessAiHub) onto the same registry directory.
- Adapters for directory-only providers that need signing (Bedrock, Vertex, Azure per-resource).
- Agency/enterprise-paid billing and parent-managed keys (needs a decision on how agencies are billed).
- Plan-based AI entitlements screen (requests/tokens/spend per plan) and per-user AI permissions inside a business.
- Provider-specific response adapters review (from the AI pipeline file).

## Platform connection audit (file-23)
- [x] Business permanent delete no longer fails on Bulk QR, review QR, promotion, referral, wallet or room-booking links; QR history kept and retired (dry run over all businesses passed).
- [x] Customer AI writing: no timers, durations, model or provider names; Stop and Try again.
- [ ] Remaining audit areas (CRM/forms, dashboards, imports/exports, integration health page, every button end-to-end) — not yet audited module by module.
- [ ] Business with an approved payroll still can't be permanently deleted until the payroll is reopened (intentional money-record guard) — confirm with the user.

## Master Admin full control (sajdhks)
- [x] Protection is a warning for the Master Admin: unlink, reassign, restore, permanent delete for Bulk QR, Smart Connect, review QR and whole batches; per-record results; audit log; history kept.
- [x] Recovery Center can force-delete Smart Connect and review QR codes.
- [ ] Owner-side review QR list still uses the owner's own delete rules (unchanged by design).

## Review Writer production repair (file-24)
- [x] Persist request claims and saved-result recovery; reject concurrent/replayed generation and keep unknown outcomes locked.
- [x] Remove similarity-triggered second inference; share one generation implementation across public entry points.
- [x] Fix StrictMode stream lifecycle, immediate saved-result display, prior-result preservation and history updates.
- [x] Verify explicit-click, duplicate-click, interrupted-browser recovery, persistence and mobile/desktop customer flows.
- [ ] Full provider/production termination certification: requires callable configured providers and production timeout testing; reply-specific durable recovery and authorized owner browser checks remain unverified (details in docs/audits/review-writer-file-24.md).

## From brief file-56 (Integrations + My QR navigation)
- [x] My Business QR: Back to dashboard button, "Dashboard / My Business QR" breadcrumb, app top bar
- [x] Logo goes to the signed-in user's dashboard (Master Admin → Admin, agency/enterprise → organisation, owner → My businesses)
- [ ] Google Business Profile self-service connect — waits on owner's answer about their own Google app approved for Business Profile access
- [ ] Social media management, Integration Centre, Automation Centre — after Google decision

## From brief file-58 (Local SEO engine, 19 modules)
- [x] Module 2–3 (review writer / reply rules) — done in previous turn
- [x] Module 4 first part: service + place keyword combinations, bulk import, service / place type / primary-secondary-competitor / language on keywords
- [ ] Next module — waits on owner's pick (review analytics, location pages, competitors, reports)
- [ ] Rank tracking / geo-grid — needs a paid ranking-data provider

## Worldwide support brief (file-64) + integrations brief (file-63)
- [x] Shared country → currency/locale, business time-zone date formatting and international phone (E.164) rules in `world-locale.ts` with tests; money now formats natively per currency.
- [ ] Use each business's country currency on shop/service/quote pages (public read functions must also return the country), international phone inputs, multilingual dashboard, multi-currency billing.
- [ ] Social posting/scheduling, inbox and metrics: wait on approved Meta/YouTube/Pinterest apps and LinkedIn/TikTok/X connector clients (see owner-owned integrations section).

## From brief file-78 (item icons, catalogue image links, Master Admin audit, student sales)
- [x] Item icon registry: 265 rules / 236 icons (29 custom drawings), 1,336 of 1,337 Business Setup sub-categories and types get their own icon; "Accessories" flagged for review.
- [x] Business Setup: sub-categories and specific types as icon cards; search results, summary, services and sub-services show item icons.
- [x] Master Admin → Icons & Integrations: coverage list, needs-review filter, assign/reset any item or name, custom SVGs in the picker, export.
- [x] Same icons on review page items, feedback form, digital card, checklist, industry pages, landing services/products, shop picture fallback, products list.
- [ ] Catalogue picture links part two: alt text, reorder, choose main picture, link checker, Master Admin "broken / missing pictures" view.
- [ ] Master Admin full audit of every button/tab (brief part 3).
- [ ] Student sales program, field sales and marketing management (brief part 4; also file-73).

## file-79 — automatic place-name protection (done)
- Always-on protection for AI review writing, polish/translate, reply generation (manual, live and automatic drafts) and staff review polish.
- Open: no separate "AI SEO Review Writer" exists in the app; it will inherit the protection automatically if added under the review features.

## file-82 — Business-owned Google Business Profile
- Done: owner connect/callback/location discovery, location choice, review sync (owner + scheduled), reply publishing, profile view/edit/insights on the owner's own token; status panels on Review platforms and Integrations; Master Admin health counts owner connections.
- Waiting on platform owner: Google developer app (web client + Business Profile APIs + approved API quota + consent verification) saved in Master Admin → OAuth applications, then a real end-to-end connect test.
- Not built: Google posts/offers/events and scheduling, multi-location sync per branch.

## file-85 — Affiliate programme, then vouchers & coupons
- [x] Public programme page, full application, re-apply after rejection, affiliate dashboard (link, QR, WhatsApp share, visits, conversions, commissions, coupons)
- [x] Admin: search/filter/sort/pages, add or invite, approve/reject/suspend/block with reasons, notes, CSV export, payout requests, minimum payout, affiliate coupons
- [x] In-app notices for affiliates and admins; payout requests; coupon-based commission attribution
- [ ] Affiliate emails (application/approval/payout) — waits on email sender verification by a workspace admin
- [ ] Deeper voucher/coupon reporting per affiliate (revenue per coupon)

## Brief file-86/87 (affiliate, voucher & coupon — repeat of file-85)
- [x] Application form now asks WhatsApp, state, organization, experience, reason and terms acceptance; `/affiliate/join` opens the affiliate page.
- [x] Affiliate leads: affiliates submit and track their leads; Master Admin "Affiliate leads" tab with search, status filter, status changes and CSV export; duplicate mobile numbers refused.
- [x] Master Admin "Coupon report": uses, reversed uses, discount given and paid revenue per coupon/voucher, with export.
- [x] file-88: Commission rules (per plan / per affiliate, % or fixed, recurring with limit, minimum payment, dates, on/off) and holding period with nightly automatic approval; affiliates see expected approval dates.
- [x] file-89: attribution settings with permanent credit log, lead WhatsApp/search/filters/history/affiliate-visible updates, separate Coupons and Vouchers tabs, coupon assigned/used/expiring notices.
- [ ] Not yet (older line, partly done above): attribution precedence setting (link vs coupon), separate voucher vs coupon admin menus, coupon notifications (assigned/redeemed/expiring), affiliate emails (wait on sender domain verification by a workspace admin).
- [ ] file-88 also open: lead WhatsApp field, lead admin remarks/history and affiliate/date filters, affiliate-side lead search.
- [ ] file-89 open: affiliate emails (sender domain verification by workspace admin), live end-to-end payment test.
