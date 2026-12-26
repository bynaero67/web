const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');
const { scriptRepo } = require('../database/repositories');
const { createNaeroEmbed } = require('../utils/embeds');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('getscript')
    .setDescription('View the currently stored PC and/or Mobile loader scripts.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('platform')
        .setDescription('Select platform to inspect (default: both)')
        .setRequired(false)
        .addChoices(
          { name: 'Both (PC + Mobile)', value: 'all' },
          { name: 'PC', value: 'pc' },
          { name: 'Mobile', value: 'mobile' }
        )
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;

    const choice = interaction.options.getString('platform') || 'all';
    const scripts = scriptRepo.getAll();
    const sections = [];

    const defaultScript =
      BRAND.defaultLoadstring || 'loadstring(game:HttpGet("https://naero.cyou/api/loader"))()';

    if (choice === 'all' || choice === 'pc') {
      const pcCode = scripts.pc?.script_content || defaultScript;
      sections.push(`**PC COPY**\n\n\`\`\`lua\n${pcCode}\n\`\`\``);
    }

    if (choice === 'all' || choice === 'mobile') {
      const mobileCode = scripts.mobile?.script_content || defaultScript;
      sections.push(`**MOBILE COPY**\n\n\`${mobileCode}\``);
    }

    await interaction.reply({
      embeds: [
        createNaeroEmbed({
          title: 'Stored Loader Scripts',
          description: sections.join('\n\n'),
          color: BRAND.accentColor,
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
