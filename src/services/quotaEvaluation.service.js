import * as userRepo from '../db/repositories/user.repository.js';
import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as noticeRepo from '../db/repositories/notice.repository.js';
import * as eventRepo from '../db/repositories/event.repository.js';
import * as attendanceRepo from '../db/repositories/attendance.repository.js';
import * as quotaResultRepo from '../db/repositories/quotaResult.repository.js';
import * as quotaPeriodRepo from '../db/repositories/quotaPeriod.repository.js';
import * as strikeRepo from '../db/repositories/strike.repository.js';
import * as strikeService from './strike.service.js';
import {
  getPeriodByKey,
  acquireClosingLock,
  finalizePeriod,
  openNextPeriod,
  releaseClosingLock,
  reopenStaleClosingLock,
  ownsClosingLock,
} from './quotaPeriod.service.js';
import { audit } from '../utils/audit.js';
import logger from '../config/logger.js';
import { db } from '../db/client.js';

/**
 * Weekly quota evaluation. Public API unchanged.
 *
 * Idempotency:
 *   1. acquireClosingLock CAS on quota_periods.status OPEN → CLOSING.
 *   2. ensureResult on quota_results (user, period, category) — only the
 *      creator issues a strike or applies a recovery.
 *   3. strikeRepo.ensureQuotaStrike — belt-and-suspenders.
 *
 * `onStrikeIssued` is the callback the job passes to fire DMs.
 */

const USER_PAGE_SIZE = 500;

// ============================================================
//  Public entry point
// ============================================================

export async function evaluatePeriod(periodKey, {
  actorId = 'system',
  dryRun = false,
  onStrikeIssued = null,
} = {}) {
  const period = await getPeriodByKey(periodKey);

  if (period.status === 'CLOSED') {
    // Closing and opening the successor are separate writes. Repair the
    // successor on retry so a transient failure cannot strand quota periods.
    const successor = await openNextPeriod(periodKey, { actorId });
    logger.info({ periodKey, successorPeriodKey: successor.periodKey }, 'Closed period successor reconciled');
    return { status: 'ALREADY_CLOSED', evaluated: 0, strikesIssued: 0, recoveriesApplied: 0, skipped: 0 };
  }

  if (!dryRun) {
    // A hard process crash cannot execute the normal lock release. Reopen
    // only locks older than six hours; active evaluations retain their lock.
    await reopenStaleClosingLock(
      periodKey,
      new Date(Date.now() - 6 * 60 * 60 * 1000)
    );
  }
  const lockedPeriod = dryRun ? period : await acquireClosingLock(periodKey);
  if (!dryRun && !lockedPeriod) {
    logger.info({ periodKey, status: period.status }, 'Period not OPEN — skipping');
    return { status: 'NOT_OPEN', evaluated: 0, strikesIssued: 0, recoveriesApplied: 0, skipped: 0 };
  }
  const locked = lockedPeriod;
  const stats = { evaluated: 0, strikesIssued: 0, recoveriesApplied: 0, skipped: 0 };
  const failures = [];

  try {
    const policyByCategory = new Map(
      (locked.policies ?? []).map((p) => [p.category, p])
    );

    // Read all eligible users in bounded pages; do not silently cap at 100k.
    const eligibleUsers = [];
    let page = 1;
    while (true) {
      const batch = await userRepo.list({
        status: 'ACTIVE',
        quotaCategory: undefined,
        page,
        pageSize: USER_PAGE_SIZE,
      });
      eligibleUsers.push(...batch.items.filter((u) =>
        u.quota_category === 'STAFF' || u.quota_category === 'LOW_RANK'
      ));
      if (batch.items.length < USER_PAGE_SIZE || page * USER_PAGE_SIZE >= batch.total) break;
      page++;
    }

    // Leaves overlapping the period
    const leaveUserIds = await leaveRepo.findOverlappingApprovedInPeriod(locked);
    const onLeave = new Set(leaveUserIds.map(String));

    // Quota-exempting notices overlapping the period
    const noticeUserIds = await noticeRepo.findActiveExemptOverlappingPeriod(locked);
    const hasNotice = new Set(noticeUserIds.map(String));

    for (const user of eligibleUsers) {
      try {
        if (!dryRun && !(await ownsClosingLock(periodKey, locked.closingToken))) {
          throw new Error('Quota evaluation lock ownership was lost; stale worker fenced.');
        }
        const result = await evaluateOneUser({
          user,
          period: locked,
          policyByCategory,
          onLeave,
          hasNotice,
          dryRun,
          onStrikeIssued,
        });
        stats.evaluated++;
        stats.strikesIssued += result.strikeIssued ? 1 : 0;
        stats.recoveriesApplied += result.recoveriesApplied || 0;
      } catch (err) {
        stats.skipped++;
        failures.push({ userId: user.id, message: err.message });
        logger.error(
          { err: err.message, userId: user.id, periodKey },
          'Evaluation failed for user — continuing'
        );
      }
    }

    if (dryRun) {
      return { status: 'DRY_RUN', ...stats };
    }

    if (stats.skipped > 0) {
      await releaseClosingLock(periodKey, locked.closingToken);
      return { status: 'PARTIAL', ...stats, errors: failures };
    }

    await finalizePeriod(periodKey, locked.closingToken, {
      evaluatedCount: stats.evaluated,
      strikesIssuedCount: stats.strikesIssued,
      recoveriesAppliedCount: stats.recoveriesApplied,
    });

    await openNextPeriod(periodKey, { actorId });

    await audit({
      actorId,
      action: 'quota.period_evaluated',
      category: 'QUOTA',
      targetType: 'QuotaPeriod',
      targetId: locked.id,
      after: { periodKey, ...stats, dryRun },
    });

    logger.info({ periodKey, ...stats }, 'Quota period evaluated');
    return { status: 'EVALUATED', ...stats };
  } catch (err) {
    if (!dryRun) await releaseClosingLock(periodKey, locked?.closingToken).catch((releaseErr) => {
      logger.error({ err: releaseErr.message, periodKey }, 'Failed to release quota period lock');
    });
    logger.error({ err: err.message, periodKey }, 'Quota evaluation failed');
    throw err;
  }
}

// ============================================================
//  Per-user evaluation
// ============================================================

async function evaluateOneUser({
  user,
  period,
  policyByCategory,
  onLeave,
  hasNotice,
  dryRun,
  onStrikeIssued,
}) {
  const category = user.quota_category;
  if (category !== 'STAFF' && category !== 'LOW_RANK') {
    return { strikeIssued: false, recoveriesApplied: 0 };
  }

  const policy = policyByCategory.get(category);
  if (!policy) return { strikeIssued: false, recoveriesApplied: 0 };

  // ---------- Exemption checks ----------
  const isExempt = evaluateExemption(user, period);
  const isOnLeave = onLeave.has(String(user.id));
  const hasExemptNotice = hasNotice.has(String(user.id));

  let actual = 0;
  let status = 'MISSED';
  let exemptReason = null;

  if (isExempt) {
    status = 'EXEMPT';
    exemptReason = 'MANUAL';
  } else if (isOnLeave) {
    status = 'EXEMPT';
    exemptReason = 'LEAVE';
  } else if (hasExemptNotice) {
    status = 'EXEMPT';
    exemptReason = 'NOTICE';
  } else {
    actual = await countMetric({ user, metric: policy.metric, period });
    status = actual >= policy.amount ? 'MET' : 'MISSED';
  }

  if (dryRun) {
    return { strikeIssued: status === 'MISSED', recoveriesApplied: 0 };
  }

  // ---------- Idempotency anchor ----------
  const { created, row: result } = await quotaResultRepo.ensureResult({
    periodId: period.id,
    periodKey: period.periodKey,
    userId: user.id,
    discordId: user.discord_id,
    category,
    metric: policy.metric,
    requiredAmount: policy.amount,
    actualAmount: actual,
    status,
    exemptReason,
  });

  // Once a result row exists, its evaluation inputs are immutable. A retry
  // resumes incomplete side effects from that snapshot instead of recalculating
  // attendance after later events have arrived.
  if (!created) {
    status = result.status;
    actual = Number(result.actual_amount);
    exemptReason = result.exempt_reason;
  }

  if (!created && status === 'EXEMPT') {
    return { strikeIssued: false, recoveriesApplied: 0 };
  }

  if (status === 'MET') {
    if (!created && result.recovery_applied) {
      return { strikeIssued: false, recoveriesApplied: 0 };
    }
    const threshold = policy.recoveryMultiplier * policy.amount;
    const recoveries = threshold > 0 ? Math.floor(actual / threshold) : 0;

    if (recoveries > 0) {
      const applied = await db.transaction(async (trx) => {
        const currentResult = await quotaResultRepo.findByUserAndPeriodAndCategory(
          user.id, period.id, category, trx
        );
        if (currentResult?.recovery_applied) return 0;

        const recovered = await applyRecoveries({
          user,
          period,
          count: recoveries,
          trx,
        });
        await quotaResultRepo.markRecoveriesApplied(
          user.id, period.id, category, recovered, trx
        );
        return recovered;
      });
      return { strikeIssued: false, recoveriesApplied: applied };
    }
    if (!created) await quotaResultRepo.markRecoveriesApplied(user.id, period.id, category, 0);
    return { strikeIssued: false, recoveriesApplied: 0 };
  }

  if (status === 'MISSED') {

    const { created: strikeCreated, strike } = await strikeService.issueQuotaStrike({
      user,
      period,
      reason:
        'Missed ' + category + ' quota: required ' + policy.amount + ' ' +
        policy.metric + ', achieved ' + actual + '.',
    });

    await quotaResultRepo.markStrikeIssued(user.id, period.id, category);
    if (strikeCreated) {

      if (typeof onStrikeIssued === 'function') {
        try {
          await onStrikeIssued({ user, strike, period });
        } catch (err) {
          logger.warn({ err: err.message }, 'onStrikeIssued callback failed');
        }
      }

      return { strikeIssued: true, recoveriesApplied: 0 };
    }

    return { strikeIssued: false, recoveriesApplied: 0 };
  }

  return { strikeIssued: false, recoveriesApplied: 0 };
}

// ============================================================
//  Helpers
// ============================================================

async function countMetric({ user, metric, period }) {
  if (metric === 'HOSTED_EVENTS') {
    return eventRepo.countApprovedByHostInRange(user.discord_id, {
      from: period.start_at,
      to: period.end_at,
    });
  }
  if (metric === 'ATTENDED_EVENTS') {
    return attendanceRepo.countActiveForUserInRange(user.id, {
      from: period.start_at,
      to: period.end_at,
    });
  }
  throw new Error('Unknown metric: ' + metric);
}

function evaluateExemption(user, period) {
  if (!user.quota_exempt) return false;
  const until = user.quota_exempt_until;
  if (!until) return true;
  return new Date(until) > new Date(period.end_at);
}

async function applyRecoveries({ user, period, count, trx = db }) {
  let applied = 0;
  while (applied < count) {
    const strike = await strikeRepo.recoverOldestAtomic(user.id, {
      resolvedBy: 'system:quota-recovery',
      reason: 'Recovered via double-quota in ' + period.periodKey + '.',
      periodKey: period.periodKey,
    }, trx);
    if (!strike) break;
    applied++;
  }
  return applied;
}