import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as noticeService from '../services/notice.service.js';
import * as verificationRepo from '../db/repositories/verification.repository.js';
import * as userRepo from '../db/repositories/user.repository.js';
import { dmLeaveUser } from '../bot/utils/leaveDm.js';
import { COLORS } from '../bot/embedBuilders.js';
import logger from '../config/logger.js';

export const name = 'expiration-sweep';

export async function run({ client = null } = {}) {
  const now = new Date();

  // ---------- Leaves ----------
  // Claim and transition each due leave once before sending notifications.
  const expiredLeaves = await leaveRepo.expireDueWithRows(now);
  const leavesExpired = expiredLeaves.length;

  if (client && expiredLeaves.length > 0) {
    for (const leave of expiredLeaves) {
      try {
        await dmLeaveUser(client, {
          discordId: leave.discord_id,
          startAt: leave.start_at,
          endAt: leave.end_at,
          reason: leave.reason,
          _id: leave.id,
        }, {
          title: 'Leave Ended',
          color: COLORS.INFO,
          extraLine:
            'Your leave has ended. You are once again subject to weekly quota — welcome back!',
        });
      } catch (err) {
        logger.warn(
          { leaveId: leave.id, err: err.message },
          'Leave expiry notification failed'
        );
      }
    }
  }

  // ---------- Notices ----------
  const noticesExpired = await noticeService.expireNotices({ asOf: now });

  // ---------- Verifications ----------
  const verificationsExpired = await verificationRepo.expireDue(now);
  const quotaExemptionsExpired = await userRepo.expireQuotaExemptions(now);

  if (leavesExpired || noticesExpired || verificationsExpired || quotaExemptionsExpired) {
    logger.info(
      { leavesExpired, noticesExpired, verificationsExpired, quotaExemptionsExpired },
      'Expiration sweep complete'
    );
  }

  return { leavesExpired, noticesExpired, verificationsExpired, quotaExemptionsExpired };
}