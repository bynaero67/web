const fs = require('node:fs');
const path = require('node:path');
const { ActivityType, ChannelType, Client, Collection, GatewayIntentBits } = require('discord.js');
const constants = require('./config/constants');
const { CHANNELS } = constants;
const { getConfig } = require('./config/env');
const { parseHexColor, readRebuilderConfig, writeRebuilderConfig } = require('./config/rebuilderConfig');
const { closeDatabase, initDatabase } = require('./database/db');
const { auditRepo, configRepo } = require('./database/repositories');
const { runAutomatedSetup } = require('./systems/setupSystem');
const { publishInfoPanels } = require('./systems/infoSystem');
const { publishVerifyPanel } = require('./systems/verifySystem');
const { publishGetKeyPanel, publishKeyClaimPanel } = require('./systems/keySystem');
const { publishLoaderPanel } = require('./systems/scriptSystem');
const { publishSupportPanels } = require('./systems/supportSystem');
const { checkYoutubeUploads, publishYoutubePanel } = require('./systems/youtubeSystem');
const { applyNameStyleToGuild } = require('./systems/nameStyleSystem');
const {
  listPanels,
  sendBuiltinPanel,
  removeBuiltinPanel,
  sendCustomPanel,
  removeCustomPanel,
} = require('./systems/panelManager');
const { createNaeroEmbed, formatChannelMention, resolveChannelBySlug } = require('./utils/embeds');
const logger = require('./utils/logger');

function loadCommands(client) {
  client.commands = new Collection();
  const commandsDir = path.join(__dirname, 'commands');
  const files = fs.readdirSync(commandsDir).filter((file) => file.endsWith('.js'));

  for (const file of files) {
    const command = require(path.join(commandsDir, file));
    if (command?.data && typeof command.execute === 'function') {
      client.commands.set(command.data.name, command);
    } else {
      logger.warn('Loader', `Skipped invalid command file: ${file}`);
    }
  }
  logger.info('Loader', `Loaded ${client.commands.size} slash commands.`);
}

function loadEvents(client, config) {
  const eventsDir = path.join(__dirname, 'events');
  const files = fs.readdirSync(eventsDir).filter((file) => file.endsWith('.js'));

  for (const file of files) {
    const event = require(path.join(eventsDir, file));
    if (!event?.name || typeof event.execute !== 'function') {
      logger.warn('Loader', `Skipped invalid event file: ${file}`);
      continue;
    }

    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args, { client, config }));
    } else {
      client.on(event.name, (...args) => event.execute(...args, { client, config }));
    }
  }
}

function registerIpcBridge(client, config, shutdown) {
  if (typeof process.send !== 'function') return;

  const sendReply = (id, ok, resultOrError) => {
    try {
      process.send({
        type: 'rpc_response',
        id,
        ok,
        ...(ok ? { data: resultOrError } : { error: String(resultOrError || 'Unknown error') }),
      });
    } catch {
      // ignore closed IPC channel
    }
  };

  process.on('message', async (message) => {
    if (!message || typeof message !== 'object' || message.type !== 'rpc_request') return;
    const { id, action, payload = {} } = message;

    try {
      if (action === 'ping') {
        sendReply(id, true, {
          ready: client.isReady(),
          tag: client.user?.tag || null,
          avatarUrl: client.user?.displayAvatarURL({ size: 256 }) || null,
        });
        return;
      }

      if (action === 'shutdown') {
        sendReply(id, true, { stopping: true });
        await shutdown('IPC_STOP');
        return;
      }

      if (!client.isReady()) {
        throw new Error('Bot Gateway connection is still initializing. Wait a moment and retry.');
      }

      if (action === 'set_presence') {
        const nextConfig = writeRebuilderConfig({
          presenceStatus: payload.status,
          presenceText: typeof payload.activityText === 'string' ? payload.activityText : '',
        });
        const cleanText = typeof nextConfig.presenceText === 'string' ? nextConfig.presenceText.trim() : '';
        client.user.setPresence({
          status: nextConfig.presenceStatus,
          activities: cleanText
            ? [{ name: cleanText, type: ActivityType.Custom, state: cleanText }]
            : [],
        });
        sendReply(id, true, {
          status: nextConfig.presenceStatus,
          activityText: cleanText,
        });
        return;
      }

      const resolveTargetGuild = async ({ allowSingleGuildFallback = false } = {}) => {
        try {
          const found = await client.guilds.fetch(config.guildId);
          return { guild: found, mismatchNote: null };
        } catch (fetchErr) {
          // Discover servers the bot is actually a member of so users can fix GUILD_ID immediately
          await client.guilds.fetch().catch(() => null);
          const joined = [...client.guilds.cache.values()];

          if (joined.length === 0) {
            throw new Error(
              `Bot is not in any Discord server yet (configured GUILD_ID: ${config.guildId}). Invite the bot to your server first, then try again.`
            );
          }

          if (allowSingleGuildFallback && joined.length === 1) {
            const sole = await client.guilds.fetch(joined[0].id);
            const note = `GUILD_ID in Raw .env (${config.guildId}) does not match this server — applied style to "${sole.name}" (${sole.id}) instead. Update GUILD_ID to ${sole.id} in Raw .env so slash commands work there too.`;
            logger.warn('IPCBridge', note);
            return { guild: sole, mismatchNote: note };
          }

          const list = joined.map((g) => `"${g.name}" (${g.id})`).join(', ');
          const errMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
          throw new Error(
            `Unknown Guild for GUILD_ID ${config.guildId} (${errMsg}). Servers this bot is actually in: ${list}. Update GUILD_ID in Admin → Discord Bot → Raw .env and restart the bot.`
          );
        }
      };

      if (action === 'sync_name_style') {
        const { guild, mismatchNote } = await resolveTargetGuild({ allowSingleGuildFallback: true });
        const result = await applyNameStyleToGuild(guild, client, {
          primaryColorHex: payload.primaryColorHex,
          secondaryColorHex: payload.secondaryColorHex,
          effectId: payload.effectId,
          syncRoleColor: payload.syncRoleColor,
          applyUnicodeFont: payload.applyUnicodeFont,
          nickname: payload.nickname,
          fontId: payload.fontId,
        });
        if (mismatchNote) {
          result.warnings = Array.isArray(result.warnings)
            ? [mismatchNote, ...result.warnings]
            : [mismatchNote];
        }
        sendReply(id, true, result);
        return;
      }

      const { guild } = await resolveTargetGuild({ allowSingleGuildFallback: false });

      if (action === 'send_user_dm') {
        const userId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
        const messageText = typeof payload.message === 'string' ? payload.message.trim().slice(0, 1800) : '';
        const ticketCode = typeof payload.ticketCode === 'string' ? payload.ticketCode : 'NR-TICKET';
        const categoryLabel = typeof payload.categoryLabel === 'string' ? payload.categoryLabel : 'Support';
        const subject = typeof payload.subject === 'string' ? payload.subject : categoryLabel;
        const statusLabel = typeof payload.statusLabel === 'string' ? payload.statusLabel : 'Updated';
        const channelId = typeof payload.channelId === 'string' ? payload.channelId : null;
        const alsoNotifyChannel = Boolean(payload.alsoNotifyChannel);

        let dmDelivered = false;
        let dmError = null;
        let channelMessageUrl = null;

        try {
          const targetUser = await client.users.fetch(userId);
          await targetUser.send({
            embeds: [
              createNaeroEmbed({
                title: `${constants.BRAND.name} Staff Response · ${ticketCode}`,
                description: messageText,
                color: constants.BRAND.accentColor,
                fields: [
                  { name: 'Request', value: subject, inline: true },
                  { name: 'Status', value: statusLabel, inline: true },
                ],
              }),
            ],
          });
          dmDelivered = true;
        } catch (err) {
          dmError = err instanceof Error ? err.message : 'User DMs are closed or unreachable.';
        }

        if ((!dmDelivered || alsoNotifyChannel) && channelId) {
          const ch = await guild.channels.fetch(channelId).catch(() => null);
          if (ch && ch.isTextBased()) {
            const sent = await ch
              .send({
                content: `<@${userId}>`,
                embeds: [
                  createNaeroEmbed({
                    title: `${categoryLabel} Update · ${ticketCode}`,
                    description: messageText,
                    color: constants.BRAND.accentColor,
                  }),
                ],
              })
              .catch(() => null);
            if (sent) channelMessageUrl = sent.url;
          }
        }

        sendReply(id, true, { dmDelivered, dmError, channelMessageUrl });
        return;
      }

      if (action === 'run_rebuilder') {
        const nextCfg = writeRebuilderConfig(payload);
        constants.applyBrandOverrides(nextCfg);

        const addMissingOnly =
          typeof payload.addMissingOnly === 'boolean'
            ? payload.addMissingOnly
            : Boolean(nextCfg.addMissingOnly);
        const includeStatsChannels =
          typeof payload.includeStatsChannels === 'boolean'
            ? payload.includeStatsChannels
            : nextCfg.includeStatsChannels !== false;
        const includeVoiceChannels =
          typeof payload.includeVoiceChannels === 'boolean'
            ? payload.includeVoiceChannels
            : nextCfg.includeVoiceChannels !== false;
        const includeSupportCategory =
          typeof payload.includeSupportCategory === 'boolean'
            ? payload.includeSupportCategory
            : nextCfg.includeSupportCategory !== false;
        const includeCreationsCategory =
          typeof payload.includeCreationsCategory === 'boolean'
            ? payload.includeCreationsCategory
            : nextCfg.includeCreationsCategory !== false;
        const includeYoutubeCategory =
          typeof payload.includeYoutubeCategory === 'boolean'
            ? payload.includeYoutubeCategory
            : nextCfg.includeYoutubeCategory !== false;
        const wipeBeforeRebuild = addMissingOnly
          ? false
          : typeof payload.wipeBeforeRebuild === 'boolean'
            ? payload.wipeBeforeRebuild
            : nextCfg.wipeBeforeRebuild;
        const syncAppearance =
          typeof payload.syncAppearance === 'boolean'
            ? payload.syncAppearance
            : nextCfg.syncAppearance;
        const shouldPublish =
          Boolean(wipeBeforeRebuild) ||
          (typeof payload.publishPanels === 'boolean'
            ? payload.publishPanels
            : nextCfg.publishPanels !== false);
        const rebuildPanels =
          Boolean(wipeBeforeRebuild) ||
          (typeof payload.rebuildPanels === 'boolean'
            ? payload.rebuildPanels
            : nextCfg.rebuildPanels !== false);

        const result = await runAutomatedSetup(guild, {
          syncAppearance,
          wipeBeforeRebuild,
          addMissingOnly,
          includeStatsChannels,
          includeVoiceChannels,
          includeSupportCategory,
          includeCreationsCategory,
          includeYoutubeCategory,
          ownerId: config.ownerId,
          ownerUsername: nextCfg.ownerUsername,
          ownerRoleName: nextCfg.ownerRoleName,
        });
        const published = [];

        if (shouldPublish) {
          const panelWarnings = [];
          const infoPosted = await publishInfoPanels(guild, {
            forceNew: rebuildPanels,
            warnings: panelWarnings,
          }).catch((err) => {
            logger.warn('Rebuilder', `Info panels publish skipped: ${err.message}`);
            panelWarnings.push(`Could not post info panels (#rules / #faq): ${err.message}`);
            return [];
          });
          published.push(...infoPosted);
          if (
            await publishVerifyPanel(guild, {
              forceNew: rebuildPanels,
              warnings: panelWarnings,
            }).catch((err) => {
              logger.warn('Rebuilder', `Verify panel publish skipped: ${err.message}`);
              panelWarnings.push(`Could not post #verify panel: ${err.message}`);
              return false;
            })
          ) {
            const refreshedCfg = configRepo.getServerConfig(guild.id);
            published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.VERIFY));
          }
          if (
            await publishGetKeyPanel(guild, {
              forceNew: rebuildPanels,
              warnings: panelWarnings,
            }).catch((err) => {
              logger.warn('Rebuilder', `Get key panel publish skipped: ${err.message}`);
              panelWarnings.push(`Could not post #get-key panel: ${err.message}`);
              return false;
            })
          ) {
            const refreshedCfg = configRepo.getServerConfig(guild.id);
            published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.GET_KEY));
          }
          if (
            await publishKeyClaimPanel(guild, {
              forceNew: rebuildPanels,
              warnings: panelWarnings,
            }).catch((err) => {
              logger.warn('Rebuilder', `Claim key panel publish skipped: ${err.message}`);
              panelWarnings.push(`Could not post #claim-a-key panel: ${err.message}`);
              return false;
            })
          ) {
            const refreshedCfg = configRepo.getServerConfig(guild.id);
            published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.CLAIM_KEY));
          }
          if (
            await publishLoaderPanel(guild, {
              forceNew: rebuildPanels,
              warnings: panelWarnings,
            }).catch((err) => {
              logger.warn('Rebuilder', `Loader panel publish skipped: ${err.message}`);
              panelWarnings.push(`Could not post #loader-scripts panel: ${err.message}`);
              return false;
            })
          ) {
            const refreshedCfg = configRepo.getServerConfig(guild.id);
            published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.LOADER_SCRIPTS));
          }
          const supportPosted = await publishSupportPanels(guild, {
            forceNew: rebuildPanels,
            warnings: panelWarnings,
          }).catch((err) => {
            logger.warn('Rebuilder', `Support panels publish skipped: ${err.message}`);
            panelWarnings.push(`Could not post support panels: ${err.message}`);
            return [];
          });
          published.push(...supportPosted);
          if (includeYoutubeCategory) {
            const ytMention = await publishYoutubePanel(guild, {
              forceNew: rebuildPanels,
              warnings: panelWarnings,
            }).catch((err) => {
              logger.warn('Rebuilder', `YouTube panel publish skipped: ${err.message}`);
              panelWarnings.push(`Could not post #youtube-uploads panel: ${err.message}`);
              return null;
            });
            if (ytMention) published.push(ytMention);
          }
          if (panelWarnings.length > 0) {
            result.hierarchyWarnings.push(...panelWarnings);
          }
        }

        // Preserve custom bot display style after a wipe/rebuild
        if (nextCfg.nameStyle && (nextCfg.nameStyle.syncRoleColor || nextCfg.nameStyle.applyUnicodeFont)) {
          const colors = Array.isArray(nextCfg.nameStyle.colors) ? nextCfg.nameStyle.colors : [];
          await applyNameStyleToGuild(guild, client, {
            primaryColorHex: colors[0] || '#F2F1ED',
            secondaryColorHex: colors[1] || colors[0] || '#B51F32',
            effectId: nextCfg.nameStyle.effectId || 1,
            syncRoleColor: Boolean(nextCfg.nameStyle.syncRoleColor),
            applyUnicodeFont: Boolean(nextCfg.nameStyle.applyUnicodeFont),
            fontId: nextCfg.nameStyle.fontId || 1,
          }).catch((err) => logger.warn('NameStyle', `Post-rebuild sync skipped: ${err.message}`));
        }

        // Create a fresh permanent invite link (unlimited uses, never expires) and DM it to the owner
        let inviteUrl = null;
        let inviteDmSent = false;
        try {
          const inviteChannelId =
            result.channelsMap[CHANNELS.RULES] ||
            result.channelsMap[CHANNELS.VERIFY] ||
            result.channelsMap[CHANNELS.WELCOME] ||
            result.channelsMap[CHANNELS.GENERAL] ||
            Object.values(result.channelsMap)[0];
          const inviteTarget = inviteChannelId
            ? await guild.channels.fetch(inviteChannelId).catch(() => null)
            : null;
          const fallbackTarget =
            inviteTarget && typeof inviteTarget.createInvite === 'function'
              ? inviteTarget
              : guild.channels.cache.find((c) => typeof c.createInvite === 'function' && c.type === ChannelType.GuildText);
          if (fallbackTarget) {
            const freshInvite = await fallbackTarget.createInvite({
              maxAge: 0,
              maxUses: 0,
              unique: true,
              reason: 'Naero Server Rebuilder — permanent invite link for owner',
            });
            inviteUrl = freshInvite.url || `https://discord.gg/${freshInvite.code}`;
            logger.info('Rebuilder', `Created permanent invite link: ${inviteUrl}`);

            const ownerCandidates = [...new Set([config.ownerId, guild.ownerId].filter(Boolean))];
            for (const targetId of ownerCandidates) {
              try {
                const ownerUser = await client.users.fetch(targetId);
                await ownerUser.send({
                  embeds: [
                    createNaeroEmbed({
                      title: `${guild.name} — Server Rebuilt`,
                      description: [
                        'Your server rebuild is complete. Here is a fresh permanent invite link:',
                        '',
                        `**Invite:** ${inviteUrl}`,
                        '**Uses:** Unlimited · **Expiration:** Never',
                      ].join('\n'),
                      color: constants.BRAND.successColor,
                    }),
                  ],
                });
                inviteDmSent = true;
                break;
              } catch (dmErr) {
                logger.warn('Rebuilder', `Could not DM invite to ${targetId}: ${dmErr.message}`);
              }
            }
          }
        } catch (invErr) {
          logger.warn('Rebuilder', `Could not create post-rebuild invite: ${invErr.message}`);
        }

        auditRepo.log('server_setup', config.ownerId, guild.id, {
          source: 'fortress_panel',
          wiped: result.wiped,
          addMissingOnly: result.addMissingOnly,
          includeStatsChannels: result.includeStatsChannels,
          ownerRoleName: result.ownerRoleName,
          ownerAssigned: result.ownerAssigned,
          deletedChannelsCount: result.deletedChannelsCount,
          deletedRoles: result.deletedRoles,
          createdRoles: result.createdRoles,
          createdCount: result.createdItems.length,
          upgradedCount: result.upgradedItems.length,
          syncedCount: result.syncedItems.length,
          publishedCount: published.length,
          inviteUrl,
          inviteDmSent,
        });

        sendReply(id, true, {
          guildName: guild.name,
          wiped: result.wiped,
          addMissingOnly: result.addMissingOnly,
          includeStatsChannels: result.includeStatsChannels,
          ownerRoleName: result.ownerRoleName,
          ownerUsername: result.ownerUsername,
          ownerAssigned: result.ownerAssigned,
          deletedChannels: result.deletedChannelsCount,
          deletedRoles: result.deletedRoles,
          skippedChannels: result.skippedChannels,
          skippedRoles: result.skippedRoles,
          createdRoles: result.createdRoles,
          syncedRoles: result.syncedRoles,
          createdItems: result.createdItems,
          upgradedItems: result.upgradedItems,
          syncedItems: result.syncedItems,
          publishedPanels: published,
          hierarchyWarnings: result.hierarchyWarnings,
          inviteUrl,
          inviteDmSent,
        });
        return;
      }

      if (action === 'wipe_and_remake_panels') {
        const nextCfg = writeRebuilderConfig(payload);
        constants.applyBrandOverrides(nextCfg);
        // Keep #welcome reserved strictly for member join cards (never wipe join cards).
        const panelChannelSlugs = [
          CHANNELS.RULES,
          CHANNELS.FAQ,
          CHANNELS.VERIFY,
          CHANNELS.GET_KEY,
          CHANNELS.CLAIM_KEY,
          CHANNELS.LOADER_SCRIPTS,
          CHANNELS.GAME_REQUESTS,
          CHANNELS.SCRIPT_SUPPORT,
          CHANNELS.BUG_REPORTS,
          CHANNELS.SUPPORT,
          CHANNELS.KEY_HELP,
          CHANNELS.YOUTUBE_UPLOADS,
        ];
        let deletedMessages = 0;
        const warnings = [];

        for (const slug of panelChannelSlugs) {
          const ch = await resolveChannelBySlug(guild, slug);
          if (!ch) continue;
          const msgs = await ch.messages.fetch({ limit: 50 }).catch(() => null);
          if (!msgs) continue;
          for (const msg of msgs.values()) {
            if (msg.author?.id === client.user?.id) {
              const removed = await msg.delete().then(() => true).catch(() => false);
              if (removed) deletedMessages += 1;
            }
          }
        }

        // Clear saved tracked panel IDs so every single panel is recreated fresh
        configRepo.saveServerConfig(guild.id, {
          panels: {
            welcomeMessageId: null,
            rulesMessageId: null,
            faqMessageId: null,
            onboardingMessageId: null,
            verifyMessageId: null,
            getKeyMessageId: null,
            claimKeyMessageId: null,
            loaderScriptsMessageId: null,
            youtubeMessageId: null,
            gameRequestsMessageId: null,
            scriptSupportMessageId: null,
            bugReportsMessageId: null,
            supportMessageId: null,
            keyHelpMessageId: null,
          },
        });

        const published = [];
        const infoPosted = await publishInfoPanels(guild, { forceNew: true, warnings }).catch((err) => {
          warnings.push(`Info panels failed: ${err.message}`);
          return [];
        });
        published.push(...infoPosted);
        if (
          await publishVerifyPanel(guild, { forceNew: true, warnings }).catch((err) => {
            warnings.push(`#verify panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.VERIFY));
        }
        if (
          await publishGetKeyPanel(guild, { forceNew: true, warnings }).catch((err) => {
            warnings.push(`#get-key panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.GET_KEY));
        }
        if (
          await publishKeyClaimPanel(guild, { forceNew: true, warnings }).catch((err) => {
            warnings.push(`#claim-a-key panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.CLAIM_KEY));
        }
        if (
          await publishLoaderPanel(guild, { forceNew: true, warnings }).catch((err) => {
            warnings.push(`#loader-scripts panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.LOADER_SCRIPTS));
        }
        const supportPosted = await publishSupportPanels(guild, { forceNew: true, warnings }).catch((err) => {
          warnings.push(`Support panels failed: ${err.message}`);
          return [];
        });
        published.push(...supportPosted);
        if (nextCfg.includeYoutubeCategory !== false) {
          const ytMention = await publishYoutubePanel(guild, { forceNew: true, warnings }).catch((err) => {
            warnings.push(`#youtube-uploads panel failed: ${err.message}`);
            return null;
          });
          if (ytMention) published.push(ytMention);
        }

        auditRepo.log('wipe_remake_panels', config.ownerId, guild.id, {
          deletedMessages,
          publishedCount: published.length,
          warningsCount: warnings.length,
        });

        if (published.length === 0) {
          const detail =
            warnings.length > 0
              ? warnings.join(' | ')
              : 'No matching panel channels were found in the server or the bot lacks Send Messages / Attach Files permissions. Run the Server Rebuilder first.';
          sendReply(id, false, `0 panels were posted. ${detail}`);
          return;
        }

        sendReply(id, true, {
          guildName: guild.name,
          deletedMessages,
          publishedPanels: published,
          warnings,
        });
        return;
      }

      if (action === 'post_all_panels') {
        const nextCfg = writeRebuilderConfig(payload);
        constants.applyBrandOverrides(nextCfg);
        const warnings = [];
        const published = [];

        const infoPosted = await publishInfoPanels(guild, { forceNew: false, warnings }).catch((err) => {
          warnings.push(`Info panels failed: ${err.message}`);
          return [];
        });
        published.push(...infoPosted);

        if (
          await publishVerifyPanel(guild, { forceNew: false, warnings }).catch((err) => {
            warnings.push(`#verify panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.VERIFY));
        }

        if (
          await publishGetKeyPanel(guild, { forceNew: false, warnings }).catch((err) => {
            warnings.push(`#get-key panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.GET_KEY));
        }

        if (
          await publishKeyClaimPanel(guild, { forceNew: false, warnings }).catch((err) => {
            warnings.push(`#claim-a-key panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.CLAIM_KEY));
        }

        if (
          await publishLoaderPanel(guild, { forceNew: false, warnings }).catch((err) => {
            warnings.push(`#loader-scripts panel failed: ${err.message}`);
            return null;
          })
        ) {
          const refreshedCfg = configRepo.getServerConfig(guild.id);
          published.push(formatChannelMention(refreshedCfg.channels, CHANNELS.LOADER_SCRIPTS));
        }

        const supportPosted = await publishSupportPanels(guild, { forceNew: false, warnings }).catch((err) => {
          warnings.push(`Support panels failed: ${err.message}`);
          return [];
        });
        published.push(...supportPosted);
        if (nextCfg.includeYoutubeCategory !== false) {
          const ytMention = await publishYoutubePanel(guild, { forceNew: false, warnings }).catch((err) => {
            warnings.push(`#youtube-uploads panel failed: ${err.message}`);
            return null;
          });
          if (ytMention) published.push(ytMention);
        }

        auditRepo.log('post_all_panels', config.ownerId, guild.id, {
          publishedCount: published.length,
          warningsCount: warnings.length,
        });

        if (published.length === 0) {
          const detail =
            warnings.length > 0
              ? warnings.join(' | ')
              : 'No matching panel channels were found in the server or the bot lacks Send Messages / Attach Files permissions. Run the Server Rebuilder first.';
          sendReply(id, false, `0 panels were posted. ${detail}`);
          return;
        }

        sendReply(id, true, {
          guildName: guild.name,
          deletedMessages: 0,
          publishedPanels: published,
          warnings,
        });
        return;
      }

      if (action === 'list_panels') {
        const data = await listPanels(guild, client.user?.id || config.ownerId);
        sendReply(id, true, data);
        return;
      }

      if (action === 'send_panel') {
        const data = await sendBuiltinPanel(guild, client.user?.id || config.ownerId, {
          panelId: payload.panelId,
          channelId: payload.channelId || null,
          forceNew: payload.forceNew !== false,
        });
        sendReply(id, true, data);
        return;
      }

      if (action === 'remove_panel') {
        const data = await removeBuiltinPanel(guild, client.user?.id || config.ownerId, {
          panelId: payload.panelId,
        });
        sendReply(id, true, data);
        return;
      }

      if (action === 'send_custom_panel') {
        const data = await sendCustomPanel(guild, client.user?.id || config.ownerId, payload);
        sendReply(id, true, data);
        return;
      }

      if (action === 'remove_custom_panel') {
        const data = await removeCustomPanel(guild, client.user?.id || config.ownerId, {
          customPanelId: payload.customPanelId,
        });
        sendReply(id, true, data);
        return;
      }

      if (action === 'youtube_sync_latest') {
        const currentRc = readRebuilderConfig();
        const patch = {};
        if (typeof payload.youtubeEnabled === 'boolean') patch.youtubeEnabled = payload.youtubeEnabled;
        if (typeof payload.youtubeChannelUrl === 'string') {
          const trimmed = payload.youtubeChannelUrl.trim();
          patch.youtubeChannelUrl = trimmed;
          if (trimmed !== currentRc.youtubeChannelUrl) {
            patch.youtubeChannelId = '';
          }
        }
        if (typeof payload.youtubePingEveryone === 'boolean') patch.youtubePingEveryone = payload.youtubePingEveryone;
        if (Object.keys(patch).length > 0) writeRebuilderConfig(patch);

        const ytResult = await checkYoutubeUploads(guild, {
          forcePost: Boolean(payload.forcePost !== false),
          overrideUrl: typeof payload.youtubeChannelUrl === 'string' ? payload.youtubeChannelUrl : undefined,
          overridePing: typeof payload.youtubePingEveryone === 'boolean' ? payload.youtubePingEveryone : undefined,
        });
        if (payload.forcePost !== false && !ytResult.posted) {
          sendReply(id, false, ytResult.reason || 'Could not post latest YouTube video.');
          return;
        }
        sendReply(id, true, ytResult);
        return;
      }

      if (action === 'publish_onboarding_panel') {
        sendReply(id, false, { error: 'Onboarding has been removed from this bot.' });
        return;
      }

      if (action === 'list_channels') {
        const fetched = await guild.channels.fetch();
        const channels = [];
        for (const ch of fetched.values()) {
          if (!ch) continue;
          if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
            channels.push({
              id: ch.id,
              name: ch.name,
              parentName: ch.parent ? ch.parent.name : null,
              position: ch.rawPosition ?? 0,
              type: ch.type,
            });
          }
        }
        channels.sort((a, b) => a.position - b.position);
        sendReply(id, true, { guildName: guild.name, channels });
        return;
      }

      if (action === 'send_message') {
        const channelId = typeof payload.channelId === 'string' ? payload.channelId.trim() : '';
        if (!channelId) throw new Error('Target channelId is required.');
        const channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
          throw new Error('Selected Discord channel is unavailable or not text-based.');
        }

        const mode = payload.mode === 'plain' ? 'plain' : 'embed';
        const title = typeof payload.title === 'string' ? payload.title.trim() : '';
        const content = typeof payload.content === 'string' ? payload.content.trim() : '';
        const pingEveryone = Boolean(payload.pingEveryone);

        if (!content && !title) {
          throw new Error('Message content cannot be empty.');
        }

        let sent;
        if (mode === 'plain') {
          const textBody = `${pingEveryone ? '@everyone ' : ''}${title ? `**${title}**\n` : ''}${content}`.trim();
          sent = await channel.send({
            content: textBody,
            allowedMentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
          });
        } else {
          const embed = createNaeroEmbed({
            title: title || constants.BRAND.name,
            description: content || undefined,
            color: parseHexColor(payload.accentColorHex, constants.BRAND.accentColor),
          });
          sent = await channel.send({
            content: pingEveryone ? '@everyone' : undefined,
            embeds: [embed],
            allowedMentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
          });
        }

        sendReply(id, true, {
          messageId: sent.id,
          channelId: channel.id,
          channelName: channel.name,
          url: sent.url,
        });
        return;
      }

      throw new Error(`Unsupported IPC action: ${action}`);
    } catch (err) {
      logger.error('IPCBridge', `Failed action "${action}"`, err);
      sendReply(id, false, err instanceof Error ? err.message : String(err));
    }
  });
}

async function main() {
  const initialBrand = readRebuilderConfig();
  constants.applyBrandOverrides(initialBrand);

  const config = getConfig({ requireToken: true });
  initDatabase(config.dbPath);

  const buildClient = (intents) => {
    const c = new Client({ intents });
    loadCommands(c);
    loadEvents(c, config);
    c.on('error', (err) => logger.error('DiscordClient', 'Client error', err));
    c.on('shardDisconnect', (event, id) =>
      logger.warn('DiscordShard', `Shard ${id} disconnected (code ${event.code})`)
    );
    c.on('shardReconnecting', (id) => logger.info('DiscordShard', `Shard ${id} reconnecting...`));
    return c;
  };

  let activeClient = null;
  const shutdown = async (signal) => {
    logger.info('Lifecycle', `Received ${signal}, shutting down cleanly...`);
    try {
      await activeClient?.destroy();
    } catch {
      // ignore
    }
    try {
      closeDatabase();
    } catch {
      // ignore
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => logger.error('Process', 'Unhandled promise rejection', reason));
  process.on('uncaughtException', (err) => logger.error('Process', 'Uncaught exception', err));

  const tryLogin = async (intents) => {
    const c = buildClient(intents);
    activeClient = c;
    try {
      await c.login(config.token);
      return c;
    } catch (err) {
      try {
        await c.destroy();
      } catch {
        // ignore
      }
      throw err;
    }
  };

  let loggedInClient;
  try {
    loggedInClient = await tryLogin([GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/disallowed intents/i.test(msg)) {
      logger.warn(
        'Gateway',
        'Server Members Intent is disabled in Discord Developer Portal. Retrying without GuildMembers intent so bot stays online (enable Server Members Intent under Bot → Privileged Gateway Intents for auto-welcome events).'
      );
      loggedInClient = await tryLogin([GatewayIntentBits.Guilds]);
    } else {
      throw err;
    }
  }

  registerIpcBridge(loggedInClient, config, shutdown);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  logger.error('Bootstrap', 'Failed to start Naero bot', err);
  if (typeof process.send === 'function') {
    try {
      process.send({ type: 'fatal_error', error: message });
    } catch {
      // ignore closed IPC channel
    }
  }
  try {
    closeDatabase();
  } catch {
    // ignore
  }
  process.exit(1);
});
