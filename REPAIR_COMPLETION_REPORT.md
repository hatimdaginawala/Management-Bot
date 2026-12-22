# Management Bot Repair Completion Report

**Repository:** `hatimdaginawala/Management-Bot`  
**Working branch:** `repair/attendance`  
**Pull request:** [#1](https://github.com/hatimdaginawala/Management-Bot/pull/1)  
**Base branch:** `main`  
**Report date:** 22 December 2026

## 1. Executive summary

The repair branch contains the initial repair pass and the follow-up remediation of the second-audit findings. Work remained isolated to `repair/attendance`; `main` was not modified and the pull request remains open and in draft.

The work covers attendance persistence and reporting, event approval and cancellation, leave workflows, quota evaluation and locking, strikes and removals, API reliability, notification delivery, and bot interaction handling.

## 2. Initial repair pass

The first repair pass addressed the following areas.

### Attendance
- Corrected weekly attendance aggregation and removed the old fixed-result cap.
- Added pagination for attendance-related reads.
- Standardized date-range handling.
- Made attendance updates atomic and preserved history when attendance is cancelled or removed.
- Added safe manual attendance upsert/reactivation behavior.

### Events
- Made event approval, update, and cancellation transactional.
- Serialized host cooldown checks to prevent concurrent submissions bypassing the cooldown.
- Preserved attendance history when an event is cancelled.
- Hardened event attendee and co-host handling.

### Leave
- Added atomic leave state transitions and concurrent expiry claiming.
- Improved leave request overlap and pending-request handling.
- Kept leave approval/rejection and quota exemption behavior consistent with stored leave state.

### Quota evaluation
- Corrected dry-run behavior so it does not write results, strikes, or close periods.
- Added paginated eligible-user processing.
- Preserved result snapshots for retry safety.
- Made recovery updates atomic and added stale-lock recovery behavior.
- Cleared expired temporary quota exemptions while preserving permanent exemptions.

### Strikes and removals
- Improved strike threshold evaluation and retry behavior.
- Made removal application transactional across user status, roles, quota category, and strikes.
- Improved recovery and cancellation state handling.

### API and bot reliability
- Corrected SQL row and object handling in API paths.
- Improved not-found behavior.
- Hardened interaction initialization, logging, and scheduler handling.

### Test and CI baseline
- Added `tests/repair.mysql.test.js`.
- Added `npm run test:mysql`.
- Added GitHub Actions checks for JavaScript syntax, applying migrations to an isolated MySQL 8.4 service, and running the focused MySQL integration suite.

## 3. Second-audit remediations

The second audit identified additional defects. The following changes were made on the repair branch.

### 3.1 Leave and removal routing collision
- Removed the logic that inferred a record type by looking up a numeric ID in the removal table.
- `leave:*` interactions now handle temporary leave decisions only.
- Permanent removal decisions use the separate `removal:*` interaction namespace.

### 3.2 Leave cancellation ownership
- Added the requester's Discord ID to the atomic leave cancellation predicate.
- The service no longer returns another user's leave record when cancellation fails.
- Added a regression test for cross-user cancellation and normal owner cancellation.

### 3.3 Quota successor-period recovery
- A retry against a CLOSED period now attempts to create or load the successor period before returning `ALREADY_CLOSED`.
- This makes a failure between closing the old period and opening the next period recoverable.

### 3.4 Quota lock ownership and stale-worker fencing
- Added `closing_token` to quota periods.
- Each lock acquisition receives a UUID ownership token.
- Finalization and release require the matching token.
- Stale lock reclamation clears the old token.
- The evaluator checks token ownership before processing each user, preventing a stale worker from continuing after losing its lock.
- Added a regression test proving that an older worker cannot release a newer worker's lock.

### 3.5 Event notifications
- Removed the second host approval DM from the button handler. The service remains the notification owner.
- Moved co-host delivery after embed construction.
- Replaced the silent co-host catch with structured warning logs.

### 3.6 Durable notification delivery
- Added a `notification_outbox` table.
- Leave expiry writes its notification intent in the same transaction as the expiry transition.
- Removal application writes DM and channel notification intents in the same transaction as the removal transition.
- Added a processor that claims pending notifications, records successful delivery, retries failures with exponential backoff, and recovers stale PROCESSING claims.
- Retry attempts are capped at ten before an item becomes FAILED.
- The processor respects the configured affected-user DM setting.

**Delivery guarantee:** this is at-least-once delivery. If Discord accepts a message but the database acknowledgement fails, a retry can send a duplicate. Exactly-once delivery cannot be guaranteed across Discord and MySQL without an idempotency facility on the Discord send operation.

### 3.7 Quota strike idempotency
- Serialized quota strike check-and-insert by locking the owning user row inside a transaction.
- Added a concurrent insertion regression test.

### 3.8 Role assignment idempotency
- Serialized role assignment creation/reactivation by locking the owning user row inside a transaction.
- Added a concurrent assignment regression test.

### 3.9 Voluntary departure effective date
- Validated requested effective dates.
- Rejected invalid and past dates.
- Persisted the requested date in `removal_effective_at`.
- Used the stored requested date as the default during approval unless a reviewer explicitly supplies another date.
- Added a persistence and validation regression test.

### 3.10 Event proof URL validation
- Added one shared validator for event creation and updates.
- Requires an absolute HTTP or HTTPS URL with a hostname.
- Rejects unsupported schemes and URLs containing credentials.
- Added malformed URL and unsupported-scheme regression cases.

### 3.11 Leave expiry transaction bounds
- Limited each expiry claim transaction to 500 leaves to avoid unbounded row locks and long transactions.

## 4. Database migrations added

Two forward migrations were added to the repair branch:

1. `knex/migrations/20261222120000_add_quota_closing_token.js`
   - Adds the quota lock ownership token.

2. `knex/migrations/20261222121000_create_notification_outbox.js`
   - Creates the durable notification outbox, indexes, delivery state, retry counters, and idempotency key.

These migrations were exercised by the isolated CI database. They have not been applied to a production database.

## 5. Regression tests added

The focused MySQL suite now covers:
- Attendance aggregation beyond the former result cap.
- Manual attendance upsert/reactivation without duplicate rows.
- Event approval and cancellation preserving attendance history.
- Concurrent leave expiry claims.
- Quota dry-run non-mutation.
- Atomic quota recovery and result markers.
- Strike threshold/removal flow and atomic removal application.
- Temporary versus permanent quota exemption expiry.
- Cross-user leave cancellation denial.
- Concurrent role assignment idempotency.
- Concurrent quota strike idempotency.
- Successor-period recovery after a closed period.
- Stale quota worker fencing.
- Notification outbox retry and successful delivery.
- Voluntary effective-date persistence and past-date rejection.
- Malformed, unsupported-scheme, and credential-bearing event proof URL rejection.

## 6. Verification

A GitHub Actions run on code head `f815cfc4d9ed1834409ec9faccddaf5a4b8ae16e` completed successfully:

- JavaScript syntax check: passed.
- All migrations applied to isolated MySQL 8.4: passed.
- Focused MySQL integration tests: **16 passed, 0 failed**.

The final outbox retry test uses repository-level claim, retry, and sent-state transitions so it is independent of the configured DM preference. On current branch head `c7b59d3e52ca000aae34c17feb5df03cbe7e8d94`, both the push and pull-request GitHub Actions runs completed successfully. The final suite reports **16 passed, 0 failed**.

This verification is not a full end-to-end Discord test, load test, penetration test, or production database test.

## 7. Policy decisions left unchanged

Two behavior questions were intentionally not changed because they require product-policy confirmation:

1. **Future-effective removal:** approval currently suspends a member immediately even when the effective removal date is in the future. Confirm whether suspension should happen immediately on approval or only on the effective date.
2. **Leave/quota overlap:** any approved leave overlapping a quota period currently exempts the user for the full period. Confirm whether this is intended or whether partial-period proration is required.

These are documented policy questions, not silently assumed code fixes.

## 8. Operational safety

- MySQL connection configuration was not changed.
- No production database was accessed or modified.
- No production deployment was performed.
- `main` was not modified.
- All changes remain on `repair/attendance`.
- PR #1 remains open and in draft.

## 9. Merge recommendation

The latest push and pull-request workflows are green. PR #1 remains in draft for final human review and merge approval. The branch is intended to be merged as one complete repair set through PR #1.

**PR:** https://github.com/hatimdaginawala/Management-Bot/pull/1  
**Second audit details:** [SECOND_AUDIT_REPORT.md](./SECOND_AUDIT_REPORT.md)


## Command dashboard addition (23 December 2026)

Added a single-page 24th Guard Rifles analytics viewer at `public/dashboard/`, served by Express at `/dashboard/`.

- Built with semantic HTML, custom responsive CSS and vanilla JavaScript.
- Uses Chart.js from jsDelivr for event composition, quota outcomes and member status visualisations.
- Uses the supplied 24th insignia asset.
- Includes daily/weekly/monthly period selection, an as-of date, operational KPI cards, top hosts/attendees, member status and quota category breakdowns, Roblox rank distribution, and recent reports.
- Reads existing protected endpoints: statistics daily/weekly/monthly/members, attendance stats and reports list. It does not mutate records or trigger report generation.
- The API key is entered by the operator and stored only in browser session storage. It is not embedded in frontend source.
- Added a dashboard setup guide at `public/dashboard/README.md`.

The dashboard/static-serving changes were committed after the previously recorded green repair workflow run. They have not been represented as covered by the earlier 16-test result. A fresh validation of the dashboard changes is still required before merge.


## Discord OAuth2 and personalized dashboard (23 December 2026)

The dashboard authentication and member-personalisation work has been added to the same repair branch.

- Replaced the browser API-key/base-URL prompt with a Continue with Discord OAuth2 flow.
- OAuth requests `identify` and `guilds.members.read`; membership is checked using Discord's current-user guild-member endpoint for the configured `DISCORD_GUILD_ID`.
- Sign-in is allowed only when the Discord identity belongs to the configured guild and maps to an `ACTIVE` member record in the existing users table.
- Added a persistent server-side session repository and migration `20261223100000_create_dashboard_sessions.js`. The browser receives an opaque HttpOnly, SameSite=Lax cookie; only a SHA-256 token hash is stored in MySQL. Sessions expire after seven days and logout revokes the server-side session.
- The existing cleanup job now removes expired dashboard sessions.
- Dashboard authorization is resolved from the existing database role assignments and effective permission catalog. Management overview requires `statistics.view`, reports require `reports.view`, and audit activity requires `audit.view`.
- Personal data is derived from the authenticated session's Discord ID, never from a caller-supplied ID. The personal dashboard includes event counts, attendance history, quota results, leave history, strike history, roles and activity timeline.
- Added setup instructions in `public/dashboard/OAUTH_SETUP.md`.

Required private environment variables:
`DISCORD_OAUTH_CLIENT_ID` (or existing `DISCORD_CLIENT_ID`), `DISCORD_OAUTH_CLIENT_SECRET`, `DISCORD_OAUTH_REDIRECT_URI`, and `SESSION_SECRET`. Local redirect URI: `http://localhost:3000/auth/discord/callback`.

The new OAuth/session migration and dashboard code require a fresh CI run and local end-to-end testing with real Discord application credentials. No OAuth credentials have been added to the repository, no production database has been accessed, and no deployment has been performed.


### OAuth/dashboard verification update

- GitHub Actions run `51143619490` completed successfully on commit `b1e33da40c31b9a764fc6f0b2c84b3cb686891dd`: dependency installation, JavaScript syntax checks, all migrations on isolated MySQL 8.4, and focused MySQL integration tests passed.
- GitHub Actions run `51143694366` completed successfully on commit `f09c2f9f0d05234a71a78b619d5845e15911af2b`, including the final server-side security-header/CSP changes.
- The subsequent dashboard-only HTML/JavaScript presentation changes were syntax-checked; dashboard JavaScript parsed successfully.
- A real OAuth round trip and browser/database end-to-end login test remain pending until the operator configures the Discord Client Secret, redirect URI and SESSION_SECRET in the local `.env`. No secrets were supplied or committed.
