const { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { auditRepo } = require('../database/repositories');
const { runAutomatedSetup } = require('../systems/setupSystem');
const { publishInfoPanels } = require('../systems/infoSystem');
const { publishVerifyPanel } = require('../systems/verifySystem');
const { publishKeyClaimPanel } = require('../systems/keySystem');
const { publishLoaderPanel } = require('../systems/scriptSystem');
const { publishSupportPanels } = require('../systems/supportSystem');
const { createNaeroEmbed, errorEmbed, formatChannelMention } = require('../utils/embeds');
const logger = require('../utils/logger');
const { assertOwnerInteraction } = require('../utils/permissions');

const { readRebuilderConfig } = require('../config/rebuilderConfig');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Wipe and rebuild Naero emoji channels, categories, roles, permissions, and panels.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption((opt) =>
      opt
        .setName('wipe_everything')
        .setDescription('Delete all existing channels, categories, and roles before rebuilding (default: true).')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('publish_panels')
        .setDescription('Publish/update #welcome, #rules, #verify, #claim-a-key, and #loader-scripts.')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('sync_appearance')
        .setDescription('Apply emoji-styled channel/category names, topics, and slowmodes in place.')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('rebuild_panels')
        .setDescription('Repost fresh panel embeds instead of editing tracked messages.')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('add_missing_only')
        .setDescription('Only create missing channels/roles without touching existing ones.')
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('include_stats_channels')
        .setDescription('Create locked top server stats voice channels (Naero Hub, Members, Boosts).')
        .setRequired(false)
    ),

  async execute(interaction, { config }) {
    if (!(await assertOwnerInteraction(interaction, config))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const defaults = readRebuilderConfig();
      const addMissingOnly =
        interaction.options.getBoolean('add_missing_only') ?? defaults.addMissingOnly;
      const includeStatsChannels =
        interaction.options.getBoolean('include_stats_channels') ?? defaults.includeStatsChannels;
      const wipeBeforeRebuild = addMissingOnly
        ? false
        : (interaction.options.getBoolean('wipe_everything') ?? defaults.wipeBeforeRebuild);
      const shouldPublish =
        Boolean(wipeBeforeRebuild) ||
        (interaction.options.getBoolean('publish_panels') ?? defaults.publishPanels !== false);
      const syncAppearance = interaction.options.getBoolean('sync_appearance') ?? defaults.syncAppearance;
      const rebuildPanels =
        Boolean(wipeBeforeRebuild) ||
        (interaction.options.getBoolean('rebuild_panels') ?? defaults.rebuildPanels !== false);

      const result = await runAutomatedSetup(interaction.guild, {
        syncAppearance,
        wipeBeforeRebuild,
        addMissingOnly,
        includeStatsChannels,
        includeVoiceChannels: defaults.includeVoiceChannels !== false,
        includeSupportCategory: defaults.includeSupportCategory !== false,
        ownerId: config.ownerId,
        ownerUsername: defaults.ownerUsername,
        ownerRoleName: defaults.ownerRoleName,
      });

      const published = [];
      if (shouldPublish) {
        const infoPosted = await publishInfoPanels(interaction.guild, { forceNew: rebuildPanels });
        published.push(...infoPosted);
        if (await publishVerifyPanel(interaction.guild, { forceNew: rebuildPanels })) {
          published.push(formatChannelMention(result.channelsMap, CHANNELS.VERIFY));
        }
        if (await publishKeyClaimPanel(interaction.guild, { forceNew: rebuildPanels })) {
          published.push(formatChannelMention(result.channelsMap, CHANNELS.CLAIM_KEY));
        }
        if (await publishLoaderPanel(interaction.guild, { forceNew: rebuildPanels })) {
          published.push(formatChannelMention(result.channelsMap, CHANNELS.LOADER_SCRIPTS));
        }
        const supportPosted = await publishSupportPanels(interaction.guild, { forceNew: rebuildPanels });
        published.push(...supportPosted);
      }

      auditRepo.log('server_setup', interaction.user.id, interaction.guild.id, {
        wiped: result.wiped,
        deletedChannelsCount: result.deletedChannelsCount,
        deletedRoles: result.deletedRoles,
        createdRoles: result.createdRoles,
        createdCount: result.createdItems.length,
        upgradedCount: result.upgradedItems.length,
        syncedCount: result.syncedItems.length,
        publishedCount: published.length,
      });

      const roleMentions = Object.values(result.rolesMap)
        .map((id) => `<@&${id}>`)
        .join(' · ');

      const fields = [
        {
          name: 'Roles Synchronized',
          value: roleMentions || 'No roles found',
          inline: false,
        },
        {
          name: 'Rebuilder Summary',
          value: [
            ...(result.wiped
              ? [
                  `Removed Channels: **${result.deletedChannelsCount}**`,
                  `Removed Roles: **${result.deletedRoles.length}**`,
                ]
              : []),
            `Created: **${result.createdItems.length}**`,
            `Styled/Upgraded: **${result.upgradedItems.length}**`,
            `Verified/Synced: **${result.syncedItems.length}**`,
          ].join(' · '),
          inline: false,
        },
        {
          name: 'Organized Server Layout',
          value: [
            `**┃・📌・Info & Rules:** ${formatChannelMention(result.channelsMap, CHANNELS.WELCOME)} · ${formatChannelMention(result.channelsMap, CHANNELS.RULES)} · ${formatChannelMention(result.channelsMap, CHANNELS.ANNOUNCEMENTS)} · ${formatChannelMention(result.channelsMap, CHANNELS.FAQ)} · ${formatChannelMention(result.channelsMap, CHANNELS.GOODBYE)}`,
            `**┃・🛡️・Verification:** ${formatChannelMention(result.channelsMap, CHANNELS.VERIFY)}`,
            `**┃・🔑・Key & Loader:** ${formatChannelMention(result.channelsMap, CHANNELS.CLAIM_KEY)} · ${formatChannelMention(result.channelsMap, CHANNELS.LOADER_SCRIPTS)} · ${formatChannelMention(result.channelsMap, CHANNELS.SUPPORTED_GAMES)} · ${formatChannelMention(result.channelsMap, CHANNELS.UPDATES)}`,
            `**┃・💬・Community:** ${formatChannelMention(result.channelsMap, CHANNELS.GENERAL)} · ${formatChannelMention(result.channelsMap, CHANNELS.ENGLISH)} · ${formatChannelMention(result.channelsMap, CHANNELS.SPANISH)} · ${formatChannelMention(result.channelsMap, CHANNELS.RUSSIAN)} · ${formatChannelMention(result.channelsMap, CHANNELS.SHOWCASE)}`,
            `**┃・🎨・Creations:** ${formatChannelMention(result.channelsMap, CHANNELS.MEDIA)} · ${formatChannelMention(result.channelsMap, CHANNELS.SUGGESTIONS)}`,
            `**┃・📺・YouTube:** ${formatChannelMention(result.channelsMap, CHANNELS.YOUTUBE_UPLOADS)} (auto-post, read-only)`,
            `**┃・🎧・Support Desk:** ${formatChannelMention(result.channelsMap, CHANNELS.SUPPORT)} · ${formatChannelMention(result.channelsMap, CHANNELS.KEY_HELP)} · ${formatChannelMention(result.channelsMap, CHANNELS.SCRIPT_SUPPORT)} · ${formatChannelMention(result.channelsMap, CHANNELS.BUG_REPORTS)} · ${formatChannelMention(result.channelsMap, CHANNELS.GAME_REQUESTS)}`,
            `**┃・🟢・Open Tickets:** ${formatChannelMention(result.channelsMap, CHANNELS.OPEN_TICKETS_QUEUE)} + private \`🟢┃ticket-*\` channels`,
          ].join('\n'),
          inline: false,
        },
        {
          name: '╰・🔒・Staff HQ & Logs',
          value: [
            formatChannelMention(result.channelsMap, CHANNELS.STAFF_CHAT),
            formatChannelMention(result.channelsMap, CHANNELS.BOT_COMMANDS),
            formatChannelMention(result.channelsMap, CHANNELS.KEY_MANAGEMENT),
            formatChannelMention(result.channelsMap, CHANNELS.VERIFICATION_LOGS),
          ].join(' · '),
          inline: false,
        },
        {
          name: 'Panels Published',
          value: published.length > 0 ? published.join(' · ') : 'Skipped (run `/publish` when ready)',
          inline: false,
        },
      ];

      if (Array.isArray(result.ownerAssigned) && result.ownerAssigned.length > 0) {
        fields.push({
          name: `Owner Role Promoted (${result.ownerRoleName})`,
          value: result.ownerAssigned
            .map((a) => `<@${a.id}> · \`${a.tag}\` · ID: \`${a.id}\``)
            .join('\n'),
          inline: false,
        });
      }

      if (result.hierarchyWarnings.length > 0) {
        fields.push({
          name: 'Role Hierarchy Notice',
          value: result.hierarchyWarnings
            .map((w) => (w.includes('Move the bot') || w.includes('No member') || w.includes('Could not') || w.startsWith('Created ') ? w : `Move the bot role above **${w}** in Server Settings -> Roles so role swaps succeed.`))
            .join('\n'),
          inline: false,
        });
      }

      const embed = createNaeroEmbed({
        title: `${BRAND.name} Server Rebuilder Complete`,
        description:
          'All emoji-styled categories, channels, permissions, topics, and roles are synchronized safely with zero duplicates.',
        color: result.hierarchyWarnings.length > 0 ? BRAND.warningColor : BRAND.successColor,
        fields,
      });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      logger.error('SetupCommand', 'Automated setup failed', err);
      await interaction.editReply({
        embeds: [
          errorEmbed(
            'Setup Failed',
            `Could not finish automated setup: ${err.message}. Verify the bot holds Manage Roles and Manage Channels with its role positioned above Naero roles.`
          ),
        ],
      });
    }
  },
};
