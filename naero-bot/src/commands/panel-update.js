const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { publishSupportPanels } = require('../systems/supportSystem');
const { publishVerifyPanel } = require('../systems/verifySystem');
const { successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('panel-update')
    .setDescription('Refresh all existing Naero panels in-place without duplicates.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const results = [];
    if (await publishVerifyPanel(interaction.guild, { forceNew: false }).catch(() => null)) results.push('Verify');
    if (await publishKeyClaimPanel(interaction.guild, { forceNew: false }).catch(() => null)) results.push('Key Access');
    if (await publishLoaderPanel(interaction.guild, { forceNew: false }).catch(() => null)) results.push('Loader');
    const support = await publishSupportPanels(interaction.guild, { forceNew: false }).catch(() => []);
    if (support.length) results.push(`Support (${support.length})`);

    await interaction.editReply({
      embeds: [
        successEmbed(
          'Panels Refreshed',
          results.length
            ? `Updated: **${results.join(', ')}**.`
            : 'No configured panels were found. Run `/setup` first.'
        ),
      ],
    });
  },
};
