const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { auditRepo, configRepo } = require('../database/repositories');
const { publishInfoPanels, publishRulesPanel, publishFaqPanel } = require('../systems/infoSystem');
const { publishVerifyPanel } = require('../systems/verifySystem');
const { publishGetKeyPanel, publishKeyClaimPanel } = require('../systems/keySystem');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { publishSupportPanels } = require('../systems/supportSystem');
const { publishYoutubePanel } = require('../systems/youtubeSystem');
const {
  createNaeroEmbed,
  errorEmbed,
  formatChannelMention,
  warningEmbed,
} = require('../utils/embeds');
const logger = require('../utils/logger');
const { assertOwnerInteraction } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('publish')
    .setDescription('Publish or refresh Naero interactive embeds across configured channels.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('panel')
        .setDescription('Select which panel to publish or refresh.')
        .setRequired(true)
        .addChoices(
          { name: 'All Panels (Info + Verify + Get Key + Key Claim + Loader + YouTube + Support)', value: 'all' },
          { name: 'Verification Panel (#verify)', value: 'verify' },
          { name: 'Get Key Panel (#get-key)', value: 'get-key' },
          { name: 'Key Claim Panel (#claim-a-key)', value: 'claim' },
          { name: 'Loader Scripts Panel (#loader-scripts)', value: 'loader' },
          { name: 'Rules Panel (#rules)', value: 'rules' },
          { name: 'FAQ Panel (#faq)', value: 'faq' },
          { name: 'YouTube Uploads Panel (#youtube-uploads)', value: 'youtube' },
          { name: 'Rules & FAQ Panels (#rules, #faq)', value: 'info' },
          { name: 'Support & Request Panels (#support, #bug-reports, #game-requests, #script-support, #key-help)', value: 'support' }
        )
    )
    .addBooleanOption((opt) =>
      opt
        .setName('force_new')
        .setDescription('Delete previous tracked panel message and send a fresh one (default: false).')
        .setRequired(false)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const target = interaction.options.getString('panel', true);
    const forceNew = interaction.options.getBoolean('force_new') ?? false;

    try {
      const updated = [];
      const warnings = [];

      if (target === 'all' || target === 'info') {
        const infoPosted = await publishInfoPanels(interaction.guild, { forceNew, warnings });
        updated.push(...infoPosted);
      }
      if (target === 'rules') {
        const mention = await publishRulesPanel(interaction.guild, { forceNew, warnings });
        if (mention) updated.push(mention);
      }
      if (target === 'faq') {
        const mention = await publishFaqPanel(interaction.guild, { forceNew, warnings });
        if (mention) updated.push(mention);
      }
      if (target === 'all' || target === 'verify') {
        if (await publishVerifyPanel(interaction.guild, { forceNew, warnings })) {
          const cfg = configRepo.getServerConfig(interaction.guild.id);
          updated.push(formatChannelMention(cfg.channels, CHANNELS.VERIFY));
        }
      }
      if (target === 'all' || target === 'get-key') {
        if (await publishGetKeyPanel(interaction.guild, { forceNew, warnings })) {
          const cfg = configRepo.getServerConfig(interaction.guild.id);
          updated.push(formatChannelMention(cfg.channels, CHANNELS.GET_KEY));
        }
      }
      if (target === 'all' || target === 'claim') {
        if (await publishKeyClaimPanel(interaction.guild, { forceNew, warnings })) {
          const cfg = configRepo.getServerConfig(interaction.guild.id);
          updated.push(formatChannelMention(cfg.channels, CHANNELS.CLAIM_KEY));
        }
      }
      if (target === 'all' || target === 'loader') {
        if (await publishLoaderPanel(interaction.guild, { forceNew, warnings })) {
          const cfg = configRepo.getServerConfig(interaction.guild.id);
          updated.push(formatChannelMention(cfg.channels, CHANNELS.LOADER_SCRIPTS));
        }
      }
      if (target === 'all' || target === 'youtube') {
        const ytMention = await publishYoutubePanel(interaction.guild, { forceNew, warnings });
        if (ytMention) updated.push(ytMention);
      }
      if (target === 'all' || target === 'support') {
        const supportPosted = await publishSupportPanels(interaction.guild, { forceNew, warnings });
        updated.push(...supportPosted);
      }

      if (updated.length === 0) {
        await interaction.editReply({
          embeds: [
            warningEmbed(
              'No Panels Posted',
              warnings.length > 0
                ? warnings.join('\n')
                : 'Target channels were not found yet. Run `/setup` first to build and register the Naero server layout.'
            ),
          ],
        });
        return;
      }

      auditRepo.log('panels_published', interaction.user.id, interaction.guild.id, {
        target,
        forceNew,
        updatedCount: updated.length,
        warningsCount: warnings.length,
      });

      await interaction.editReply({
        embeds: [
          createNaeroEmbed({
            title: 'Panels Published',
            description: [
              `Successfully published/refreshed: ${updated.join(' · ')}`,
              ...(warnings.length > 0 ? ['', `**Warnings:**\n${warnings.join('\n')}`] : []),
            ].join('\n'),
            color: BRAND.successColor,
          }),
        ],
      });
    } catch (err) {
      logger.error('PublishCommand', 'Failed to publish panels', err);
      await interaction.editReply({
        embeds: [errorEmbed('Publish Failed', err.message || 'Unable to publish panels.')],
      });
    }
  },
};
