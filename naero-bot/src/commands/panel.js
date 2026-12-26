const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { publishSupportPanels } = require('../systems/supportSystem');
const { publishVerifyPanel } = require('../systems/verifySystem');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('panel')
    .setDescription('Publish or refresh a specific Naero panel without duplicating messages.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((o) =>
      o
        .setName('type')
        .setDescription('Panel to publish or refresh')
        .setRequired(true)
        .addChoices(
          { name: 'Verify', value: 'verify' },
          { name: 'Key Access', value: 'keys' },
          { name: 'Loader', value: 'loader' },
          { name: 'Support', value: 'support' }
        )
    )
    .addBooleanOption((o) => o.setName('force_new').setDescription('Delete and post a fresh panel message')),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const type = interaction.options.getString('type', true);
    const forceNew = interaction.options.getBoolean('force_new') || false;

    try {
      if (type === 'verify') {
        const id = await publishVerifyPanel(interaction.guild, { forceNew });
        if (!id) throw new Error('Verify channel is not configured yet. Run /setup first.');
      } else if (type === 'keys') {
        const id = await publishKeyClaimPanel(interaction.guild, { forceNew });
        if (!id) throw new Error('Claim-a-key channel is not configured yet. Run /setup first.');
      } else if (type === 'loader') {
        const id = await publishLoaderPanel(interaction.guild, { forceNew });
        if (!id) throw new Error('Loader-scripts channel is not configured yet. Run /setup first.');
      } else if (type === 'support') {
        await publishSupportPanels(interaction.guild, { forceNew });
      }

      await interaction.editReply({
        embeds: [successEmbed('Panel Updated', `The **${type}** panel has been published/refreshed cleanly.`)],
      });
    } catch (err) {
      await interaction.editReply({
        embeds: [errorEmbed('Panel Update Failed', err instanceof Error ? err.message : 'Unable to publish panel.')],
      });
    }
  },
};
