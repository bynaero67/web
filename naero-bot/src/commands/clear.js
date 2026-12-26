const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Bulk delete recent messages in this channel (1–100).')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption((o) =>
      o.setName('amount').setDescription('Number of messages to delete').setRequired(true).setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Manage Messages` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const amount = interaction.options.getInteger('amount', true);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const deleted = await interaction.channel.bulkDelete(amount, true).catch(() => null);
    const count = deleted ? deleted.size : 0;

    await logModAction(interaction.guild, {
      action: 'Clear',
      moderator: interaction.user,
      targetId: interaction.channelId,
      targetLabel: `<#${interaction.channelId}>`,
      reason: `Bulk deleted ${count} message(s).`,
    });

    await interaction.editReply({
      embeds: [successEmbed('Messages Cleared', `Deleted **${count}** message(s) in <#${interaction.channelId}>.`)],
    });
  },
};
