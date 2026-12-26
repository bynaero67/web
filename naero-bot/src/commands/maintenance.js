const { ActivityType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { readRebuilderConfig } = require('../config/rebuilderConfig');
const { auditRepo } = require('../database/repositories');
const { getMaintenanceState, setMaintenanceState } = require('../systems/maintenanceSystem');
const { updateServerStats } = require('../systems/statsSystem');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('maintenance')
    .setDescription('Enable or disable maintenance lock for non-owner users.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((opt) =>
      opt.setName('enabled').setDescription('Whether maintenance mode is enabled').setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('reason')
        .setDescription('Reason displayed to users while maintenance mode is active')
        .setRequired(false)
        .setMaxLength(500)
    ),

  async execute(interaction, { client, config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const enabled = interaction.options.getBoolean('enabled', true);
    const reason = interaction.options.getString('reason');
    const state = setMaintenanceState(enabled, reason);

    if (client.user) {
      const rc = readRebuilderConfig();
      const cleanText = typeof rc.presenceText === 'string' ? rc.presenceText.trim() : '';
      client.user.setPresence({
        status: state.enabled ? 'dnd' : rc.presenceStatus || 'online',
        activities: state.enabled
          ? [{ name: 'Maintenance Mode', type: ActivityType.Watching }]
          : cleanText
            ? [{ name: cleanText, type: ActivityType.Custom, state: cleanText }]
            : [],
      });
    }

    if (interaction.guild) {
      void updateServerStats(interaction.guild, {
        force: true,
        hubStatusOverride: !state.enabled,
      }).catch(() => null);
    }

    auditRepo.log('maintenance_toggled', interaction.user.id, null, state);

    const current = getMaintenanceState();
    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: current.enabled ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled',
          description: current.enabled
            ? `Non-owner commands and interactive panels are temporarily paused.\n\n**Reason:** ${current.reason}`
            : 'All public commands and panels are now accepting requests normally.',
          color: current.enabled ? BRAND.warningColor : BRAND.successColor,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
