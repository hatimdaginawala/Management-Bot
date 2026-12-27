import { MessageFlags } from 'discord.js';
import { loadCommands, getCommand } from '../commandLoader.js';
import { loadInteractionHandlers, findButton, findModal, findSelect } from '../interactionRouter.js';
import { guard } from '../permissionGuard.js';
import { errorEmbed } from '../embedBuilders.js';
import logger from '../../config/logger.js';
import * as blacklistService from '../../services/blacklist.service.js';

export const name = 'interactionCreate';

let booted = false;
let bootPromise = null;
// Discord can emit the same interaction through duplicate listener registration
// during hot reloads or accidental double wiring. Process each object once.
const handledInteractions = new WeakSet();

export async function execute(interaction) {
  if (handledInteractions.has(interaction)) {
    logger.warn({ interactionId: interaction.id, command: interaction.commandName, customId: interaction.customId }, 'Duplicate interaction delivery ignored');
    return;
  }
  handledInteractions.add(interaction);

  logger.info(
    {
      type: interaction.type,
      commandName: interaction.commandName,
      customId: interaction.customId,
      user: interaction.user?.id,
    },
    'Interaction received'
  );

  try {
    // Load once, and allow a failed boot to be retried by the next interaction.
    if (!booted) {
      if (!bootPromise) {
        bootPromise = (async () => {
          await loadCommands();
          await loadInteractionHandlers();
          booted = true;
        })().finally(() => {
          bootPromise = null;
        });
      }
      await bootPromise;
    }
    // Autocomplete FIRST — these are technically chat input but with
    // a different response mechanism, so they must be dispatched
    // before isChatInputCommand().
    if (interaction.isAutocomplete()) {
      return await handleAutocomplete(interaction);
    }
    if (interaction.isChatInputCommand()) {
      return await handleSlash(interaction);
    }
    if (interaction.isButton()) {
      return await handleButton(interaction);
    }
    if (interaction.isModalSubmit()) {
      return await handleModal(interaction);
    }
    if (
      interaction.isStringSelectMenu() ||
      interaction.isUserSelectMenu() ||
      interaction.isRoleSelectMenu() ||
      interaction.isChannelSelectMenu() ||
      interaction.isMentionableSelectMenu()
    ) {
      return await handleSelect(interaction);
    }

    logger.warn(
      {
        type: interaction.type,
        isChatInput: interaction.isChatInputCommand(),
        isButton: interaction.isButton(),
        isModal: interaction.isModalSubmit(),
        isStringSelect: interaction.isStringSelectMenu(),
        isUserSelect: interaction.isUserSelectMenu(),
      },
      'Interaction fell through dispatch chain'
    );
  } catch (err) {
    logger.error(
      {
        err: err.message,
        stack: err.stack,
        type: interaction.type,
        command: interaction.commandName,
        customId: interaction.customId,
      },
      'Interaction dispatch failed'
    );
    // Report to the audit channel (best-effort).
    if (interaction.client) {
      try {
        const { reportError } = await import('../utils/errorReporter.js');
        await reportError(interaction.client, err, {
          source: 'dispatch',
          command: interaction.commandName,
          customId: interaction.customId,
          userId: interaction.user?.id,
        });
      } catch (reportErr) {
        logger.warn({ err: reportErr.message }, 'Interaction error reporting failed');
      }
    }
    // Only try to reply if this interaction type can be replied to.
    // Autocomplete interactions cannot be replied with embeds.
    if (!interaction.isAutocomplete()) {
      try {
        await respondSafely(interaction, {
          embeds: [errorEmbed({
            title: 'Unexpected Error',
            description: 'Something went wrong handling this interaction.',
          })],
          flags: MessageFlags.Ephemeral,
        });
      } catch {
        // swallow
      }
    }
  }
}

async function handleAutocomplete(interaction) {
  try {
    if (await blacklistService.isBlacklisted(interaction.user?.id)) {
      return interaction.respond([]);
    }
  } catch (err) {
    logger.error({ err: err.message, discordId: interaction.user?.id }, 'Blacklist check failed during autocomplete');
    return interaction.respond([]);
  }

  const command = getCommand(interaction.commandName);
  if (!command || typeof command.autocomplete !== 'function') {
    // Empty response is the correct way to say "no suggestions".
    return interaction.respond([]);
  }
  try {
    await command.autocomplete(interaction);
  } catch (err) {
    logger.error(
      {
        err: err.message,
        stack: err.stack,
        command: interaction.commandName,
        focused: interaction.options.getFocused(),
      },
      'Autocomplete failed'
    );
    // Fall back to an empty response so the user still sees the picker.
    try {
      if (!interaction.responded) await interaction.respond([]);
    } catch {
      // swallow
    }
  }
}

async function handleSlash(interaction) {
  const command = getCommand(interaction.commandName);
  if (!command) {
    logger.error({ commandName: interaction.commandName }, 'Received a slash command that is absent from the local command registry');
    return respondSafely(interaction, {
      embeds: [
        errorEmbed({
          title: 'Unknown Command',
          description: 'This command is not registered.',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  await guard(interaction, command.meta, async (ctx) => {
    await command.execute(interaction, ctx);
  });
}

async function handleButton(interaction) {
  const handler = findButton(interaction.customId);
  if (!handler) {
    logger.debug({ customId: interaction.customId }, 'No handler for button');
    return;
  }
  await guard(interaction, handler.meta, async (ctx) => {
    await handler.execute(interaction, ctx);
  });
}

async function handleModal(interaction) {
  const handler = findModal(interaction.customId);
  if (!handler) {
    logger.debug({ customId: interaction.customId }, 'No handler for modal');
    return;
  }
  await guard(interaction, handler.meta, async (ctx) => {
    await handler.execute(interaction, ctx);
  });
}

async function handleSelect(interaction) {
  const handler = findSelect(interaction.customId);
  if (!handler) {
    logger.warn({ customId: interaction.customId }, 'No handler for select');
    return;
  }
  await guard(interaction, handler.meta, async (ctx) => {
    await handler.execute(interaction, ctx);
  });
}
async function respondSafely(interaction, payload) {
  if (!interaction?.isRepliable?.()) return;
  try {
    if (interaction.deferred) return await interaction.editReply({ content: payload.content, embeds: payload.embeds, components: payload.components, allowedMentions: payload.allowedMentions });
    if (interaction.replied) return await interaction.followUp(payload);
    return await interaction.reply(payload);
  } catch (err) {
    // Discord may have accepted an acknowledgement while the local request timed out.
    if (err?.code === 40060 || interaction.replied || interaction.deferred) {
      logger.debug({ interactionId: interaction.id, err: err.message }, 'Interaction was already acknowledged');
      return;
    }
    throw err;
  }
}
