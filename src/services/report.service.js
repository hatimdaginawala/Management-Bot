import * as reportRepo from '../db/repositories/report.repository.js';
import * as statisticsService from './statistics.service.js';
import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as noticeRepo from '../db/repositories/notice.repository.js';
import * as removalRequestRepo from '../db/repositories/removalRequest.repository.js';
import * as userRepo from '../db/repositories/user.repository.js';
import * as roleAssignmentRepo from '../db/repositories/roleAssignment.repository.js';
import { audit } from '../utils/audit.js';
import { isoWeekKey, isoWeekBounds } from '../utils/isoWeek.js';
import {
  ValidationError,
  NotFoundError,
} from '../utils/errors.js';
import logger from '../config/logger.js';

/**
 * Report service. Public API unchanged.
 */

const TOP_N = 5;

// ============================================================
//  Public API
// ============================================================

export async function generateWeeklyReport({ asOf = new Date(), generatedBy = 'system' } = {}) {
  const { startAt, endAt } = isoWeekBounds(asOf);
  const reportKey = isoWeekKey(asOf);

  const existing = await reportRepo.findScheduled('WEEKLY', reportKey);
  if (existing) {
    logger.info({ reportKey }, 'Weekly report already exists — returning existing');
    return existing;
  }

  const stats = await statisticsService.weeklyStats({ asOf, top: TOP_N });
  const extra = await collectExtraCounters({ startAt, endAt });

  return buildAndPersist({
    kind: 'WEEKLY',
    reportKey,
    periodStart: startAt,
    periodEnd: endAt,
    generatedBy,
    stats,
    extra,
  });
}

export async function generateMonthlyReport({ asOf = new Date(), generatedBy = 'system' } = {}) {
  const d = new Date(asOf);
  const startAt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const endAt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const reportKey =
    d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');

  const existing = await reportRepo.findScheduled('MONTHLY', reportKey);
  if (existing) {
    logger.info({ reportKey }, 'Monthly report already exists — returning existing');
    return existing;
  }

  const stats = await statisticsService.monthlyStats({ asOf, top: TOP_N });
  const extra = await collectExtraCounters({ startAt, endAt });

  return buildAndPersist({
    kind: 'MONTHLY',
    reportKey,
    periodStart: startAt,
    periodEnd: endAt,
    generatedBy,
    stats,
    extra,
  });
}

export async function generateManualReport({
  from,
  to,
  generatedBy = 'system',
  label = null,
} = {}) {
  if (!from || !to) {
    throw new ValidationError('from and to are required for a manual report.');
  }
  const startAt = new Date(from);
  const endAt = new Date(to);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new ValidationError('from and to must be valid dates.');
  }
  if (endAt <= startAt) {
    throw new ValidationError('to must be after from.');
  }

  const stats = await manualWindowStats({ startAt, endAt, top: TOP_N });
  const extra = await collectExtraCounters({ startAt, endAt });

  return buildAndPersist({
    kind: 'MANUAL',
    reportKey: null,
    periodStart: startAt,
    periodEnd: endAt,
    generatedBy,
    stats,
    extra,
    label,
  });
}

// ============================================================
//  Internals
// ============================================================

async function collectExtraCounters({ startAt, endAt }) {
  const [pendingRemovals, activeLeaves, activeNotices] = await Promise.all([
    removalRequestRepo.countPending(),
    leaveRepo.findOverlappingApprovedInPeriod({ start_at: startAt, end_at: endAt })
      .then((ids) => ids.length),
    noticeRepo.countActiveInRange({ from: startAt, to: endAt }),
  ]);
  return { currentlyPendingRemovals: pendingRemovals, activeLeavesNow: activeLeaves, activeNoticesNow: activeNotices };
}

async function manualWindowStats({ startAt, endAt, top }) {
  // Reuse statistics service's helpers by delegating to eventStats/attendanceStats.
  // We don't have a single windowSummary for arbitrary ranges in the
  // statistics service, so we build one here using the same primitives.
  const [
    eventsByStatus,
    eventsByType,
    attendanceCounts,
    topHosts,
    topAttendees,
  ] = await Promise.all([
    (await import('../db/repositories/event.repository.js')).countByStatusInRange({ from: startAt, to: endAt }),
    (await import('../db/repositories/event.repository.js')).countByTypeInRange({ from: startAt, to: endAt }),
    (await import('../db/repositories/attendance.repository.js')).distinctCountsInRange({ from: startAt, to: endAt }),
    (await import('../db/repositories/event.repository.js')).topHostsInRange({ from: startAt, to: endAt, limit: top }),
    (await import('../db/repositories/attendance.repository.js')).topAttendeesInRange({ from: startAt, to: endAt, limit: top }),
  ]);

  const totalEvents = eventsByStatus.APPROVED || 0;

  return {
    kind: 'manual',
    asOf: endAt.toISOString(),
    startAt: startAt.toISOString(),
    endAt: endAt.toISOString(),
    periodKey: null,
    summary: {
      totalEvents,
      totalAttendance: attendanceCounts.total,
      newStrikes: 0,
      recoveredStrikes: 0,
      pendingRemovals: 0,
      activeLeaves: 0,
      activeNotices: 0,
      quotaMet: 0,
      quotaMissed: 0,
    },
    eventsByType,
    topHosts,
    topAttendees,
    sync: { syncCount: 0, membersFetched: 0, membersCreated: 0, membersUpdated: 0, rankChanges: 0, membersRemoved: 0 },
  };
}

async function buildAndPersist({
  kind,
  reportKey,
  periodStart,
  periodEnd,
  generatedBy,
  stats,
  extra,
  label = null,
}) {
  const [totalMemberCount, staffCount, personnelCount] = await Promise.all([
    userRepo.count(),
    roleAssignmentRepo.countDistinctActiveUsersByRoleKey('staff'),
    roleAssignmentRepo.countDistinctActiveUsersByRoleKey('low_rank'),
  ]);
  const memberCounts = { totalMemberCount, staffCount, personnelCount };

  const summary = {
    activeMembers: totalMemberCount,
    totalEvents: stats.summary?.totalEvents ?? 0,
    totalAttendance: stats.summary?.totalAttendance ?? 0,
    newStrikes: stats.summary?.newStrikes ?? 0,
    recoveredStrikes: stats.summary?.recoveredStrikes ?? 0,
    pendingRemovals: stats.summary?.pendingRemovals ?? 0,
    activeLeaves: stats.summary?.activeLeaves ?? 0,
    activeNotices: stats.summary?.activeNotices ?? 0,
  };

  const quota = {
    staffCompleted: 0,
    staffMissed: 0,
    lowRankCompleted: 0,
    lowRankMissed: 0,
  };

  const report = await reportRepo.create({
    kind,
    reportKey,
    periodStart,
    periodEnd,
    generatedAt: new Date(),
    generatedBy,
    label,
    summary,
    quota,
    eventsByType: stats.eventsByType ?? [],
    topHosts: stats.topHosts ?? [],
    topAttendees: stats.topAttendees ?? [],
    syncSummary: { ...(stats.sync ?? {}), attendeeCount: stats.summary?.uniqueAttendees ?? stats.summary?.totalAttendance ?? 0, memberCounts },
  });

  // Render and attach the Discord payload.
  const rendered = renderDiscordEmbed(report);
  await reportRepo.setRenderedPayload(report.id, rendered);
  report.rendered_payload_json = rendered;

  await audit({
    actorId: generatedBy,
    action: 'report.generated',
    category: 'REPORT',
    targetType: 'Report',
    targetId: report.id,
    after: { kind, reportKey, periodStart, periodEnd },
  });

  logger.info(
    { reportId: report.id, kind, reportKey },
    'Report generated and persisted'
  );

  return report;
}

// ============================================================
//  Rendering
// ============================================================

export function renderDiscordEmbed(report) {
  const summary = {
    totalEvents: report.total_events ?? 0,
    totalAttendance: report.total_attendance ?? 0,
    newStrikes: report.new_strikes ?? 0,
    recoveredStrikes: report.recovered_strikes ?? 0,
    pendingRemovals: report.pending_removals ?? 0,
  };
  const counts = report.sync_summary_json?.memberCounts ?? {};
  const attendeeCount = report.sync_summary_json?.attendeeCount ?? summary.totalAttendance;
  const totalMembers = counts.totalMemberCount ?? report.active_members ?? 0;
  const staffCount = counts.staffCount ?? 0;
  const personnelCount = counts.personnelCount ?? 0;
  const hosts = Array.isArray(report.top_hosts_json) ? report.top_hosts_json : [];
  const attendees = Array.isArray(report.top_attendees_json) ? report.top_attendees_json : [];
  const weeklyNumber = (String(report.report_key || '').match(/W(\d+)/)?.[1]) || String(report.id);
  const isWeekly = String(report.kind).toUpperCase() === 'WEEKLY';
  const goatHost = hosts[0];
  const goatAttendee = attendees[0];

  if (isWeekly) {
    const description = [
      '**| __Statistics:__ |**',
      '',
      '',
      ':chart_with_upwards_trend:/:chart_with_downwards_trend: |  **Event Count:** ' + summary.totalEvents,
      ':chart_with_upwards_trend:/:chart_with_downwards_trend: | **Attendee Count:** ' + summary.totalAttendance,
      '',
      ':chart_with_upwards_trend:/:chart_with_downwards_trend: | **Total Member Count:** ' + totalMembers,
      ':chart_with_upwards_trend:/:chart_with_downwards_trend: | **Staff Count:** ' + staffCount,
      ':chart_with_upwards_trend: /:chart_with_downwards_trend:| **Personnel Count:** ' + personnelCount,
      '',
      ':bar_chart: |** Officer Resignations:** N/A',
      ':bar_chart: | **NCO/LR Resignations:** N/A',
      '',
      '**:goat: | Weekly Goats |: :goat:**',
      '',
      goatHost
        ? '<@&1297598178895597658> | <@' + goatHost.discordId + '> **' + goatHost.count + ' events** hosted! :partying_face:'
        : '<@&1297598178895597658> | N/A',
      '',
      goatAttendee
        ? '<@&1298034872228778005> | <@' + attendeeDiscordId(goatAttendee) + '>, **' + goatAttendee.count + ' events** attended! :partying_face:'
        : '<@&1298034872228778005> | N/A',
      '',
      '',
      '**Personnel Exiled:** N/A',
      '',
      '■▬▬▬▬▬ [ Promotions ] ▬▬▬▬▬■',
      '',
      '➥ N/A',
      '',
      '■▬▬▬▬▬ [ Activity Strikes ] ▬▬▬▬▬■',
      '',
      '**| __Staffs__ |**',
      '➥ N/A',
      '',
      '**| __Personnel__ |**',
      '➥ N/A',
      '',
      '■▬▬▬▬▬ [Unstrikes ] ▬▬▬▬▬■',
      '➥ N/A',
      '',
      '■▬▬▬▬▬ [Medals/Citations ] ▬▬▬▬▬■',
      '',
      '➥ N/A',
    ].join('\n');

    return {
      content: '<@&1291145568130830459>',
      embeds: [{
        title: '__24th Weekly Report #' + weeklyNumber + ' __',
        description,
        color: 8392977,
        fields: [{
          name: '■▬▬▬ [ Any mistakes in this report?  ] ▬▬▬■',
          value: '48 hours to DM a member of <@&1291151372397314179> to fix!\n\n■▬▬▬ [ Notes  ] ▬▬▬■\n\n*If you have a valid reason for being inactive, DM me within the next few days of the report and your strike/demotion may get waived.*\n\n-# *<@&1291140391680344104> who joined NCOA within the past **3 days** have not been given a strike.*\n\n*“All for one, One for All!”*\n-- 24th Guard Rifles'
        }],
        author: {
          name: '24th Guard Rifles | Weekly Report',
          icon_url: 'https://media.discordapp.net/attachments/1291831538274799666/1531788936794476634/24GR_discord.png?ex=6afa309d&is=6af8df1d&hm=70095a42c031c52ca47a4d6861ce2c74fabeca2bd1d10f55d15847a95abb4152&format=webp&quality=lossless'
        },
        footer: { text: '✪ | Weekly Report was written by AU Command | ✪' },
        image: {
          url: 'https://media.discordapp.net/attachments/1295062717937221713/1532088102510919680/24thPropo1.png?ex=6af9f5bc&is=6af8a43c&hm=f701178e6761ebdb5362a770a6f0baa4dabf644d8cff74914f6239f71d86dd56&format=webp&quality=lossless&width=768&height=288&'
        },
        thumbnail: {
          url: 'https://media.discordapp.net/attachments/1291150864714567710/1294715488751849523/24GR_4.png?ex=6af9edc3&is=6af89c43&hm=cbe15f2106971536d3c316e31d74a3e843cb2d26294755959e960b632ce6470b&format=webp&quality=lossless&width=450&height=450&'
        }
      }],
      attachments: []
    };
  }

  return {
    embeds: [{
      title: '24th Guard Rifles — ' + report.kind + ' Report',
      description: 'Period: ' + fmtDate(report.period_start) + ' → ' + fmtDate(report.period_end),
      color: 0x3498db,
      fields: [
        { name: 'Overview', value: '**Events:** ' + summary.totalEvents + '\n**Attendance:** ' + summary.totalAttendance + '\n**Total Members:** ' + totalMembers + '\n**Staff:** ' + staffCount + '\n**Personnel:** ' + personnelCount, inline: true },
        { name: 'Discipline', value: '**New Strikes:** ' + summary.newStrikes + '\n**Recovered:** ' + summary.recoveredStrikes + '\n**Pending Removals:** ' + summary.pendingRemovals, inline: true }
      ],
      footer: { text: 'Generated ' + fmtDate(report.generated_at) + ' by ' + report.generated_by },
      timestamp: new Date(report.generated_at).toISOString()
    }]
  };
}

function attendeeDiscordId(attendee) {
  return attendee.discordId || attendee.discord_id || attendee.discordID || 'unknown';
}

function fmtDate(d) {
  if (!d) return '—';
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

// ============================================================
//  Reads
// ============================================================

export async function getReportById(reportId) {
  const r = await reportRepo.findById(reportId);
  if (!r) throw new NotFoundError('Report', { id: String(reportId) });
  return r;
}

export async function listReports({ kind, page = 1, pageSize = 25 } = {}) {
  page = Math.max(1, Number(page) || 1);
  pageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));

  const { items, total } = await reportRepo.list({ kind, page, pageSize });

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getLatestReport(kind) {
  return reportRepo.findLatest(kind);
}