import * as removalRequestService from '../services/removalRequest.service.js';
import * as settingsRepo from '../db/repositories/settings.repository.js';
import { processNotificationOutbox } from '../services/notificationOutbox.service.js';
import logger from '../config/logger.js';

export const name = 'removal-sweep';

export async function run({ client = null, actorId = 'system' } = {}) {
  const due = await removalRequestService.findDueRemovals();

  if (due.length === 0) return { applied: 0 };

  // Read notification settings from the DB
  const dmRow = await settingsRepo.findByKey('notifications.dmAffectedUser');
  const pingRow = await settingsRepo.findByKey('notifications.pingChannel');
  const channelRow = await settingsRepo.findByKey('channels.auditChannelId');

  const dmEnabled = dmRow ? JSON.parse(dmRow.value_json) : true;
  const pingEnabled = pingRow ? JSON.parse(pingRow.value_json) : true;
  const notificationChannelId = channelRow ? JSON.parse(channelRow.value_json) : null;

  let applied = 0;
  const errors = [];

  for (const req of due) {
    try {
      const result = await removalRequestService.applyRemoval(req.id, {
        actorId,
        dmEnabled,
        pingEnabled,
        notificationChannelId,
      });
      if (!result.applied) continue;
      applied++;


    } catch (err) {
      errors.push({ requestId: req.id, err: err.message });
      logger.error(
        { requestId: req.id, err: err.message },
        'Removal application failed'
      );
    }
  }

  const notifications = await processNotificationOutbox(client);
  return { applied, errors, notifications };
}