const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Unlock the current or selected channel for @everyone.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addChannelOption((o) => o.setName('channel').setDescription('Channel to unlock'))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for unlocking').setMaxLength(300)),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Manage Channels` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const ch = interaction.options.getChannel('channel') || interaction.channel;
    const reason = interaction.options.getString('reason') || 'Channel unlocked by staff.';

    await ch.permissionOverwrites.edit(interaction.guild.roles.everyone.id, { SendMessages: null });
    await logModAction(interaction.guild, {
      action: 'Unlock',
      moderator: interaction.user,
      targetId: ch.id,
      targetLabel: `<#${ch.id}>`,
      reason,
    });

    await interaction.reply({
      embeds: [successEmbed('Channel Unlocked', `<#${ch.id}> is now unlocked.`)],
    });
  },
};
