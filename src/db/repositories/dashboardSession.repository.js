import crypto from 'node:crypto';
import { db, convertRow, withDbErrors } from '../helpers.js';

const CTX = { repository: 'dashboardSession' };
export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
export async function create({ token, discordId, identity, expiresAt }) {
  return withDbErrors(async () => {
    const [id] = await db('dashboard_sessions').insert({
      token_hash: hashToken(token),
      discord_id: discordId,
      identity_json: JSON.stringify(identity),
      expires_at: expiresAt,
      created_at: new Date(),
      last_seen_at: new Date(),
    });
    const row = await db('dashboard_sessions').where({ id }).first();
    return convertRow(row);
  }, { ...CTX, method: 'create' });
}
export async function findValid(token, asOf = new Date()) {
  return withDbErrors(async () => {
    const row = await db('dashboard_sessions')
      .where({ token_hash: hashToken(token) })
      .where('expires_at', '>', asOf)
      .first();
    if (!row) return null;
    await db('dashboard_sessions').where({ id: row.id }).update({ last_seen_at: asOf });
    let identity = {};
    try { identity = JSON.parse(row.identity_json || '{}'); } catch { identity = {}; }
    return { discordId: row.discord_id, identity, expiresAt: row.expires_at };
  }, { ...CTX, method: 'findValid' });
}
export async function destroy(token) {
  if (!token) return 0;
  return withDbErrors(async () => db('dashboard_sessions').where({ token_hash: hashToken(token) }).delete(), { ...CTX, method: 'destroy' });
}
export async function deleteExpired(asOf = new Date()) {
  return withDbErrors(async () => db('dashboard_sessions').where('expires_at', '<=', asOf).delete(), { ...CTX, method: 'deleteExpired' });
}
