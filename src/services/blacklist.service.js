import * as blacklistRepo from '../db/repositories/blacklist.repository.js';
import * as auditRepo from '../db/repositories/auditLog.repository.js';
import { ValidationError, ConflictError, NotFoundError } from '../utils/errors.js';

const DISCORD_ID_PATTERN = /^\d{17,20}$/;

function validateDiscordId(discordId) {
  const id = String(discordId ?? '').trim();
  if (!DISCORD_ID_PATTERN.test(id)) throw new ValidationError('A valid Discord user ID is required.');
  return id;
}
function validateReason(reason) {
  const value = String(reason ?? '').trim();
  if (value.length < 3 || value.length > 500) throw new ValidationError('Reason must be between 3 and 500 characters.');
  return value;
}

export async function isBlacklisted(discordId) {
  const id = String(discordId ?? '').trim();
  if (!id) return null;
  return blacklistRepo.findActiveByDiscordId(id);
}

export async function add({ discordId, discordUsername = null, reason, actorId }) {
  const id = validateDiscordId(discordId);
  const cleanReason = validateReason(reason);
  if (await blacklistRepo.findActiveByDiscordId(id)) throw new ConflictError('This Discord user is already blacklisted.');
  const record = await blacklistRepo.add({ discordId: id, discordUsername, reason: cleanReason, addedBy: actorId });
  await auditRepo.create({
    actorId, action: 'BLACKLIST_ADDED', category: 'USER', targetType: 'BLACKLIST', targetId: id,
    after: { discordId: id, discordUsername, reason: cleanReason, active: true }, reason: cleanReason,
  });
  return record;
}

export async function remove({ discordId, actorId, reason = null }) {
  const id = validateDiscordId(discordId);
  const removalReason = reason ? validateReason(reason) : null;
  const record = await blacklistRepo.remove({ discordId: id, removedBy: actorId, removalReason });
  if (!record) throw new NotFoundError('Active blacklist entry', { discordId: id });
  await auditRepo.create({
    actorId, action: 'BLACKLIST_REMOVED', category: 'USER', targetType: 'BLACKLIST', targetId: id,
    before: { discordId: id, active: true, reason: record.reason },
    after: { discordId: id, active: false, removalReason }, reason: removalReason ?? 'Blacklist entry removed',
  });
  return record;
}

export async function list() {
  return blacklistRepo.listActive({ limit: 100 });
}
