const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Set slowmode delay (seconds) on the current channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) =>
      o.setName('seconds').setDescription('Slowmode delay in seconds (0 to disable)').setRequired(true).setMinValue(0).setMaxValue(21600)
    ),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Manage Channels` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const seconds = interaction.options.getInteger('seconds', true);
    await interaction.channel.setRateLimitPerUser(seconds, `Set by ${interaction.user.tag}`);

    await logModAction(interaction.guild, {
      action: 'Slowmode',
      moderator: interaction.user,
      targetId: interaction.channelId,
      targetLabel: `<#${interaction.channelId}>`,
      reason: seconds === 0 ? 'Slowmode disabled.' : `Set to ${seconds}s.`,
    });

    await interaction.reply({
      embeds: [
        successEmbed(
          'Slowmode Updated',
          seconds === 0
            ? `Disabled slowmode in <#${interaction.channelId}>.`
            : `Set slowmode in <#${interaction.channelId}> to **${seconds}s**.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
