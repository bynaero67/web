const fs = require('node:fs');
const path = require('node:path');
const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { successEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('reload')
    .setDescription('Reload slash command modules from disk (owner only).')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, { client, config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const commandsDir = __dirname;
    const files = fs.readdirSync(commandsDir).filter((f) => f.endsWith('.js'));
    let reloaded = 0;

    for (const file of files) {
      const fullPath = path.join(commandsDir, file);
      delete require.cache[require.resolve(fullPath)];
      const mod = require(fullPath);
      if (mod?.data && typeof mod.execute === 'function') {
        client.commands.set(mod.data.name, mod);
        reloaded += 1;
      }
    }

    await interaction.reply({
      embeds: [successEmbed('Commands Reloaded', `Reloaded **${reloaded}** slash command module(s) from disk.`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
