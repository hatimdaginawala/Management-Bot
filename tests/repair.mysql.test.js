import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

import { db } from '../src/db/client.js';
import * as userRepo from '../src/db/repositories/user.repository.js';
import * as attendanceRepo from '../src/db/repositories/attendance.repository.js';
import * as leaveRepo from '../src/db/repositories/leave.repository.js';
import * as eventService from '../src/services/event.service.js';
import { evaluatePeriod } from '../src/services/quotaEvaluation.service.js';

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
});
