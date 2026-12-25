# Second Audit Report — Management Bot

**Repository:** `hatimdaginawala/Management-Bot`  
**Branch reviewed:** `repair/attendance`  
**Pull request:** [#1](https://github.com/hatimdaginawala/Management-Bot/pull/1)  
**Audit type:** Read-only source review of the repair branch and adjacent call sites  
**Date:** 22 December 2026

## Executive summary

The repair branch improves several important database and workflow paths, and its focused MySQL CI job passed. However, this second review found additional defects that should be resolved before the branch is merged. The focused test suite does not exercise the affected cross-module Discord workflows or the quota finalization failure path.

**Recommendation: do not merge PR #1 yet.** The highest-risk findings are the ambiguous leave/removal approval routing, the absence of an ownership check on self-cancellation, and quota period finalization that can leave the system without a new OPEN period after a partial failure.

No code was changed as part of this audit. This report is an assessment of the current branch.

## Findings

### 1. Leave and removal decisions share an ambiguous identifier namespace

**Severity: Critical / P1**  
**Files:** `src/bot/buttons/leaveDecision.js`

The approval and rejection handlers first call `removalRepo.findById(id)` to decide whether a button belongs to a removal request or a temporary leave. Leave IDs and removal-request IDs are auto-incrementing keys in separate tables, so the same numeric ID can exist in both tables.

When both records exist, a temporary leave button can be treated as a removal request. The handler may then approve or dismiss the wrong record and apply a permanent departure workflow instead of a temporary leave decision.

**Required fix**
- Encode the record type in the Discord component custom ID, for example `leave:approve:<id>` versus `removal:approve:<id>`.
- Route each action directly to its own service and repository.
- Do not infer entity type by probing another table.
- Add tests with a leave and removal request that deliberately share the same numeric ID.

### 2. Self-service leave cancellation does not verify ownership

**Severity: High / P1**  
**Files:** `src/bot/selectMenus/leavePicker.js`, `src/services/leave.service.js`, `src/db/repositories/leave.repository.js`

The `leave:self:cancel` handler passes the selected leave ID to `cancelLeave`. The service accepts an actor ID but does not use it to verify that the leave belongs to that actor. The repository update is constrained only by leave ID and PENDING status.

This means the service boundary does not enforce ownership. If a leave ID is supplied through another accessible interaction or API path, a requester can cancel another user's pending leave.

**Required fix**
- Add an ownership-constrained repository update: leave ID + requester Discord/user ID + PENDING status.
- Keep a separate privileged administrative cancellation method if administrators need that capability.
- Return a not-found or authorization error when the record does not belong to the requester.
- Test cross-user cancellation, already-approved cancellation, and normal self-cancellation.

### 3. Quota period can close without opening the next period

**Severity: High / P1**  
**Files:** `src/services/quotaEvaluation.service.js`, `src/services/quotaPeriod.service.js`

The evaluator finalizes the current period as CLOSED and then calls `openNextPeriod`. These are separate operations. If opening the next period fails after finalization succeeds, the catch block attempts to release the old period's CLOSING lock, but the old period is already CLOSED.

On the next scheduled run, `evaluatePeriod` sees CLOSED and returns ALREADY_CLOSED. It does not repair the missing next period. The system can therefore remain without a current OPEN quota period and stop normal quota processing.

**Required fix**
- Make close-and-open-next-period a recoverable state transition.
- At minimum, add a reconciliation path that detects a closed latest period with no successor and creates the successor using the correct policy snapshot.
- Make the finalization result and next-period creation explicitly checked.
- Test a simulated failure between closing the old period and creating the next period, then verify a subsequent run repairs the state.

### 4. Quota stale-lock recovery has no ownership token or fencing

**Severity: High / P1**  
**Files:** `src/db/repositories/quotaPeriod.repository.js`, `src/services/quotaEvaluation.service.js`

A CLOSING period is reopened after six hours based on `updated_at`. The lock has no owner/token or fencing generation. If a legitimate evaluation is still running after the timeout, another worker can reopen and acquire the same period.

The original worker can continue processing concurrently. Worse, its error handler calls `releaseClosingLock(periodKey)`, which releases any CLOSING lock for that period, including a lock now owned by the newer worker.

**Required fix**
- Add a lock owner/token and monotonically increasing generation or lease identifier.
- Require the token on renew, finalize, and release operations.
- Reclaim only expired leases and fence off stale workers from writing results.
- Use bounded evaluation batches and a heartbeat/lease renewal.
- Add a multi-worker test in which the first worker runs beyond the lease and then fails after the second worker has acquired it.

### 5. Event approval sends duplicate host notifications

**Severity: Medium / P2**  
**Files:** `src/services/event.service.js`, `src/bot/buttons/eventApproval.js`

The service calls `notifyHost` during a successful approval. The button handler then calls `dmHost` again after `approveEvent` returns. A normal approval can therefore send the host two approval DMs.

**Required fix**
- Keep notification ownership in one layer.
- Remove the second DM call from the button handler or remove service-level notification for that path.
- Add a test asserting exactly one host notification for a successful approval and none for an already-approved retry.

### 6. Co-host notification code references the embed before initialization

**Severity: Medium / P2**  
**File:** `src/bot/buttons/eventApproval.js`, `dmHost`

The co-host DM block attempts to send `embed` before the `const embed = new EmbedBuilder()` declaration. The resulting temporal-dead-zone ReferenceError is swallowed by an empty catch block. Co-host notifications therefore fail silently.

**Required fix**
- Construct the embed before sending it to either recipient.
- Remove the empty catch; log co-host notification failures with event and co-host identifiers.
- Test host and co-host delivery independently.

### 7. Leave expiry and removal notifications can be permanently lost

**Severity: High / P1 operational reliability**  
**Files:** `src/db/repositories/leave.repository.js`, `src/jobs/expiration.job.js`, `src/jobs/removalSweep.job.js`

Leave expiry commits the EXPIRED status before sending DMs. Removal application commits the user/role/strike changes and applied timestamp before sending its DM and channel notification. If delivery fails, the state transition is already complete and the next sweep will not select the record again.

The job logs the failure, but there is no durable retry record. For removals, a DM failure can also be caught by the outer application catch and logged as an application failure even though the removal transaction already committed.

**Required fix**
- Introduce a durable notification outbox or delivery table with pending/sent/failed state, attempt count, next-attempt time, and idempotency key.
- Commit the state transition and notification intent in the same database transaction.
- Retry delivery independently from the business transition.
- Distinguish business-application failures from notification-delivery failures in job results and logs.
- Test transient Discord API failures followed by successful retry.

### 8. Quota strike idempotency is not enforced by a database uniqueness constraint

**Severity: Medium / P2**  
**Files:** `src/db/repositories/strike.repository.js`, `knex/migrations/014_create_strikes.js`

`ensureQuotaStrike` performs a read followed by an insert. The migration has a non-unique index on user/type/period, not a unique constraint. Concurrent callers can both observe no row and insert duplicate QUOTA_MISSED strikes for the same user and period.

The period-level lock reduces the normal evaluation race, but it is not a complete database invariant, particularly when stale workers or direct service callers are involved.

**Required fix**
- Enforce uniqueness for quota strike identity at the database level using a MySQL-compatible design.
- If a generated-column approach is not viable, use a dedicated idempotency key/table or a transactional per-user/per-period serialization strategy.
- Handle duplicate-key outcomes as an idempotent existing result.
- Add a concurrent insertion test.

### 9. Role assignment creation is still check-then-insert

**Severity: Medium / P2**  
**Files:** `src/db/repositories/roleAssignment.repository.js`, `knex/migrations/004_create_role_assignments.js`

`ensureActive` checks for an active assignment, checks for an inactive assignment to reactivate, and otherwise inserts a new row. The migration has ordinary indexes but no uniqueness constraint for one active assignment per user/role. Concurrent role assignment requests can create duplicate active assignments.

**Required fix**
- Serialize assignment changes by locking the user/role identity within a transaction, or introduce a database-enforced active-assignment key.
- Make the insert/reactivation path transactional and handle duplicate-key races.
- Test two concurrent assignments for the same user and role.

### 10. Voluntary departure accepts an effective date but does not persist it

**Severity: Medium / P2**  
**File:** `src/services/removalRequest.service.js`, `createVoluntary`

The function accepts `effectiveAt` in its input but does not use it when creating the removal request. The request is created without an effective date, so the caller's requested date is silently discarded.

**Required fix**
- Either persist and validate the requested date, or remove the unused parameter and make the API contract explicit.
- Add tests for immediate, future, and past effective dates.

### 11. Event proof URL validation is syntactic-prefix-only

**Severity: Medium / P2**  
**File:** `src/services/event.service.js`

Both create and update validate the proof URL using a prefix regex. This accepts malformed values that begin with `http://` or `https://` but are not valid absolute URLs with a host.

**Required fix**
- Parse with the standard `URL` constructor.
- Require `http:` or `https:`, a non-empty hostname, and reject credentials if proof links are intended to be public.
- Apply the same validation helper to create and update.
- Test malformed URLs, unsupported schemes, valid URLs, and credential-bearing URLs.

## Additional design risks requiring a decision

### Future-effective removal and immediate suspension

`approveRemoval` sets the user status to SUSPENDED immediately, even when the removal effective date is several days in the future. This may be intentional, but it means approval and effective removal are not separate states operationally. Confirm whether a user should lose access immediately on approval or only on the effective date.

### Leave/quota overlap and partial-period proration

The quota evaluator treats any approved leave overlapping a quota period as an exemption for the entire period. A one-day leave can therefore exempt a user from the full week's quota. This may be the intended policy, but it should be explicitly confirmed and documented before changing evaluation logic.

### Unbounded expiry selection

`expireDueWithRows` locks and processes every due leave in one transaction. A large backlog can create a long-running transaction and lock many rows. Add bounded batches and a safe concurrent-claim strategy.

## Test coverage gaps

The current focused MySQL suite passes, but it does not test the following critical paths:

1. Leave and removal records with identical numeric IDs.
2. Cross-user self-cancellation attempts.
3. Exactly-once host/co-host event notification.
4. Co-host DM embed construction.
5. Quota close succeeds but next-period creation fails.
6. Stale quota worker overlap and lock fencing.
7. Notification outbox retries after Discord delivery failure.
8. Concurrent quota-strike insertion.
9. Concurrent role assignment for the same user and role.
10. Voluntary departure effective-date persistence.
11. Malformed proof URL rejection.
12. Leave expiry backlog batching and recovery.

## Verification and limitations

- The repair branch's GitHub Actions run completed successfully.
- JavaScript syntax validation passed.
- Existing migrations were applied to an isolated MySQL 8.4 CI service.
- The focused MySQL integration suite passed.
- This is a source-level audit plus review of the existing CI evidence. It is not a full end-to-end Discord test, load test, security penetration test, or production database test.
- No production MySQL configuration, production database, migration, or deployment was changed during this audit.

## Recommended order of remediation

**Before merge**
1. Separate leave and removal component identifiers and routing.
2. Enforce leave ownership during self-cancellation.
3. Make quota period close/next-period creation recoverable.
4. Add quota lock ownership/fencing.
5. Fix duplicate event notifications and co-host embed ordering.

**Before production rollout**
6. Add durable notification retry/outbox handling.
7. Enforce quota strike and role assignment idempotency at the database/transaction layer.
8. Fix voluntary departure effective-date handling.
9. Centralize strict proof URL validation.
10. Add the missing concurrency, authorization, and failure-injection tests.

**Final assessment:** PR #1 is an improvement over the baseline, but it is not yet safe to merge as a complete repair. Resolve the P1 findings and add the corresponding regression tests first.


---

## Follow-up remediation log — 22 December 2026

This section records the work performed after the second audit. It supplements the original repair work already present on `repair/attendance`; it does not replace the findings above.

### Remediations implemented

| Finding | Change carried out |
|---|---|
| Leave/removal identifier collision | Removed cross-table type inference from `leaveDecision`. `leave:*` now handles temporary leave only; permanent removal uses the separate `removal:*` handler namespace. |
| Self-service cancellation ownership | Added the requester Discord ID to the atomic cancellation predicate. The service also returns a not-found response when the selected leave belongs to another user. |
| Closed quota period with missing successor | A retry against a CLOSED period now calls `openNextPeriod` to reconcile the successor before returning ALREADY_CLOSED. |
| Quota stale-lock ownership | Added a nullable `closing_token` column, generated UUID tokens for lock acquisition, and token-required finalize/release operations. Stale workers check token ownership before processing each user and cannot release or finalize a newer worker's lock. |
| Duplicate event approval DM | Removed the second host DM from the button handler. The event service remains the single notification owner. |
| Co-host DM failure | The co-host embed is now built before delivery; co-host send failures are logged with event and co-host identifiers rather than swallowed. |
| Lost leave expiry/removal notifications | Added a durable `notification_outbox` table and retry processor. Leave-expiry intents are written in the same transaction as expiry. Removal DM and channel intents are written in the same transaction as removal application. Failed delivery is retried with exponential backoff, up to ten attempts; stale PROCESSING claims are recovered. |
| Quota strike idempotency race | Quota strike check-and-insert is serialized by locking the owning user row inside a transaction. |
| Role assignment race | Role assignment creation/reactivation is serialized by locking the owning user row inside a transaction. |
| Ignored voluntary effective date | Voluntary departure dates are validated, persisted in `removal_effective_at`, and used as the default effective date during approval unless the reviewer supplies another date. |
| Weak event proof URL validation | Create and update now share absolute URL validation; only HTTP/HTTPS with a hostname and without embedded credentials is accepted. |
| Unbounded leave expiry batch | Leave expiry now processes at most 500 records per transaction. |

### Regression coverage added

The MySQL integration suite now includes checks for:
- Cross-user leave cancellation denial and owner cancellation success.
- Concurrent role assignment resulting in one active assignment.
- Concurrent quota strike creation resulting in one strike per user/period.
- Recovery of a missing successor period after a closed period is retried.
- A stale quota worker being unable to release a newer worker's lock.
- Notification outbox retry after a simulated Discord delivery failure, followed by successful delivery.
- Atomic persistence of leave-expiry and removal notification intents.
- Voluntary effective-date persistence and past-date rejection.
- Rejection of malformed, unsupported-scheme, and credential-bearing proof URLs.

### Verification status and boundaries

The latest branch head at the time of this report update is `bb72e2adcccd3bedbcd004a972f789ebbb22deb9`. GitHub Actions runs have been triggered for the follow-up commits; their final result must be checked before merge. The previous passing eight-test run predates these changes and is not evidence that this follow-up is verified.

The outbox provides durable **at-least-once** delivery. As with any external Discord send, if Discord accepts a message but the database acknowledgement fails, a retry can produce a duplicate. The outbox prevents permanent loss after ordinary transient failures but cannot provide exactly-once delivery across Discord and MySQL.

No production database or deployment was touched. MySQL connection configuration remains unchanged. The branch remains isolated from `main`.

### Policy questions intentionally not changed

- Approval currently suspends a member immediately even if the removal effective date is in the future. Whether suspension should instead occur only on the effective date is a business-policy decision, not safe to infer from the code.
- Any approved leave overlapping a quota period currently exempts that user for the full period. Partial-period proration versus full-period exemption requires confirmation of the intended quota policy.

**Merge status:** keep PR #1 in draft and do not merge until the latest CI run is green and the final diff has been reviewed.
