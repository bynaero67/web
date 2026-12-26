const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { errorEmbed, successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sync')
    .setDescription('Re-sync all slash commands to the configured Discord guild (owner only).')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { client, config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const payload = Array.from(client.commands.values()).map((c) => c.data.toJSON());
      await interaction.guild.commands.set(payload);
      await interaction.editReply({
        embeds: [successEmbed('Commands Synced', `Registered **${payload.length}** slash command(s) in this server.`)],
      });
    } catch (err) {
      await interaction.editReply({
        embeds: [errorEmbed('Sync Failed', err instanceof Error ? err.message : 'Unable to sync slash commands.')],
      });
    }
  },
};
