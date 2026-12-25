import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db/client.js';
import * as userRepo from '../src/db/repositories/user.repository.js';
import * as attendanceRepo from '../src/db/repositories/attendance.repository.js';
import * as leaveRepo from '../src/db/repositories/leave.repository.js';
import * as eventService from '../src/services/event.service.js';
import { evaluatePeriod } from '../src/services/quotaEvaluation.service.js';
import * as quotaPeriodService from '../src/services/quotaPeriod.service.js';
import { issueQuotaStrike } from '../src/services/strike.service.js';
import * as removalRequestService from '../src/services/removalRequest.service.js';
import * as roleAssignmentRepo from '../src/db/repositories/roleAssignment.repository.js';
import * as strikeRepo from '../src/db/repositories/strike.repository.js';
import * as notificationOutboxRepo from '../src/db/repositories/notificationOutbox.repository.js';

const runId = Date.now().toString(36);
let eventTypeId;

async function makeUser(suffix, options = {}) {
  return userRepo.create({
    discordId: 'repair-' + runId + '-' + suffix,
    discordUsername: 'repair-' + suffix,
    status: 'ACTIVE',
    quotaCategory: 'NONE',
    ...options,
  });
}

async function makeEvent(host, status = 'APPROVED') {
  const [id] = await db('events').insert({
    host_user_id: host.id,
    host_discord_id: host.discord_id,
    host_discord_username: host.discord_username,
    event_type_id: eventTypeId,
    event_type_key: 'repair-test',
    proof_url: 'https://example.com/proof',
    status,
    created_by: host.discord_id,
    cooldown_anchor: new Date(),
  });
  return id;
}

before(async () => {
  await db.raw('SELECT 1');
  const [id] = await db('event_types').insert({
    key: 'repair-test-' + runId,
    name: 'Repair Test',
    description: 'Isolated integration fixture',
    counts_for_quota: true,
    active: true,
    created_by: 'test',
  });
  eventTypeId = id;
});

after(async () => {
  await db.destroy();
});

test('weekly attendance aggregation includes records beyond the old 200-row cap', async () => {
  const host = await makeUser('weekly-host');
  const eventId = await makeEvent(host);
  const users = [];
  for (let i = 0; i < 205; i++) users.push(await makeUser('weekly-' + i));

  await db('attendance').insert(users.map((user) => ({
    event_id: eventId,
    event_type_key: 'repair-test',
    user_id: user.id,
    discord_id: user.discord_id,
    event_at: new Date('2026-12-21T10:00:00.000Z'),
    status: 'PRESENT',
    active: true,
  })));

  const rows = await attendanceRepo.countByIsoWeekInRange({
    from: new Date('2026-12-21T00:00:00.000Z'),
    to: new Date('2026-12-29T00:00:00.000Z'),
  });
  assert.equal(rows.reduce((sum, row) => sum + row.count, 0), 205);
});

test('manual attendance upsert reactivates the unique row without duplication', async () => {
  const host = await makeUser('upsert-host');
  const attendee = await makeUser('upsert-attendee');
  const eventId = await makeEvent(host);

  const data = {
    eventId,
    eventTypeKey: 'repair-test',
    userId: attendee.id,
    discordId: attendee.discord_id,
    eventAt: new Date(),
    addedBy: 'test-admin',
    reason: 'integration test',
  };

  await attendanceRepo.upsertManual(data);
  assert.equal(await attendanceRepo.deactivate(eventId, attendee.id, {
    removedBy: 'test-admin',
    reason: 'temporary removal',
  }), true);
  const restored = await attendanceRepo.upsertManual(data);

  const rows = await db('attendance').where({
    event_id: eventId,
    user_id: attendee.id,
  });
  assert.equal(rows.length, 1);
  assert.equal(Boolean(restored.active), true);
  assert.equal(restored.status, 'MANUAL_ADDED');
});

test('event approval and cancellation preserve attendance history', async () => {
  const host = await makeUser('event-host');
  const attendee = await makeUser('event-attendee');
  const eventId = await makeEvent(host, 'PENDING');

  await db('event_attendees').insert({
    event_id: eventId,
    discord_id: attendee.discord_id,
    resolved_user_id: attendee.id,
    is_verified: true,
  });

  await eventService.approveEvent('test-admin', eventId);
  let rows = await db('attendance').where({ event_id: eventId, user_id: attendee.id });
  assert.equal(rows.length, 1);
  assert.equal(Boolean(rows[0].active), true);

  await eventService.cancelEvent('test-admin', eventId, { reason: 'integration test' });
  rows = await db('attendance').where({ event_id: eventId, user_id: attendee.id });
  assert.equal(rows.length, 1);
  assert.equal(Boolean(rows[0].active), false);
  assert.equal(rows[0].status, 'MANUAL_REMOVED');
});

test('concurrent leave expiry claims each due leave only once', async () => {
  const user = await makeUser('leave-expiry');
  const now = new Date();
  const [leaveId] = await db('leaves').insert({
    user_id: user.id,
    discord_id: user.discord_id,
    start_at: new Date(now.getTime() - 3 * 86_400_000),
    end_at: new Date(now.getTime() - 86_400_000),
    reason: 'integration test',
    status: 'APPROVED',
  });

  const [first, second] = await Promise.all([
    leaveRepo.expireDueWithRows(now),
    leaveRepo.expireDueWithRows(now),
  ]);
  const claimed = [...first, ...second].filter((leave) => leave.id === leaveId);
  assert.equal(claimed.length, 1);
  const saved = await db('leaves').where({ id: leaveId }).first();
  assert.equal(saved.status, 'EXPIRED');
  const notice = await db('notification_outbox').where({ dedupe_key: 'leave-expired:' + leaveId }).first();
  assert.ok(notice, 'leave expiry notification intent should be committed with expiry');
  assert.equal(notice.status, 'PENDING');
});

test('quota dry-run calculates results without writing quota results, strikes or closing the period', async () => {
  const user = await makeUser('quota-dry-run', { quotaCategory: 'STAFF' });
  const periodKey = '2099-W01';
  const [policyId] = await db('quota_policies').insert({
    category: 'STAFF',
    metric: 'HOSTED_EVENTS',
    amount: 2,
    period_kind: 'WEEKLY',
    effective_from: new Date('2098-12-01T00:00:00.000Z'),
    active: true,
    recovery_multiplier: 2,
    created_by: 'test',
  });
  const [periodId] = await db('quota_periods').insert({
    period_key: periodKey,
    start_at: new Date('2098-12-29T00:00:00.000Z'),
    end_at: new Date('2099-01-05T00:00:00.000Z'),
    status: 'OPEN',
  });
  await db('quota_period_policies').insert({
    quota_period_id: periodId,
    policy_id: policyId,
    category: 'STAFF',
    metric: 'HOSTED_EVENTS',
    amount: 2,
    recovery_multiplier: 2,
  });

  const result = await evaluatePeriod(periodKey, { dryRun: true });
  assert.equal(result.status, 'DRY_RUN');
  assert.equal(result.strikesIssued, 1);

  const quotaRows = await db('quota_results').where({ period_id: periodId, user_id: user.id });
  const strikeRows = await db('strikes').where({ user_id: user.id });
  const period = await db('quota_periods').where({ id: periodId }).first();
  assert.equal(quotaRows.length, 0);
  assert.equal(strikeRows.length, 0);
  assert.equal(period.status, 'OPEN');
  await userRepo.updateById(user.id, { status: 'INACTIVE' });
});

test('quota recovery is committed atomically with its result marker', async () => {
  const user = await makeUser('quota-recovery', { quotaCategory: 'STAFF' });
  const periodKey = '2099-W03';
  const [policyId] = await db('quota_policies').insert({
    category: 'STAFF',
    metric: 'HOSTED_EVENTS',
    amount: 2,
    period_kind: 'WEEKLY',
    effective_from: new Date('2098-12-01T00:00:00.000Z'),
    active: true,
    recovery_multiplier: 2,
    created_by: 'test',
  });
  const [periodId] = await db('quota_periods').insert({
    period_key: periodKey,
    start_at: new Date('2099-01-12T00:00:00.000Z'),
    end_at: new Date('2099-01-19T00:00:00.000Z'),
    status: 'OPEN',
  });
  await db('quota_period_policies').insert({
    quota_period_id: periodId,
    policy_id: policyId,
    category: 'STAFF',
    metric: 'HOSTED_EVENTS',
    amount: 2,
    recovery_multiplier: 2,
  });
  await db('events').insert(Array.from({ length: 4 }, (_, index) => ({
    host_user_id: user.id,
    host_discord_id: user.discord_id,
    host_discord_username: user.discord_username,
    event_type_id: eventTypeId,
    event_type_key: 'repair-test',
    proof_url: 'https://example.com/proof-' + index,
    status: 'APPROVED',
    created_by: user.discord_id,
    cooldown_anchor: new Date('2099-01-13T10:00:00.000Z'),
  })));
  const [strikeId] = await db('strikes').insert({
    user_id: user.id,
    discord_id: user.discord_id,
    type: 'MANUAL',
    reason: 'recoverable test strike',
    issued_by: 'test-admin',
    status: 'ACTIVE',
    issued_at: new Date('2098-12-01T00:00:00.000Z'),
  });

  const result = await evaluatePeriod(periodKey);
  const savedStrike = await db('strikes').where({ id: strikeId }).first();
  const savedResult = await db('quota_results').where({
    period_id: periodId,
    user_id: user.id,
    category: 'STAFF',
  }).first();

  assert.equal(result.status, 'EVALUATED', JSON.stringify(result));
  assert.equal(result.recoveriesApplied, 1);
  assert.equal(savedStrike.status, 'RECOVERED');
  assert.equal(Boolean(savedResult.recovery_applied), true);
  assert.equal(savedResult.recoveries_count, 1);
});

test('quota strike threshold creates one removal request and removal application is atomic', async () => {
  const user = await makeUser('removal-flow', { quotaCategory: 'STAFF' });
  await db('strikes').insert([
    {
      user_id: user.id,
      discord_id: user.discord_id,
      type: 'MANUAL',
      reason: 'first test strike',
      issued_by: 'test-admin',
      status: 'ACTIVE',
    },
    {
      user_id: user.id,
      discord_id: user.discord_id,
      type: 'MANUAL',
      reason: 'second test strike',
      issued_by: 'test-admin',
      status: 'ACTIVE',
    },
  ]);

  const period = { periodKey: '2099-W02' };
  const first = await issueQuotaStrike({
    user,
    period,
    reason: 'missed test quota',
  });
  const second = await issueQuotaStrike({
    user,
    period,
    reason: 'retry test quota',
  });
  assert.equal(first.created, true);
  assert.equal(second.created, false);

  const strikesBeforeRemoval = await db('strikes').where({
    user_id: user.id,
    status: 'ACTIVE',
  });
  assert.equal(strikesBeforeRemoval.length, 3);

  const pending = await db('removal_requests').where({
    user_id: user.id,
    status: 'PENDING',
  });
  assert.equal(pending.length, 1);

  const roleKey = 'repair-' + runId;
  const [roleId] = await db('roles').insert({
    key: roleKey,
    name: 'Repair Test Role',
    description: 'Integration fixture',
    permissions: JSON.stringify([]),
    priority: 1,
    quota_category: 'STAFF',
    kind: 'CUSTOM',
    is_permanent: false,
    is_editable: true,
    is_deletable: true,
    active: true,
    created_by: 'test',
  });
  await db('role_assignments').insert({
    user_id: user.id,
    discord_id: user.discord_id,
    role_id: roleId,
    role_key: roleKey,
    assigned_by: 'test',
    active: true,
  });

  const effectiveAt = new Date(Date.now() + 4 * 86_400_000);
  await removalRequestService.approveRemoval('test-admin', pending[0].id, {
    effectiveAt,
    reason: 'integration approval',
  });
  await db('removal_requests')
    .where({ id: pending[0].id })
    .update({ removal_effective_at: new Date(Date.now() - 1000) });

  const applied = await removalRequestService.applyRemoval(pending[0].id, {
    actorId: 'test-system',
  });
  assert.equal(applied.applied, true);

  const savedUser = await db('users').where({ id: user.id }).first();
  const savedRole = await db('role_assignments').where({
    user_id: user.id,
    role_id: roleId,
  }).first();
  const savedStrikes = await db('strikes').where({ user_id: user.id, status: 'ACTIVE' });
  const savedRequest = await db('removal_requests').where({ id: pending[0].id }).first();

  assert.equal(savedUser.status, 'LEFT_ROBLOX_GROUP');
  assert.equal(savedUser.quota_category, 'NONE');
  assert.equal(Boolean(savedRole.active), false);
  assert.equal(savedStrikes.length, 0);
  assert.ok(savedRequest.applied_at);
  const removalNotice = await db('notification_outbox')
    .where({ dedupe_key: 'removal-applied-dm:' + pending[0].id })
    .first();
  assert.ok(removalNotice, 'removal notification intent should be committed with removal');
});

test('expiration sweep clears temporary quota exemptions but preserves permanent ones', async () => {
  const expired = await makeUser('expexp', {
    quotaExempt: true,
    quotaExemptUntil: new Date(Date.now() - 60_000),
    quotaExemptReason: 'temporary test exemption',
  });
  const permanent = await makeUser('permexp', {
    quotaExempt: true,
    quotaExemptUntil: null,
    quotaExemptReason: 'permanent test exemption',
  });

  const affected = await userRepo.expireQuotaExemptions(new Date());
  assert.equal(affected, 1);

  const expiredRow = await db('users').where({ id: expired.id }).first();
  const permanentRow = await db('users').where({ id: permanent.id }).first();
  assert.equal(Boolean(expiredRow.quota_exempt), false);
  assert.equal(expiredRow.quota_exempt_until, null);
  assert.equal(expiredRow.quota_exempt_reason, null);
  assert.equal(Boolean(permanentRow.quota_exempt), true);
  assert.equal(permanentRow.quota_exempt_reason, 'permanent test exemption');
});


test('self-service leave cancellation rejects a different requester', async () => {
  const owner = await makeUser('leave-owner');
  const other = await makeUser('leave-other');
  const [leaveId] = await db('leaves').insert({
    user_id: owner.id,
    discord_id: owner.discord_id,
    start_at: new Date(Date.now() + 86_400_000),
    end_at: new Date(Date.now() + 2 * 86_400_000),
    reason: 'ownership test',
    status: 'PENDING',
  });

  const denied = await leaveRepo.cancelAtomic(leaveId, {
    reason: 'unauthorized attempt',
    requesterDiscordId: other.discord_id,
  });
  assert.equal(denied, null);
  const cancelled = await leaveRepo.cancelAtomic(leaveId, {
    reason: 'owner cancellation',
    requesterDiscordId: owner.discord_id,
  });
  assert.equal(cancelled.status, 'CANCELLED');
});

test('concurrent role assignment requests produce one active assignment', async () => {
  const user = await makeUser('role-race');
  const [roleId] = await db('roles').insert({
    key: 'repair-role-race-' + runId,
    name: 'Repair Role Race',
    description: 'Concurrent assignment fixture',
    permissions: JSON.stringify([]),
    priority: 1,
    quota_category: 'STAFF',
    kind: 'CUSTOM',
    is_permanent: false,
    is_editable: true,
    is_deletable: true,
    active: true,
    created_by: 'test',
  });
  const input = {
    userId: user.id,
    discordId: user.discord_id,
    roleId,
    roleKey: 'repair-role-race-' + runId,
    assignedBy: 'test',
  };
  await Promise.all([
    roleAssignmentRepo.ensureActive(input),
    roleAssignmentRepo.ensureActive(input),
  ]);
  const rows = await db('role_assignments').where({
    user_id: user.id,
    role_id: roleId,
    active: true,
  });
  assert.equal(rows.length, 1);
});

test('concurrent quota strike requests create one strike for a user and period', async () => {
  const user = await makeUser('strike-race');
  const input = {
    userId: user.id,
    discordId: user.discord_id,
    quotaPeriodKey: '2099-W40',
    reason: 'concurrent quota strike test',
    issuedBy: 'test',
  };
  const outcomes = await Promise.all([
    strikeRepo.ensureQuotaStrike(input),
    strikeRepo.ensureQuotaStrike(input),
  ]);
  assert.equal(outcomes.filter((item) => item.created).length, 1);
  const rows = await db('strikes').where({
    user_id: user.id,
    type: 'QUOTA_MISSED',
    quota_period_key: input.quotaPeriodKey,
  });
  assert.equal(rows.length, 1);
});

test('retrying a closed quota period repairs a missing successor period', async () => {
  const periodKey = '2099-W40';
  const [periodId] = await db('quota_periods').insert({
    period_key: periodKey,
    start_at: new Date('2099-09-28T00:00:00.000Z'),
    end_at: new Date('2099-10-05T00:00:00.000Z'),
    status: 'CLOSED',
    closed_at: new Date('2099-10-05T00:00:00.000Z'),
  });
  const result = await evaluatePeriod(periodKey);
  assert.equal(result.status, 'ALREADY_CLOSED');
  const successor = await db('quota_periods').where({ period_key: '2099-W41' }).first();
  assert.ok(successor, 'successor period should be created on retry');
  assert.equal(successor.status, 'OPEN');
  assert.ok(periodId);
});


test('a stale quota worker cannot release a lock acquired by a newer worker', async () => {
  const periodKey = '2099-W42';
  await db('quota_periods').insert({
    period_key: periodKey,
    start_at: new Date('2099-10-12T00:00:00.000Z'),
    end_at: new Date('2099-10-19T00:00:00.000Z'),
    status: 'OPEN',
  });
  const first = await quotaPeriodService.acquireClosingLock(periodKey);
  assert.ok(first?.closingToken);
  await quotaPeriodService.reopenStaleClosingLock(periodKey, new Date(Date.now() + 60_000));
  const second = await quotaPeriodService.acquireClosingLock(periodKey);
  assert.ok(second?.closingToken);
  assert.notEqual(first.closingToken, second.closingToken);

  assert.equal(await quotaPeriodService.releaseClosingLock(periodKey, first.closingToken), false);
  const stillOwned = await db('quota_periods').where({ period_key: periodKey }).first();
  assert.equal(stillOwned.status, 'CLOSING');
  assert.equal(stillOwned.closing_token, second.closingToken);
  assert.equal(await quotaPeriodService.releaseClosingLock(periodKey, second.closingToken), true);
});


test('notification outbox persists retry state and successful delivery state', async () => {
  const suffix = 'outbox-' + runId;
  await db.transaction(async (trx) => {
    await notificationOutboxRepo.enqueue(trx, {
      dedupeKey: suffix,
      notificationType: 'CHANNEL',
      payload: { channelId: 'test-channel', content: 'Outbox delivery test' },
      nextAttemptAt: new Date(Date.now() - 5_000),
    });
  });

  const firstClaim = await notificationOutboxRepo.claimDue(50, new Date());
  const claimed = firstClaim.find((item) => item.dedupe_key === suffix);
  assert.ok(claimed, 'outbox item should be claimable');
  assert.equal(claimed.attempts, 1);

  await notificationOutboxRepo.markFailed(claimed.id, claimed.attempts, new Error('temporary Discord failure'));
  let row = await db('notification_outbox').where({ dedupe_key: suffix }).first();
  assert.equal(row.status, 'PENDING');
  assert.equal(row.attempts, 1);
  assert.ok(row.last_error.includes('temporary Discord failure'));

  await db('notification_outbox').where({ dedupe_key: suffix }).update({
    next_attempt_at: new Date(Date.now() - 1000),
  });
  const secondClaim = await notificationOutboxRepo.claimDue(50, new Date());
  const reclaimed = secondClaim.find((item) => item.dedupe_key === suffix);
  assert.ok(reclaimed, 'failed item should be claimable again');
  assert.equal(reclaimed.attempts, 2);
  await notificationOutboxRepo.markSent(reclaimed.id);
  row = await db('notification_outbox').where({ dedupe_key: suffix }).first();
  assert.equal(row.status, 'SENT');
  assert.ok(row.sent_at);
});

test('voluntary departure preserves a validated requested effective date', async () => {
  const user = await makeUser('voluntary-date');
  const effectiveAt = new Date(Date.now() + 5 * 86_400_000);
  const request = await removalRequestService.createVoluntary(user.discord_id, {
    reason: 'Planned voluntary departure',
    effectiveAt,
  });
  assert.ok(request.removal_effective_at);
  assert.ok(Math.abs(new Date(request.removal_effective_at).getTime() - effectiveAt.getTime()) < 1000);

  await assert.rejects(
    removalRequestService.createVoluntary(user.discord_id, {
      reason: 'Past date should fail',
      effectiveAt: new Date(Date.now() - 60_000),
    }),
    /past/
  );
});

test('event proof URL validation rejects malformed, unsupported and credential URLs', async () => {
  for (const proofUrl of ['https://', 'https://not a host', 'ftp://example.com/proof', 'https://user:pass@example.com/proof']) {
    await assert.rejects(
      eventService.createEvent('unregistered-test-user', {
        eventTypeKey: 'repair-test',
        proofUrl,
        attendees: [{ discordId: 'another-test-user' }],
      }),
      /Proof URL/
    );
  }
});
