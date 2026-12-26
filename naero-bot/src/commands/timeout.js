const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { canModerateTarget, logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Temporarily timeout a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to timeout').setRequired(true))
    .addIntegerOption((o) =>
      o.setName('minutes').setDescription('Duration in minutes (1–40320)').setRequired(true).setMinValue(1).setMaxValue(40320)
    )
    .addStringOption((o) => o.setName('reason').setDescription('Reason for the timeout').setMaxLength(400)),

  async execute(interaction, { config }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Moderate Members` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const user = interaction.options.getUser('user', true);
    const minutes = interaction.options.getInteger('minutes', true);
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

    await member.timeout(minutes * 60 * 1000, `${interaction.user.tag}: ${reason}`);
    await logModAction(interaction.guild, {
      action: 'Timeout',
      moderator: interaction.user,
      targetId: user.id,
      targetLabel: `<@${user.id}> (${user.tag})`,
      reason,
      extra: [{ name: 'Duration', value: `${minutes} minute(s)`, inline: true }],
    });

    await interaction.reply({
      embeds: [successEmbed('Member Timed Out', `Timed out **${user.tag}** for **${minutes} minute(s)**.\nReason: ${reason}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
