const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { auditRepo } = require('../database/repositories');
const { listBackups, restoreDatabaseBackup } = require('../systems/backupSystem');
const { publishInfoPanels } = require('../systems/infoSystem');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { publishVerifyPanel } = require('../systems/verifySystem');
const { createNaeroEmbed, errorEmbed } = require('../utils/embeds');
const logger = require('../utils/logger');
const { assertOwnerInteraction, isBotOwner } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restore')
    .setDescription('Restore Naero SQLite state from a named snapshot inside backups/.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('filename')
        .setDescription('Backup filename (leave empty to list snapshots)')
        .setRequired(false)
        .setAutocomplete(true)
    ),

  async autocomplete(interaction, { config }) {
    if (!isBotOwner(interaction.user?.id, config)) {
      await interaction.respond([]);
      return;
    }
    const query = String(interaction.options.getFocused() || '').toLowerCase();
    const files = listBackups(config)
      .filter((f) => !query || f.toLowerCase().includes(query))
      .slice(0, 20);
    await interaction.respond(files.map((f) => ({ name: f, value: f })));
  },

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const requested = interaction.options.getString('filename');
    if (!requested) {
      const available = listBackups(config).slice(0, 10);
      await interaction.reply({
        embeds: [
          createNaeroEmbed({
            title: 'Available Database Backups',
            description:
              available.length > 0
                ? available.map((f) => `• \`${f}\``).join('\n')
                : 'No `.db` backup snapshots found yet. Run `/backup` first.',
            color: BRAND.accentColor,
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { filename } = restoreDatabaseBackup(config, requested);
      auditRepo.log('database_restored', interaction.user.id, null, { filename });

      await publishInfoPanels(interaction.guild).catch(() => null);
      await publishVerifyPanel(interaction.guild).catch(() => null);
      await publishKeyClaimPanel(interaction.guild).catch(() => null);
      await publishLoaderPanel(interaction.guild).catch(() => null);

      await interaction.editReply({
        embeds: [
          createNaeroEmbed({
            title: 'Database Restored',
            description: `Active database state restored cleanly from \`${filename}\` and live panels refreshed.`,
            color: BRAND.successColor,
          }),
        ],
      });
    } catch (err) {
      logger.error('RestoreCommand', 'Database restore failed', err);
      await interaction.editReply({
        embeds: [errorEmbed('Restore Failed', err.message || 'Unable to restore backup file.')],
      });
    }
  },
};
