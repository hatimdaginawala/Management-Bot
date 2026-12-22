import * as statisticsService from '../services/statistics.service.js';
import * as userService from '../services/user.service.js';
import * as attendanceService from '../services/attendance.service.js';
import * as reportService from '../services/report.service.js';
import * as auditRepo from '../db/repositories/auditLog.repository.js';
import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as strikeRepo from '../db/repositories/strike.repository.js';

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
export async function audit(req, res) {
  const result = await auditRepo.query({ page: req.query.page, pageSize: req.query.pageSize });
  res.json({ success: true, data: result });
}
