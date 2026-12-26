const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { warnRepo } = require('../database/repositories');
const { errorEmbed, warningEmbed } = require('../utils/embeds');
const { canModerateTarget, logModAction } = require('../utils/modLog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Issue a persistent warning to a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to warn').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason for warning').setRequired(true).setMaxLength(400)),

  async execute(interaction, { config }) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Moderate Members` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const user = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason', true).trim();
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    const guard = canModerateTarget(interaction, member, config);
    if (!guard.ok) {
      await interaction.reply({ embeds: [errorEmbed('Action Blocked', guard.reason)], flags: MessageFlags.Ephemeral });
      return;
    }

    warnRepo.add(interaction.guild.id, user.id, interaction.user.id, reason);
    const total = warnRepo.countByUser(interaction.guild.id, user.id);

    await logModAction(interaction.guild, {
      action: 'Warn',
      moderator: interaction.user,
      targetId: user.id,
      targetLabel: `<@${user.id}> (${user.tag})`,
      reason,
      extra: [{ name: 'Total Warnings', value: String(total), inline: true }],
    });

    await interaction.reply({
      embeds: [warningEmbed('Member Warned', `Warned **${user.tag}** (Total: **${total}**).\nReason: ${reason}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
