import { EmbedBuilder } from 'discord.js';
import * as outboxRepo from '../db/repositories/notificationOutbox.repository.js';
import logger from '../config/logger.js';
import * as settingsService from './settings.service.js';

export async function processNotificationOutbox(client, { limit = 50 } = {}) {
  if (!client) return { sent: 0, failed: 0, skipped: true };

  await outboxRepo.recoverStaleClaims(new Date(Date.now() - 10 * 60_000));
  const settings = await settingsService.getSettings();
  const dmEnabled = settings?.notifications?.dmAffectedUser ?? true;
  const items = await outboxRepo.claimDue(limit);
  let sent = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const payload = typeof item.payload_json === 'string'
        ? JSON.parse(item.payload_json)
        : item.payload_json;

      if (item.notification_type === 'DM') {
        if (!dmEnabled) {
          await outboxRepo.markSent(item.id);
          sent++;
          continue;
        }
        const user = await client.users.fetch(item.recipient_discord_id);
        const embed = new EmbedBuilder()
          .setColor(Number(payload.color) || 0x5865F2)
          .setTitle(payload.title || 'Notification')
          .setTimestamp(new Date());
        if (payload.description) embed.setDescription(payload.description);
        if (Array.isArray(payload.fields) && payload.fields.length) {
          embed.addFields(payload.fields.slice(0, 25));
        }
        await user.send({ embeds: [embed] });
      } else if (item.notification_type === 'CHANNEL') {
        const channel = await client.channels.fetch(payload.channelId);
        if (!channel?.isTextBased?.()) throw new Error('Notification channel is unavailable or not text-based.');
        await channel.send({ content: payload.content });
      } else {
        throw new Error('Unsupported notification type: ' + item.notification_type);
      }

      await outboxRepo.markSent(item.id);
      sent++;
    } catch (err) {
      await outboxRepo.markFailed(item.id, item.attempts, err);
      failed++;
      logger.warn({ outboxId: item.id, attempts: item.attempts, err: err.message }, 'Notification delivery failed; retry scheduled');
    }
  }

  return { sent, failed, skipped: false };
}
