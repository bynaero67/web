const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { auditRepo } = require('../database/repositories');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { successEmbed, warningEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('updatescripts')
    .setDescription('Refresh the live #loader-scripts panel with the latest stored scripts.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const messageId = await publishLoaderPanel(interaction.guild);
    if (!messageId) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Loader Channel Not Configured',
            'Could not find `#loader-scripts`. Run `/setup` first so Naero can create and register the channel.'
          ),
        ],
      });
      return;
    }

    auditRepo.log('loader_panel_refreshed', interaction.user.id, interaction.guild.id, { messageId });
    await interaction.editReply({
      embeds: [
        successEmbed('Loader Panel Updated', 'The `#loader-scripts` embed now reflects your latest stored scripts.'),
      ],
    });
  },
};
