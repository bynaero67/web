const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { keyRepo } = require('../database/repositories');
const { createNaeroEmbed, errorEmbed } = require('../utils/embeds');
const { assertOwnerInteraction, isBotOwner } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('keyinfo')
    .setDescription('Inspect full metadata and claim state for a specific Naero key.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('key')
        .setDescription('Exact license key (e.g., NR-XX-XXX-XX)')
        .setRequired(true)
        .setAutocomplete(true)
    ),

  async autocomplete(interaction, { config }) {
    if (!isBotOwner(interaction.user?.id, config)) {
      await interaction.respond([]);
      return;
    }
    const query = interaction.options.getFocused();
    const matches = keyRepo.searchKeys(query, 20);
    await interaction.respond(
      matches.map((k) => ({
        name: `${k.key_value} (${k.status.toUpperCase()} · ${k.tier})`,
        value: k.key_value,
      }))
    );
  },

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const rawKey = interaction.options.getString('key', true).trim().toUpperCase();
    const record = keyRepo.findByKey(rawKey);
    if (!record) {
      await interaction.reply({
        embeds: [errorEmbed('Key Not Found', `No stored key matches \`${rawKey}\`.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const fields = [
      { name: 'Key', value: `\`${record.key_value}\``, inline: false },
      { name: 'Status', value: record.status.toUpperCase(), inline: true },
      { name: 'Tier', value: record.tier, inline: true },
      { name: 'Created By', value: `<@${record.created_by}>`, inline: true },
      { name: 'Created At', value: `<t:${Math.floor(new Date(record.created_at).getTime() / 1000)}:f>`, inline: true },
    ];

    if (record.claimed_by) {
      fields.push({ name: 'Claimed By', value: `<@${record.claimed_by}> (\`${record.claimed_by}\`)`, inline: true });
    }
    if (record.claimed_at) {
      fields.push({
        name: 'Claimed At',
        value: `<t:${Math.floor(new Date(record.claimed_at).getTime() / 1000)}:f>`,
        inline: true,
      });
    }
    if (record.revoked_by) {
      fields.push({ name: 'Revoked By', value: `<@${record.revoked_by}>`, inline: true });
    }
    if (record.notes) {
      fields.push({ name: 'Notes', value: record.notes, inline: false });
    }

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: 'License Key Details',
          color: BRAND.accentColor,
          fields,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
