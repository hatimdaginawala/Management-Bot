import * as statisticsService from '../services/statistics.service.js';
import * as userService from '../services/user.service.js';
import * as attendanceService from '../services/attendance.service.js';
import * as reportService from '../services/report.service.js';
import * as auditRepo from '../db/repositories/auditLog.repository.js';
import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as leaveService from '../services/leave.service.js';
import * as noticeService from '../services/notice.service.js';
import * as strikeService from '../services/strike.service.js';
import * as strikeRepo from '../db/repositories/strike.repository.js';
import * as roleService from '../services/role.service.js';
import * as permissionRepo from '../db/repositories/permission.repository.js';
import * as removalRequestService from '../services/removalRequest.service.js';
import * as eventService from '../services/event.service.js';
import * as eventTypeService from '../services/eventType.service.js';
import * as blacklistService from '../services/blacklist.service.js';
import * as settingsService from '../services/settings.service.js';
import { SETTINGS_META, SETTINGS_GROUPS } from '../constants/settingsMeta.js';
import { NotFoundError } from '../utils/errors.js';


export async function botSettings(req, res) {
  const { rows } = await settingsService.describeSettings();
  const settings = rows.map((row) => ({
    ...row,
    group: SETTINGS_META[row.path]?.group || row.path.split('.')[0],
    label: SETTINGS_META[row.path]?.label || row.path,
    format: SETTINGS_META[row.path]?.format || 'string',
  }));
  res.json({ success: true, data: { groups: SETTINGS_GROUPS, settings } });
}
export async function updateBotSettings(req, res) {
  const actorId = req.dashboardAuth.session.discordId;
  const result = await settingsService.setSettings(actorId, req.body?.patch, { reason: req.body?.reason || null });
  res.json({ success: true, data: result });
}
export async function resetBotSetting(req, res) {
  const actorId = req.dashboardAuth.session.discordId;
  const path = req.body?.path;
  const value = await settingsService.resetSetting(actorId, path, { reason: req.body?.reason || 'Reset from dashboard' });
  res.json({ success: true, data: { path, value } });
}

export async function me(req, res) {
  const discordId = req.dashboardAuth.session.discordId;
  const [stats, profile, history, attendance, leaves, strikes] = await Promise.all([
    statisticsService.userStats(discordId),
    userService.getMemberProfile(discordId),
    userService.getMemberHistory(discordId, { limit: 30 }),
    attendanceService.getAttendanceHistory(discordId, { page: 1, pageSize: 12 }),
    leaveRepo.list({ discordId, page: 1, pageSize: 12 }),
    strikeRepo.historyForUser(discordId, { limit: 12 }),
  ]);
  res.json({ success: true, data: { stats, profile, history, attendance, leaves, strikes } });
}
export async function overview(req, res) {
  const kind = ['daily', 'weekly', 'monthly'].includes(req.query.period) ? req.query.period : 'weekly';
  const asOf = req.query.asOf ? new Date(req.query.asOf) : new Date();
  if (Number.isNaN(asOf.getTime())) return res.status(400).json({ success: false, error: { message: 'Invalid asOf date.' } });
  const [stats, members] = await Promise.all([
    statisticsService[kind + 'Stats']({ asOf, top: 8 }),
    statisticsService.memberBreakdown(),
  ]);
  res.json({ success: true, data: { stats, members } });
}
export async function reports(req, res) {
  const result = await reportService.listReports({ kind: req.query.kind, page: req.query.page, pageSize: req.query.pageSize });
  res.json({ success: true, data: result });
}
export async function report(req, res) {
  const result = await reportService.getReportById(req.params.id);
  res.json({ success: true, data: result });
}
export async function audit(req, res) {
  const result = await auditRepo.query({ page: req.query.page, pageSize: req.query.pageSize });
  res.json({ success: true, data: result });
}


// Member directory endpoints are deliberately separate from aggregate statistics.
export async function members(req, res) {
  const result = await userService.listMembers({
    status: req.query.status,
    roleKey: req.query.roleKey,
    quotaCategory: req.query.quotaCategory,
    hasStrikes: req.query.hasStrikes === undefined ? undefined : req.query.hasStrikes === 'true',
    onLeave: req.query.onLeave === undefined ? undefined : req.query.onLeave === 'true',
    search: req.query.search,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json({ success: true, data: result });
}

export async function member(req, res) {
  const profile = await userService.getMemberProfile(req.params.discordId);
  if (!profile) throw new NotFoundError('User', { discordId: req.params.discordId });
  res.json({ success: true, data: profile });
}

export async function memberHistory(req, res) {
  const history = await userService.getMemberHistory(req.params.discordId, { limit: req.query.limit });
  if (!history) throw new NotFoundError('User', { discordId: req.params.discordId });
  res.json({ success: true, data: history });
}


// Event operations. The authenticated Discord identity is always the actor/host.
export async function events(req, res) {
  const result = await eventService.listEvents({
    status: req.query.status,
    hostDiscordId: req.query.hostDiscordId,
    eventTypeKey: req.query.eventTypeKey,
    from: req.query.from ? new Date(req.query.from) : undefined,
    to: req.query.to ? new Date(req.query.to) : undefined,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json({ success: true, data: result });
}

export async function eventOptions(req, res) {
  const [eventTypes, members] = await Promise.all([
    eventTypeService.listEventTypes(),
    userService.listMembers({ status: 'ACTIVE', search: req.query.search, page: 1, pageSize: 25 }),
  ]);
  const cohosts = members.items
    .filter((user) => user.discord_id && user.discord_id !== req.dashboardAuth.session.discordId)
    .map((user) => ({
      discord_id: user.discord_id,
      discord_username: user.discord_username,
      roblox_username: user.roblox_username,
      roblox_display_name: user.roblox_display_name,
    }));
  res.json({ success: true, data: { eventTypes, cohosts } });
}

export async function event(req, res) {
  const result = await eventService.getEvent(req.params.id);
  res.json({ success: true, data: result });
}

export async function createEvent(req, res) {
  const actorId = req.dashboardAuth.session.discordId;
  const result = await eventService.createEvent(actorId, {
    eventTypeKey: req.body.eventTypeKey,
    attendees: req.body.attendees,
    cohost: req.body.cohost,
    proofUrl: req.body.proofUrl,
    notes: req.body.notes,
  });
  res.status(201).json({ success: true, data: result });
}

export async function approveEvent(req, res) {
  const result = await eventService.approveEvent(req.dashboardAuth.session.discordId, req.params.id);
  res.json({ success: true, data: result });
}

export async function rejectEvent(req, res) {
  const result = await eventService.rejectEvent(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

export async function cancelEvent(req, res) {
  const result = await eventService.cancelEvent(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

export async function updateEvent(req, res) {
  const result = await eventService.updateEvent(req.dashboardAuth.session.discordId, req.params.id, {
    proofUrl: req.body.proofUrl,
    notes: req.body.notes,
    attendees: req.body.attendees,
  });
  res.json({ success: true, data: result });
}

// Attendance operations. Mutations never accept actorId from request payloads.
export async function attendance(req, res) {
  const result = await attendanceService.listAttendance({
    userDiscordId: req.query.userDiscordId,
    eventId: req.query.eventId,
    eventTypeKey: req.query.eventTypeKey,
    from: req.query.from ? new Date(req.query.from) : undefined,
    to: req.query.to ? new Date(req.query.to) : undefined,
    includeInactive: req.query.includeInactive === 'true',
    active: req.query.active === undefined ? undefined : req.query.active === 'true',
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json({ success: true, data: result });
}

export async function attendanceHistory(req, res) {
  const result = await attendanceService.getAttendanceHistory(req.params.discordId, {
    page: req.query.page,
    pageSize: req.query.pageSize,
    limit: req.query.limit,
  });
  res.json({ success: true, data: result });
}

export async function attendanceStats(req, res) {
  const result = await attendanceService.attendanceStats({
    mode: req.query.mode,
    from: req.query.from ? new Date(req.query.from) : undefined,
    to: req.query.to ? new Date(req.query.to) : undefined,
    limit: req.query.limit,
  });
  res.json({ success: true, data: result });
}

export async function addAttendance(req, res) {
  const result = await attendanceService.addManualAttendance(req.dashboardAuth.session.discordId, {
    eventId: req.body.eventId,
    userDiscordId: req.body.userDiscordId,
    reason: req.body.reason,
  });
  res.status(201).json({ success: true, data: result });
}

export async function removeAttendance(req, res) {
  const result = await attendanceService.removeManualAttendance(req.dashboardAuth.session.discordId, {
    eventId: req.body.eventId,
    userDiscordId: req.body.userDiscordId,
    reason: req.body.reason,
  });
  res.json({ success: true, data: result });
}


// Leave management. Self-service requests are always bound to the signed-in user.
export async function leaves(req, res) {
  const result = await leaveService.listLeaves({
    status: req.query.status,
    discordId: req.query.discordId,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json({ success: true, data: result });
}

export async function createLeave(req, res) {
  const result = await leaveService.createLeaveRequest(req.dashboardAuth.session.discordId, {
    startAt: req.body.startAt ? new Date(req.body.startAt) : null,
    endAt: req.body.endAt ? new Date(req.body.endAt) : null,
    reason: req.body.reason,
    notes: req.body.notes,
  });
  res.status(201).json({ success: true, data: result });
}

export async function approveLeave(req, res) {
  const result = await leaveService.approveLeave(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

export async function rejectLeave(req, res) {
  const result = await leaveService.rejectLeave(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

export async function endLeave(req, res) {
  const result = await leaveService.endLeave(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}


// Notices
export async function notices(req, res) {
  const result = await noticeService.listNotices({
    status: req.query.status,
    discordId: req.query.discordId,
    type: req.query.type,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json({ success: true, data: result });
}

export async function createNotice(req, res) {
  const result = await noticeService.createNotice(req.dashboardAuth.session.discordId, {
    targetDiscordId: req.body.targetDiscordId,
    type: req.body.type,
    reason: req.body.reason,
    startAt: req.body.startAt ? new Date(req.body.startAt) : null,
    endAt: req.body.endAt ? new Date(req.body.endAt) : null,
    grantsQuotaExemption: req.body.grantsQuotaExemption,
    notes: req.body.notes,
  });
  res.status(201).json({ success: true, data: result });
}

export async function cancelNotice(req, res) {
  const result = await noticeService.cancelNotice(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

// Strikes
export async function activeStrikes(req, res) {
  const result = await strikeService.getActiveStrikes(req.params.discordId);
  res.json({ success: true, data: result });
}

export async function strikeHistory(req, res) {
  const result = await strikeService.getStrikeHistory(req.params.discordId, { limit: req.query.limit });
  res.json({ success: true, data: result });
}

export async function issueStrike(req, res) {
  const result = await strikeService.issueManualStrike(req.dashboardAuth.session.discordId, {
    targetDiscordId: req.body.targetDiscordId,
    reason: req.body.reason,
  });
  res.status(201).json({ success: true, data: result });
}

export async function removeStrike(req, res) {
  const result = await strikeService.removeStrike(req.dashboardAuth.session.discordId, req.params.id, { reason: req.body.reason });
  res.json({ success: true, data: result });
}

export async function recoverStrike(req, res) {
  const result = await strikeService.recoverStrike(req.dashboardAuth.session.discordId, req.params.id, {
    reason: req.body.reason,
    periodKey: req.body.periodKey,
  });
  res.json({ success: true, data: result });
}


// Role administration. All changes go through roleService's hierarchy and audit checks.
export async function roles(req, res) {
  const [items, permissions] = await Promise.all([
    roleService.listRoles({ includeInactive: req.query.includeInactive === 'true' }),
    permissionRepo.list(),
  ]);
  res.json({ success: true, data: { items, permissions } });
}
export async function assignRole(req, res) {
  const result = await roleService.assignRole(req.dashboardAuth.session.discordId, req.body.discordId, req.body.roleKey, { reason: req.body.reason });
  res.status(result.assigned ? 201 : 200).json({ success: true, data: result });
}
export async function removeRole(req, res) {
  const result = await roleService.removeRole(req.dashboardAuth.session.discordId, req.body.discordId, req.body.roleKey, { reason: req.body.reason });
  res.json({ success: true, data: result });
}


export async function createRole(req, res) {
  const result = await roleService.createRole(req.dashboardAuth.session.discordId, {
    key: req.body.key,
    name: req.body.name,
    description: req.body.description,
    permissions: req.body.permissions,
    priority: req.body.priority,
    quotaCategory: req.body.quotaCategory,
  });
  res.status(201).json({ success: true, data: result });
}
export async function editRole(req, res) {
  const patch = {};
  for (const key of ['name', 'description', 'permissions', 'priority', 'quotaCategory', 'active']) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }
  const result = await roleService.editRole(req.dashboardAuth.session.discordId, req.params.key, patch);
  res.json({ success: true, data: result });
}


// Removal requests. Reviewer identity is always taken from the authenticated session.
export async function removalRequests(req, res) {
  const result = await removalRequestService.listPendingRemovals({
    page: req.query.page,
    pageSize: req.query.pageSize,
    reason: req.query.reason || null,
  });
  res.json({ success: true, data: result });
}
export async function approveRemovalRequest(req, res) {
  const result = await removalRequestService.approveRemoval(
    req.dashboardAuth.session.discordId,
    req.params.id,
    { reason: req.body.reason, effectiveAt: req.body.effectiveAt || null }
  );
  res.json({ success: true, data: result });
}
export async function dismissRemovalRequest(req, res) {
  const result = await removalRequestService.dismissRemoval(
    req.dashboardAuth.session.discordId,
    req.params.id,
    { reason: req.body.reason }
  );
  res.json({ success: true, data: result });
}


export async function permissionCatalogue(req, res) {
  const permissions = await permissionRepo.list();
  res.json({ success: true, data: { permissions } });
}

 
// Global blacklist administration. Actor identity is derived from the authenticated Discord session.
export async function blacklist(req, res) {
  const items = await blacklistService.list();
  res.json({ success: true, data: items });
}
export async function addBlacklist(req, res) {
  const result = await blacklistService.add({
    discordId: req.body.discordId,
    discordUsername: req.body.discordUsername || null,
    reason: req.body.reason,
    actorId: req.dashboardAuth.session.discordId,
  });
  res.status(201).json({ success: true, data: result });
}
export async function removeBlacklist(req, res) {
  const result = await blacklistService.remove({
    discordId: req.params.discordId,
    actorId: req.dashboardAuth.session.discordId,
    reason: req.body.reason || null,
  });
  res.json({ success: true, data: result });
}
