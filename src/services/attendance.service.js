import * as attendanceRepo from '../db/repositories/attendance.repository.js';
import * as userRepo from '../db/repositories/user.repository.js';
import * as eventRepo from '../db/repositories/event.repository.js';
import { audit } from '../utils/audit.js';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from '../utils/errors.js';
import logger from '../config/logger.js';
import { db } from '../db/client.js';

/**
 * Attendance service. Public API unchanged.
 */

// ============================================================
//  Reads
// ============================================================

export async function listAttendance({
  userDiscordId,
  eventId,
  eventTypeKey,
  from,
  to,
  includeInactive = false,
  active,
  page = 1,
  pageSize = 50,
} = {}) {
  page = Math.max(1, Number(page) || 1);
  pageSize = Math.min(200, Math.max(1, Number(pageSize) || 50));

  const { items, total } = await attendanceRepo.list({
    userDiscordId,
    eventId,
    eventTypeKey,
    from,
    to,
    includeInactive,
    active,
    page,
    pageSize,
  });

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getAttendanceHistory(discordId, {
  page = 1,
  pageSize = 50,
  limit,
} = {}) {
  const user = await userRepo.findByDiscordId(discordId);
  if (!user) throw new NotFoundError('User', { discordId });

  page = Math.max(1, Number(page) || 1);
  pageSize = Math.min(200, Math.max(1, Number(limit ?? pageSize) || 50));
  const result = await attendanceRepo.historyForDiscordId(discordId, { page, pageSize });

  return {
    user,
    records: result.items,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
    activeCount: result.activeCount,
    inactiveCount: result.inactiveCount,
  };
}

export async function attendanceStats({
  mode = 'total',
  from,
  to,
  limit = 10,
} = {}) {
  limit = Math.min(100, Math.max(1, Number(limit) || 10));

  if (mode === 'total') {
    const counts = await attendanceRepo.distinctCountsInRange({ from, to });
    return { mode, total: counts.total };
  }

  if (mode === 'byUser') {
    const rows = await attendanceRepo.topAttendeesInRange({ from, to, limit });
    // Repo returns { discordId, count }
    return { mode, rows };
  }

  if (mode === 'byType') {
    const rows = await attendanceRepo.countByTypeInRange({ from, to });
    // Repo returns { typeKey, count }
    return { mode, rows: rows.map((r) => ({ _id: r.typeKey, count: r.count })) };
  }

  if (mode === 'byWeek') {
    const rows = await attendanceRepo.countByIsoWeekInRange({ from, to, limit });
    return {
      mode,
      rows: rows.map((r) => ({
        _id: { year: r.year, week: r.week },
        count: r.count,
      })),
    };
  }

  throw new ValidationError('Unknown stats mode: ' + mode);
}

// ============================================================
//  Manual writes
// ============================================================

export async function addManualAttendance(actorDiscordId, {
  eventId,
  userDiscordId,
  reason = null,
} = {}) {
  if (!eventId) throw new ValidationError('eventId is required.');
  if (!userDiscordId) throw new ValidationError('userDiscordId is required.');
  if (reason !== null && typeof reason !== 'string') {
    throw new ValidationError('reason must be a string or null.');
  }

  const [event, user] = await Promise.all([
    eventRepo.findById(eventId),
    userRepo.findByDiscordId(userDiscordId),
  ]);
  if (!event) throw new NotFoundError('Event', { id: String(eventId) });
  if (!user) throw new NotFoundError('User', { discordId: userDiscordId });

  if (event.host_discord_id === userDiscordId) {
    throw new ValidationError('The host cannot be added as an attendee.');
  }

  const record = await db.transaction(async (trx) => {
    const currentEvent = await trx('events').where({ id: event.id }).forUpdate().first();
    if (!currentEvent) throw new NotFoundError('Event', { id: String(eventId) });
    if (currentEvent.status !== 'APPROVED') {
      throw new ConflictError('Attendance can only be added to APPROVED events.');
    }
    return attendanceRepo.upsertManual({
      eventId: currentEvent.id,
      eventTypeKey: currentEvent.event_type_key,
      userId: user.id,
      discordId: user.discord_id,
      robloxId: user.roblox_id ?? null,
      eventAt: currentEvent.created_at,
      addedBy: actorDiscordId,
      reason,
    }, trx);
  });

  await audit({
    actorId: actorDiscordId,
    action: 'attendance.manual_added',
    category: 'ATTENDANCE',
    targetType: 'Attendance',
    targetId: record.id,
    after: {
      eventId: event.id,
      userDiscordId,
      status: 'MANUAL_ADDED',
    },
    reason,
  });

  logger.info(
    { actorDiscordId, userDiscordId, eventId: event.id },
    'Manual attendance added'
  );

  return record;
}

export async function removeManualAttendance(actorDiscordId, {
  eventId,
  userDiscordId,
  reason,
} = {}) {
  if (!eventId) throw new ValidationError('eventId is required.');
  if (!userDiscordId) throw new ValidationError('userDiscordId is required.');
  if (!reason || reason.trim().length < 3) {
    throw new ValidationError('A reason is required to remove attendance.');
  }

  const [event, user] = await Promise.all([
    eventRepo.findById(eventId),
    userRepo.findByDiscordId(userDiscordId),
  ]);
  if (!event) throw new NotFoundError('Event', { id: String(eventId) });
  if (!user) throw new NotFoundError('User', { discordId: userDiscordId });

  // Find the row to determine if it exists.
  const { items } = await attendanceRepo.list({
    userDiscordId,
    eventId: event.id,
    includeInactive: true,
    pageSize: 1,
  });
  const existing = items[0];
  if (!existing) {
    throw new NotFoundError('Attendance record', {
      eventId: String(eventId),
      userDiscordId,
    });
  }

  // Already inactive → no-op
  if (!existing.active) return existing;

  const removed = await db.transaction(async (trx) => {
    const currentEvent = await trx('events').where({ id: event.id }).forUpdate().first();
    if (!currentEvent) throw new NotFoundError('Event', { id: String(eventId) });
    return attendanceRepo.deactivate(event.id, user.id, {
      removedBy: actorDiscordId,
      reason: reason.trim(),
    }, trx);
  });
  if (!removed) {
    const current = await attendanceRepo.list({
      userDiscordId,
      eventId: event.id,
      includeInactive: true,
      pageSize: 1,
    });
    return current.items[0] ?? existing;
  }

  await audit({
    actorId: actorDiscordId,
    action: 'attendance.manual_removed',
    category: 'ATTENDANCE',
    targetType: 'Attendance',
    targetId: existing.id,
    before: { active: true, status: 'PRESENT' },
    after: { active: false, status: 'MANUAL_REMOVED' },
    reason: reason.trim(),
  });

  const { items: after } = await attendanceRepo.list({
    userDiscordId,
    eventId: event.id,
    includeInactive: true,
    pageSize: 1,
  });
  return after[0];
}

// ============================================================
//  Convenience reads used by other services
// ============================================================

export async function countAttendanceForUser(userId, { from, to } = {}) {
  return attendanceRepo.countActiveForUserInRange(userId, { from, to });
}

export async function countAttendanceForEvent(eventId) {
  return attendanceRepo.countActiveForEvent(eventId);
}

