import * as leaveRepo from '../db/repositories/leave.repository.js';
import * as noticeService from '../services/notice.service.js';
import * as verificationRepo from '../db/repositories/verification.repository.js';
import * as userRepo from '../db/repositories/user.repository.js';
import { processNotificationOutbox } from '../services/notificationOutbox.service.js';
import logger from '../config/logger.js';

export const name = 'expiration-sweep';

export async function run({ client = null } = {}) {
  const now = new Date();

  // ---------- Leaves ----------
  // Claim and transition each due leave once before sending notifications.
  const expiredLeaves = await leaveRepo.expireDueWithRows(now);
  const leavesExpired = expiredLeaves.length;

  const notifications = await processNotificationOutbox(client);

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

  return { leavesExpired, noticesExpired, verificationsExpired, quotaExemptionsExpired, notifications };
}