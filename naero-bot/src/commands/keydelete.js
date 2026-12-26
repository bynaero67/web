const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { auditRepo, keyRepo } = require('../database/repositories');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { maskKey } = require('../utils/crypto');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction, isBotOwner } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('keydelete')
    .setDescription('Permanently delete a key from the Naero database.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('key')
        .setDescription('Exact license key to delete')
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
    const deleted = keyRepo.deleteByKey(rawKey);
    if (!deleted) {
      await interaction.reply({
        embeds: [errorEmbed('Key Not Found', `No key matching \`${rawKey}\` exists in inventory.`)],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    auditRepo.log('key_deleted', interaction.user.id, null, { keyPreview: maskKey(rawKey) });
    await publishKeyClaimPanel(interaction.guild).catch(() => null);

    await interaction.reply({
      embeds: [successEmbed('Key Deleted', `Key \`${rawKey}\` has been permanently removed.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
