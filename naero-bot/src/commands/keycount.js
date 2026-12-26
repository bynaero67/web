const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { keyRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('keycount')
    .setDescription('View exact counts of available, claimed, revoked, and total keys.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const counts = keyRepo.getCounts();
    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: 'Naero Key Inventory Counts',
          color: BRAND.accentColor,
          fields: [
            { name: 'Available', value: String(counts.available), inline: true },
            { name: 'Claimed', value: String(counts.claimed), inline: true },
            { name: 'Revoked', value: String(counts.revoked), inline: true },
            { name: 'Total Stored', value: String(counts.total), inline: true },
          ],
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
