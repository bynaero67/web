const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { canModerateTarget, logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Remove an active timeout from a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to untimeout').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for removing timeout').setMaxLength(400)),

  async execute(interaction, { config }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Moderate Members` permission.')], flags: MessageFlags.Ephemeral });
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

    await member.timeout(null, `${interaction.user.tag}: ${reason}`);
    await logModAction(interaction.guild, {
      action: 'Untimeout',
      moderator: interaction.user,
      targetId: user.id,
      targetLabel: `<@${user.id}> (${user.tag})`,
      reason,
    });

    await interaction.reply({
      embeds: [successEmbed('Timeout Removed', `Removed timeout from **${user.tag}**.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
