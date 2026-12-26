const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { auditRepo } = require('../database/repositories');
const { createDatabaseBackup, listBackups } = require('../systems/backupSystem');
const { createNaeroEmbed, errorEmbed } = require('../utils/embeds');
const logger = require('../utils/logger');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Create an atomic SQLite snapshot backup in the backups directory.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { filename } = await createDatabaseBackup(config);
      const recent = listBackups(config).slice(0, 5);
      auditRepo.log('database_backup_created', interaction.user.id, null, { filename });

      await interaction.editReply({
        embeds: [
          createNaeroEmbed({
            title: 'Database Backup Created',
            description: `Saved snapshot \`${filename}\`.`,
            color: BRAND.successColor,
            fields: [
              {
                name: 'Recent Backups',
                value: recent.map((name) => `• \`${name}\``).join('\n'),
                inline: false,
              },
            ],
          }),
        ],
      });
    } catch (err) {
      logger.error('BackupCommand', 'Database backup failed', err);
      await interaction.editReply({
        embeds: [errorEmbed('Backup Failed', err.message || 'Could not write database snapshot.')],
      });
    }
  },
};
