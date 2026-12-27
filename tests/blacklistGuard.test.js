import { jest } from '@jest/globals';

const isBlacklisted = jest.fn();
const findByDiscordId = jest.fn();
const create = jest.fn();
const getEffectivePermissions = jest.fn();

jest.unstable_mockModule('../src/services/blacklist.service.js', () => ({ isBlacklisted }));
jest.unstable_mockModule('../src/db/repositories/user.repository.js', () => ({ findByDiscordId, create }));
jest.unstable_mockModule('../src/services/permission.service.js', () => ({ getEffectivePermissions }));

const { guard } = await import('../src/bot/permissionGuard.js');

function interaction() {
  const replies = [];
  return {
    user: { id: '123456789012345678', username: 'blocked' },
    commandName: 'ping',
    replied: false,
    deferred: false,
    async reply(payload) { replies.push(payload); this.replied = true; },
    async followUp(payload) { replies.push(payload); },
    async editReply(payload) { replies.push(payload); },
    __replies: replies,
  };
}

describe('global blacklist guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findByDiscordId.mockResolvedValue(null);
    create.mockResolvedValue(null);
    getEffectivePermissions.mockResolvedValue(new Set());
  });

  test('blocks a blacklisted user before command execution or user creation', async () => {
    isBlacklisted.mockResolvedValue({ discord_id: '123456789012345678', reason: 'policy violation' });
    const i = interaction();
    let executed = false;

    await guard(i, {}, async () => { executed = true; });

    expect(executed).toBe(false);
    expect(i.__replies).toHaveLength(1);
    expect(i.__replies[0].embeds[0].data.title).toBe('Access Denied — Blacklisted');
    expect(i.__replies[0].embeds[0].data.description).toContain('contact High Command');
    expect(findByDiscordId).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  test('fails closed if blacklist verification cannot reach the database', async () => {
    isBlacklisted.mockRejectedValue(new Error('database unavailable'));
    const i = interaction();
    let executed = false;

    await guard(i, {}, async () => { executed = true; });

    expect(executed).toBe(false);
    expect(i.__replies[0].embeds[0].data.title).toBe('Access Temporarily Unavailable');
  });

  test('allows a user when there is no active blacklist entry', async () => {
    isBlacklisted.mockResolvedValue(null);
    findByDiscordId.mockResolvedValue({ id: 1, status: 'ACTIVE' });
    const i = interaction();
    let executed = false;

    await guard(i, {}, async () => { executed = true; });

    expect(executed).toBe(true);
  });
});
