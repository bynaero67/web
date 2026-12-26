const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { canModerateTarget, logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a member from the server with audit logging.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to ban').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for the ban').setMaxLength(400))
    .addIntegerOption((o) =>
      o.setName('delete_days').setDescription('Delete message history (0–7 days)').setMinValue(0).setMaxValue(7)
    ),

  async execute(interaction, { config }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.BanMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Ban Members` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const user = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const deleteDays = interaction.options.getInteger('delete_days') || 0;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    const guard = canModerateTarget(interaction, member, config);
    if (!guard.ok) {
      await interaction.reply({ embeds: [errorEmbed('Action Blocked', guard.reason)], flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.guild.members.ban(user.id, {
      reason: `${interaction.user.tag}: ${reason}`,
      deleteMessageSeconds: deleteDays * 86400,
    });

    await logModAction(interaction.guild, {
      action: 'Ban',
      moderator: interaction.user,
      targetId: user.id,
      targetLabel: `<@${user.id}> (${user.tag})`,
      reason,
      extra: deleteDays ? [{ name: 'Messages Deleted', value: `${deleteDays} day(s)`, inline: true }] : [],
    });

    await interaction.reply({
      embeds: [successEmbed('Member Banned', `Banned **${user.tag}** (\`${user.id}\`).\nReason: ${reason}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
