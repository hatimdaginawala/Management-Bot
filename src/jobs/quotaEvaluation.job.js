import { evaluatePeriod } from '../services/quotaEvaluation.service.js';
import { getCurrentPeriod, listPeriods } from '../services/quotaPeriod.service.js';
import { isoWeekKey, previousKey } from '../utils/isoWeek.js';
import { dmStrikeIssued } from '../bot/utils/userDm.js';
import logger from '../config/logger.js';

export const name = 'quota-evaluation';

export async function run({ actorId = 'system', client = null } = {}) {
  const now = new Date();
  const thisWeekKey = isoWeekKey(now);
  const lastWeekKey = previousKey(thisWeekKey);

  const onStrikeIssued = client
    ? async ({ user, strike }) => {
        await dmStrikeIssued(client, {
          discordId: user.discord_id,
          _id: strike.id,
          type: strike.type,
          reason: strike.reason,
          quotaPeriodKey: strike.quota_period_key,
          issuedAt: strike.issued_at,
        }, { actorId: 'system' });
      }
    : null;

  const current = await getCurrentPeriod();
  if (!current) {
    // A process crash can leave the period CLOSING, so it is absent from
    // getCurrentPeriod(). Find an overdue CLOSING period and let evaluatePeriod
    // reclaim it after the stale-lock timeout.
    const periods = await listPeriods({ limit: 50 });
    const closing = periods
      .filter((period) => period.status === 'CLOSING' && new Date(period.end_at) <= now)
      .sort((a, b) => new Date(a.start_at) - new Date(b.start_at))[0];
    if (closing) {
      return evaluatePeriod(closing.period_key, { actorId, onStrikeIssued });
    }
    logger.info({ job: name }, 'No overdue open or closing quota period — skipping');
    return { skipped: true, reason: 'no-open-period' };
  }

  // Normally the open period is this week and we evaluate last week.
  // If an older period is still OPEN (for example after a partial evaluation),
  // retry that oldest period once its end boundary has passed.
  let targetPeriodKey = lastWeekKey;
  if (current.periodKey !== thisWeekKey) {
    if (new Date(current.end_at) > now) {
      logger.info(
        { job: name, currentPeriod: current.periodKey, target: lastWeekKey },
        'Open period has not ended yet — skipping'
      );
      return { skipped: true, reason: 'period-not-ended' };
    }
    targetPeriodKey = current.periodKey;
  }

  return evaluatePeriod(targetPeriodKey, { actorId, onStrikeIssued });
}