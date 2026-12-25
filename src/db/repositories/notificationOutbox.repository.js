import { db, convertRows, withDbErrors } from '../helpers.js';

const CTX = { repository: 'notificationOutbox' };

export async function enqueue(trx, {
  dedupeKey,
  recipientDiscordId = null,
  notificationType,
  payload,
  nextAttemptAt = new Date(),
}) {
  return withDbErrors(async () => {
    await trx('notification_outbox')
      .insert({
        dedupe_key: dedupeKey,
        recipient_discord_id: recipientDiscordId,
        notification_type: notificationType,
        payload_json: JSON.stringify(payload),
        status: 'PENDING',
        attempts: 0,
        next_attempt_at: nextAttemptAt,
      })
      .onConflict('dedupe_key')
      .ignore();
  }, { ...CTX, method: 'enqueue' });
}

export async function claimDue(limit = 50, asOf = new Date()) {
  return withDbErrors(async () => db.transaction(async (trx) => {
    const rows = await trx('notification_outbox')
      .where({ status: 'PENDING' })
      .where('next_attempt_at', '<=', asOf)
      .orderBy('id', 'asc')
      .limit(Math.min(200, Math.max(1, limit)))
      .forUpdate()
      .skipLocked();
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    await trx('notification_outbox')
      .whereIn('id', ids)
      .where({ status: 'PENDING' })
      .update({ status: 'PROCESSING' });
    await trx('notification_outbox')
      .whereIn('id', ids)
      .where({ status: 'PROCESSING' })
      .increment('attempts', 1);
    const claimed = await trx('notification_outbox').whereIn('id', ids).where({ status: 'PROCESSING' });
    return convertRows(claimed);
  }), { ...CTX, method: 'claimDue' });
}

export async function markSent(id) {
  return withDbErrors(async () => db('notification_outbox')
    .where({ id, status: 'PROCESSING' })
    .update({ status: 'SENT', sent_at: new Date(), last_error: null }),
  { ...CTX, method: 'markSent' });
}

export async function markFailed(id, attempts, error) {
  return withDbErrors(async () => {
    const terminal = Number(attempts) >= 10;
    const delayMinutes = Math.min(360, Math.pow(2, Math.max(0, Number(attempts) - 1)));
    return db('notification_outbox')
      .where({ id, status: 'PROCESSING' })
      .update({
        status: terminal ? 'FAILED' : 'PENDING',
        next_attempt_at: new Date(Date.now() + delayMinutes * 60_000),
        last_error: String(error?.message ?? error).slice(0, 4000),
      });
  }, { ...CTX, method: 'markFailed' });
}

export async function recoverStaleClaims(staleBefore) {
  return withDbErrors(async () => db('notification_outbox')
    .where({ status: 'PROCESSING' })
    .where('updated_at', '<', staleBefore)
    .update({ status: 'PENDING', next_attempt_at: new Date() }),
  { ...CTX, method: 'recoverStaleClaims' });
}
