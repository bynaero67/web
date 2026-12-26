const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { canModerateTarget, logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a member from the server with audit logging.')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to kick').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for the kick').setMaxLength(400)),

  async execute(interaction, { config }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.KickMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Kick Members` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const user = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ embeds: [errorEmbed('Member Not Found', 'That user is not in this server.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const guard = canModerateTarget(interaction, member, config);
    if (!guard.ok) {
      await interaction.reply({ embeds: [errorEmbed('Action Blocked', guard.reason)], flags: MessageFlags.Ephemeral });
      return;
    }

    await member.kick(`${interaction.user.tag}: ${reason}`);
    await logModAction(interaction.guild, {
      action: 'Kick',
      moderator: interaction.user,
      targetId: user.id,
      targetLabel: `<@${user.id}> (${user.tag})`,
      reason,
    });

    await interaction.reply({
      embeds: [successEmbed('Member Kicked', `Kicked **${user.tag}** (\`${user.id}\`).\nReason: ${reason}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
