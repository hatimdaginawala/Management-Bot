import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import * as blacklistService from '../../services/blacklist.service.js';
import { infoEmbed, successEmbed, errorEmbed } from '../embedBuilders.js';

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

export const meta = { permission: 'blacklist.manage' };

export async function execute(interaction) {
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'add') {
    const target = interaction.options.getUser('user', true);
    if (target.bot) return respond(interaction, {
      embeds: [errorEmbed({ title: 'Invalid Target', description: 'Bot accounts cannot be added to the member blacklist.' })],
      flags: MessageFlags.Ephemeral,
    });
    const reason = interaction.options.getString('reason', true);
    try {
      await blacklistService.add({ discordId: target.id, discordUsername: target.username, reason, actorId: interaction.user.id });
    } catch (err) {
      if (err.code === 'CONFLICT') {
        return respond(interaction, {
          embeds: [infoEmbed({
            title: 'Already Blacklisted',
            description: '<@' + target.id + '> already has an active blacklist entry. No changes were made.',
          })],
          flags: MessageFlags.Ephemeral,
        });
      }
      throw err;
    }
    return respond(interaction, {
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
    return respond(interaction, {
      embeds: [successEmbed({ title: 'Blacklist Entry Removed', description: '<@' + target.id + '> can access commands again, subject to normal permissions.' })],
      flags: MessageFlags.Ephemeral,
    });
  }

  const entries = await blacklistService.list();
  if (!entries.length) return respond(interaction, {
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
  return respond(interaction, {
    embeds: chunks.slice(0, 5).map((description, index) => infoEmbed({
      title: index === 0 ? 'Active Blacklist (' + entries.length + ')' : 'Active Blacklist (continued)',
      description,
    })),
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Respond safely whether the interaction is new, deferred, or already
 * acknowledged by another handler. Never call reply() twice.
 */
async function respond(interaction, payload) {
  if (interaction.deferred) {
    return interaction.editReply({
      content: payload.content,
      embeds: payload.embeds,
      components: payload.components,
      allowedMentions: payload.allowedMentions,
    });
  }
  if (interaction.replied) {
    return interaction.followUp(payload);
  }
  return interaction.reply(payload);
}
