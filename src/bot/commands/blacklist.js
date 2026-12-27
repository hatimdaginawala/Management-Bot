import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import * as blacklistService from '../../services/blacklist.service.js';
import { infoEmbed, successEmbed, errorEmbed } from '../embedBuilders.js';
import { AuthorizationError } from '../../utils/errors.js';
import * as permissionService from '../../services/permission.service.js';
import * as userRepo from '../../db/repositories/user.repository.js';

export const data = new SlashCommandBuilder()
  .setName('blacklist')
  .setDescription('Manage users who are denied access to all bot commands.')
  .addSubcommand((sub) => sub
    .setName('add').setDescription('Blacklist a Discord user.')
    .addUserOption((opt) => opt.setName('user').setDescription('Discord user to blacklist').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason for blacklisting').setRequired(true).setMaxLength(500)))
  .addSubcommand((sub) => sub
    .setName('remove').setDescription('Remove a user from the blacklist.')
    .addUserOption((opt) => opt.setName('user').setDescription('Discord user to unblacklist').setRequired(true))
    .addStringOption((opt) => opt.setName('reason').setDescription('Reason for removal').setRequired(false).setMaxLength(500)))
  .addSubcommand((sub) => sub.setName('list').setDescription('List all active blacklist entries.'))
  .toJSON();

export const meta = {};

export async function execute(interaction) {
  await assertPermission(interaction, 'blacklist.manage');
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'add') {
    const target = interaction.options.getUser('user', true);
    if (target.bot) return interaction.reply({
      embeds: [errorEmbed({ title: 'Invalid Target', description: 'Bot accounts cannot be added to the member blacklist.' })],
      flags: MessageFlags.Ephemeral,
    });
    const reason = interaction.options.getString('reason', true);
    await blacklistService.add({ discordId: target.id, discordUsername: target.username, reason, actorId: interaction.user.id });
    return interaction.reply({
      embeds: [successEmbed({
        title: 'User Blacklisted',
        description: '<@' + target.id + '> has been denied access to all bot commands.',
        fields: [{ name: 'Reason', value: reason }],
      })],
      flags: MessageFlags.Ephemeral,
    });
  }

  if (sub === 'remove') {
    const target = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason');
    await blacklistService.remove({ discordId: target.id, actorId: interaction.user.id, reason });
    return interaction.reply({
      embeds: [successEmbed({ title: 'Blacklist Entry Removed', description: '<@' + target.id + '> can access commands again, subject to normal permissions.' })],
      flags: MessageFlags.Ephemeral,
    });
  }

  const entries = await blacklistService.list();
  if (!entries.length) return interaction.reply({
    embeds: [infoEmbed({ title: 'Blacklist', description: 'There are no active blacklist entries.' })],
    flags: MessageFlags.Ephemeral,
  });

  const lines = entries.map((entry) =>
    '• <@' + entry.discord_id + '> (`' + entry.discord_id + '`)\n  **Reason:** ' + entry.reason +
    '\n  **Added:** <t:' + Math.floor(new Date(entry.created_at).getTime() / 1000) + ':R>'
  );
  const chunks = [];
  let current = '';
  for (const line of lines) {
    const next = current ? current + '\n\n' + line : line;
    if (next.length > 3800) { chunks.push(current); current = line; }
    else current = next;
  }
  if (current) chunks.push(current);
  return interaction.reply({
    embeds: chunks.slice(0, 5).map((description, index) => infoEmbed({
      title: index === 0 ? 'Active Blacklist (' + entries.length + ')' : 'Active Blacklist (continued)',
      description,
    })),
    flags: MessageFlags.Ephemeral,
  });
}

async function assertPermission(interaction, permissionKey) {
  const user = await userRepo.findByDiscordId(interaction.user.id);
  if (!user || !(await permissionService.hasPermission(user.id, permissionKey))) {
    throw new AuthorizationError('You do not have permission to perform this action.');
  }
}
