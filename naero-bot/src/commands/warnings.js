const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { warnRepo } = require('../database/repositories');
const { createNaeroEmbed, errorEmbed, successEmbed } = require('../utils/embeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('View or clear persistent warnings for a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Member to inspect').setRequired(true))
    .addBooleanOption((o) => o.setName('clear').setDescription('Clear all warnings for this member')),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      await interaction.reply({ embeds: [errorEmbed('Permission Denied', 'You need `Moderate Members` permission.')], flags: MessageFlags.Ephemeral });
      return;
    }

    const user = interaction.options.getUser('user', true);
    const shouldClear = interaction.options.getBoolean('clear') || false;

    if (shouldClear) {
      const removed = warnRepo.clearByUser(interaction.guild.id, user.id);
      await interaction.reply({
        embeds: [successEmbed('Warnings Cleared', `Cleared **${removed}** warning(s) for **${user.tag}**.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const rows = warnRepo.listByUser(interaction.guild.id, user.id).slice(0, 10);
    if (!rows.length) {
      await interaction.reply({
        embeds: [successEmbed('Clean Record', `**${user.tag}** has no recorded warnings.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const desc = rows
      .map(
        (w, i) =>
          `**#${i + 1}** · <t:${Math.floor(new Date(w.created_at).getTime() / 1000)}:R> by <@${w.moderator_id}>\n> ${w.reason}`
      )
      .join('\n\n');

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: `Warnings · ${user.tag}`,
          description: desc.slice(0, 3800),
          color: BRAND.warningColor,
          footerText: BRAND.footerText || 'NAERO • Official System',
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
