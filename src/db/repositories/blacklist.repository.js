import { db, convertRow, convertRows, withDbErrors } from '../helpers.js';

const CTX = { repository: 'blacklist' };

export async function findActiveByDiscordId(discordId) {
  return withDbErrors(async () => {
    const row = await db('blacklists').where({ discord_id: String(discordId), active: true }).first();
    return convertRow(row);
  }, { ...CTX, method: 'findActiveByDiscordId' });
}

export async function findByDiscordId(discordId) {
  return withDbErrors(async () => {
    const row = await db('blacklists').where({ discord_id: String(discordId) }).first();
    return convertRow(row);
  }, { ...CTX, method: 'findByDiscordId' });
}

export async function add({ discordId, discordUsername, reason, addedBy }) {
  return withDbErrors(async () => {
    const existing = await db('blacklists').where({ discord_id: String(discordId) }).first();
    if (existing?.active) return convertRow(existing);
    if (existing) {
      await db('blacklists').where({ id: existing.id }).update({
        discord_username: discordUsername ?? existing.discord_username,
        reason, added_by: String(addedBy), active: true,
        created_at: db.fn.now(), removed_at: null, removed_by: null, removal_reason: null,
      });
      return convertRow(await db('blacklists').where({ id: existing.id }).first());
    }
    const [id] = await db('blacklists').insert({
      discord_id: String(discordId), discord_username: discordUsername ?? null,
      reason, added_by: String(addedBy), active: true,
    });
    return convertRow(await db('blacklists').where({ id }).first());
  }, { ...CTX, method: 'add' });
}

export async function remove({ discordId, removedBy, removalReason = null }) {
  return withDbErrors(async () => {
    const current = await db('blacklists').where({ discord_id: String(discordId), active: true }).first();
    if (!current) return null;
    await db('blacklists').where({ id: current.id }).update({
      active: false, removed_at: db.fn.now(), removed_by: String(removedBy), removal_reason: removalReason,
    });
    return convertRow(await db('blacklists').where({ id: current.id }).first());
  }, { ...CTX, method: 'remove' });
}

export async function listActive({ limit = 100 } = {}) {
  return withDbErrors(async () => {
    const rows = await db('blacklists').where({ active: true }).orderBy('created_at', 'desc').limit(limit);
    return convertRows(rows);
  }, { ...CTX, method: 'listActive' });
}
