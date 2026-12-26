const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, warningEmbed } = require('../utils/embeds');
const { logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Lock the current or selected channel for @everyone.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addChannelOption((o) => o.setName('channel').setDescription('Channel to lock'))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for locking').setMaxLength(300)),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Manage Channels` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const ch = interaction.options.getChannel('channel') || interaction.channel;
    const reason = interaction.options.getString('reason') || 'Channel locked by staff.';

    await ch.permissionOverwrites.edit(interaction.guild.roles.everyone.id, { SendMessages: false });
    await logModAction(interaction.guild, {
      action: 'Lock',
      moderator: interaction.user,
      targetId: ch.id,
      targetLabel: `<#${ch.id}>`,
      reason,
    });

    await interaction.reply({
      embeds: [warningEmbed('Channel Locked', `<#${ch.id}> has been locked.\nReason: ${reason}`)],
    });
  },
};
