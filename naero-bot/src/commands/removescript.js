const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { auditRepo, scriptRepo } = require('../database/repositories');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { successEmbed, warningEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('removescript')
    .setDescription('Remove the stored PC or Mobile loader script and refresh the panel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('platform')
        .setDescription('Platform script to remove')
        .setRequired(true)
        .addChoices(
          { name: 'PC', value: 'pc' },
          { name: 'Mobile', value: 'mobile' }
        )
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const platform = interaction.options.getString('platform', true);
    const removed = scriptRepo.remove(platform);
    if (!removed) {
      await interaction.reply({
        embeds: [warningEmbed('Nothing to Remove', `No ${platform.toUpperCase()} loader script is currently set.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    auditRepo.log('loader_script_removed', interaction.user.id, platform);
    await publishLoaderPanel(interaction.guild).catch(() => null);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Script Removed',
          `Removed the stored **${platform.toUpperCase()}** loader script and refreshed \`#loader-scripts\`.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
