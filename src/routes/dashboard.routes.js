import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireDashboardAuth, requireDashboardPermission, requireAnyDashboardPermission } from '../middleware/dashboardAuth.js';
import * as ctrl from '../controllers/dashboard.controller.js';
const router = Router();
router.use(requireDashboardAuth);
router.get('/me', asyncHandler(ctrl.me));
router.get('/members', requireDashboardPermission('users.view'), asyncHandler(ctrl.members));
router.get('/members/:discordId', requireDashboardPermission('users.view'), asyncHandler(ctrl.member));
router.get('/members/:discordId/history', requireDashboardPermission('users.view'), asyncHandler(ctrl.memberHistory));
// Events
router.get('/events', requireDashboardPermission('events.view'), asyncHandler(ctrl.events));
router.get('/events/options', requireDashboardPermission('events.create'), asyncHandler(ctrl.eventOptions));
router.get('/events/:id', requireDashboardPermission('events.view'), asyncHandler(ctrl.event));
router.post('/events', requireDashboardPermission('events.create'), asyncHandler(ctrl.createEvent));
router.patch('/events/:id', requireDashboardPermission('events.edit'), asyncHandler(ctrl.updateEvent));
router.post('/events/:id/approve', requireDashboardPermission('events.approve'), asyncHandler(ctrl.approveEvent));
router.post('/events/:id/reject', requireDashboardPermission('events.reject'), asyncHandler(ctrl.rejectEvent));
router.post('/events/:id/cancel', requireDashboardPermission('events.cancel'), asyncHandler(ctrl.cancelEvent));

// Attendance
router.get('/attendance', requireDashboardPermission('attendance.view'), asyncHandler(ctrl.attendance));
router.get('/attendance/stats', requireDashboardPermission('attendance.view'), asyncHandler(ctrl.attendanceStats));
router.get('/attendance/history/:discordId', requireDashboardPermission('attendance.view'), asyncHandler(ctrl.attendanceHistory));
router.post('/attendance/add', requireDashboardPermission('attendance.manage'), asyncHandler(ctrl.addAttendance));
router.post('/attendance/remove', requireDashboardPermission('attendance.manage'), asyncHandler(ctrl.removeAttendance));

// Leave requests
router.get('/leaves', requireDashboardPermission('leave.view'), asyncHandler(ctrl.leaves));
router.post('/leaves', requireDashboardPermission('leave.create'), asyncHandler(ctrl.createLeave));
router.post('/leaves/:id/approve', requireDashboardPermission('leave.approve'), asyncHandler(ctrl.approveLeave));
router.post('/leaves/:id/reject', requireDashboardPermission('leave.reject'), asyncHandler(ctrl.rejectLeave));
router.post('/leaves/:id/end', requireDashboardPermission('leave.manage'), asyncHandler(ctrl.endLeave));

// Notices
router.get('/notices', requireDashboardPermission('notice.view'), asyncHandler(ctrl.notices));
router.post('/notices', requireDashboardPermission('notice.create'), asyncHandler(ctrl.createNotice));
router.post('/notices/:id/cancel', requireDashboardPermission('notice.manage'), asyncHandler(ctrl.cancelNotice));

// Strikes
router.get('/strikes/:discordId', requireDashboardPermission('strikes.view'), asyncHandler(ctrl.activeStrikes));
router.get('/strikes/:discordId/history', requireDashboardPermission('strikes.view'), asyncHandler(ctrl.strikeHistory));
router.post('/strikes/issue', requireDashboardPermission('strikes.issue'), asyncHandler(ctrl.issueStrike));
router.post('/strikes/:id/remove', requireDashboardPermission('strikes.remove'), asyncHandler(ctrl.removeStrike));
router.post('/strikes/:id/recover', requireDashboardPermission('strikes.manage'), asyncHandler(ctrl.recoverStrike));

router.get('/permissions', requireAnyDashboardPermission(['roles.view', 'roles.create', 'roles.edit']), asyncHandler(ctrl.permissionCatalogue));
router.get('/roles', requireDashboardPermission('roles.view'), asyncHandler(ctrl.roles));
router.post('/roles', requireDashboardPermission('roles.create'), asyncHandler(ctrl.createRole));
router.patch('/roles/:key', requireDashboardPermission('roles.edit'), asyncHandler(ctrl.editRole));
router.post('/roles/assign', requireDashboardPermission('roles.assign'), asyncHandler(ctrl.assignRole));
router.post('/roles/remove', requireDashboardPermission('roles.assign'), asyncHandler(ctrl.removeRole));

// Bot-wide configuration. Mutations use the authenticated Discord session.
router.get('/settings', requireDashboardPermission('settings.view'), asyncHandler(ctrl.botSettings));
router.patch('/settings', requireDashboardPermission('settings.manage'), asyncHandler(ctrl.updateBotSettings));
router.post('/settings/reset', requireDashboardPermission('settings.manage'), asyncHandler(ctrl.resetBotSetting));

// Global blacklist administration
router.get('/blacklist', requireDashboardPermission('blacklist.manage'), asyncHandler(ctrl.blacklist));
router.post('/blacklist', requireDashboardPermission('blacklist.manage'), asyncHandler(ctrl.addBlacklist));
router.delete('/blacklist/:discordId', requireDashboardPermission('blacklist.manage'), asyncHandler(ctrl.removeBlacklist));

router.get('/removals', requireDashboardPermission('removal.view'), asyncHandler(ctrl.removalRequests));
router.post('/removals/:id/approve', requireDashboardPermission('removal.approve'), asyncHandler(ctrl.approveRemovalRequest));
router.post('/removals/:id/dismiss', requireDashboardPermission('removal.dismiss'), asyncHandler(ctrl.dismissRemovalRequest));

router.get('/overview', requireDashboardPermission('statistics.view'), asyncHandler(ctrl.overview));
router.get('/reports', requireDashboardPermission('reports.view'), asyncHandler(ctrl.reports));
router.get('/reports/:id', requireDashboardPermission('reports.view'), asyncHandler(ctrl.report));
router.get('/audit', requireDashboardPermission('audit.view'), asyncHandler(ctrl.audit));
export default router;
