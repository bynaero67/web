const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { auditRepo } = require('../database/repositories');
const { closeDatabase } = require('../database/db');
const { warningEmbed } = require('../utils/embeds');
const logger = require('../utils/logger');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restart')
    .setDescription('Gracefully close the database and exit so the process manager restarts Naero.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { client, config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    auditRepo.log('bot_restart_requested', interaction.user.id, interaction.guild?.id || null);
    logger.warn('Lifecycle', `Graceful restart triggered by owner ${interaction.user.id}`);

    await interaction.reply({
      embeds: [
        warningEmbed(
          'Restarting Naero',
          'Flushing SQLite WAL state and shutting down for automatic process supervisor restart.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });

    setTimeout(async () => {
      try {
        await client.destroy();
      } catch {
        // ignore
      }
      try {
        closeDatabase();
      } catch {
        // ignore
      }
      process.exit(0);
    }, 600);
  },
};
