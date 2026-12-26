const crypto = require('node:crypto');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
} = require('discord.js');
const { BUTTON_IDS, CHANNELS } = require('../config/constants');
const { auditRepo, configRepo } = require('../database/repositories');
const { parseHexColor } = require('../config/rebuilderConfig');
const { buildBannerPanel, createNaeroEmbed, stripChannelNameDecoration } = require('../utils/embeds');
const { buildFaqPayload, buildRulesPayload } = require('./infoSystem');
const { buildVerifyPanelPayload } = require('./verifySystem');
const { buildGetKeyPanelPayload, buildKeyClaimPanelPayload } = require('./keySystem');
const { buildLoaderPanelPayload } = require('./scriptSystem');
const { PANEL_DEFINITIONS, buildPanelPayload } = require('./supportSystem');
const { buildYoutubePanelPayload } = require('./youtubeSystem');

const BUILTIN_PANELS = [
  {
    id: 'rules',
    label: 'Rules',
    description: 'Community guidelines and license policy panel.',
    channelSlug: CHANNELS.RULES,
    panelKey: 'rulesMessageId',
    matchCustomIds: [],
    matchTitles: ['rules'],
    build: (guild) => buildRulesPayload(guild),
  },
  {
    id: 'faq',
    label: 'FAQ',
    description: 'NAERO FAQ & troubleshooting panel (diff style).',
    channelSlug: CHANNELS.FAQ,
    panelKey: 'faqMessageId',
    matchCustomIds: [],
    matchTitles: ['faq'],
    build: () => buildFaqPayload(),
  },
  {
    id: 'verify',
    label: 'Verification',
    description: 'Interactive Verify Account button panel.',
    channelSlug: CHANNELS.VERIFY,
    panelKey: 'verifyMessageId',
    matchCustomIds: [BUTTON_IDS.VERIFY_START, BUTTON_IDS.VERIFY_OPEN_MODAL],
    matchTitles: ['verify'],
    build: (guild) => buildVerifyPanelPayload(guild.id, guild.iconURL({ size: 128 })),
  },
  {
    id: 'get-key',
    label: 'Get Key',
    description: 'Interactive key duration & provider verification link generator panel.',
    channelSlug: CHANNELS.GET_KEY,
    panelKey: 'getKeyMessageId',
    matchCustomIds: [BUTTON_IDS.CLAIM_KEY, BUTTON_IDS.VIEW_MY_KEY],
    matchTitles: ['get key'],
    build: () => buildGetKeyPanelPayload(),
  },
  {
    id: 'claim-a-key',
    label: 'Claim a Key',
    description: 'Plan selector and private license key claim panel.',
    channelSlug: CHANNELS.CLAIM_KEY,
    panelKey: 'claimKeyMessageId',
    matchCustomIds: [BUTTON_IDS.CLAIM_KEY, BUTTON_IDS.VIEW_MY_KEY],
    matchTitles: ['claim a key', 'license key'],
    build: (guild) => buildKeyClaimPanelPayload(guild.id, guild.iconURL({ size: 128 })),
  },
  {
    id: 'loader-scripts',
    label: 'Loader Scripts',
    description: 'PC and Mobile loader script copy panel.',
    channelSlug: CHANNELS.LOADER_SCRIPTS,
    panelKey: 'loaderScriptsMessageId',
    matchCustomIds: [BUTTON_IDS.LOADER_COPY_LINK, BUTTON_IDS.LOADER_INSTALL_GUIDE],
    matchTitles: ['loader'],
    build: () => buildLoaderPanelPayload(),
  },
  {
    id: 'youtube',
    label: 'YouTube Uploads',
    description: 'YouTube channel feed & subscribe panel.',
    channelSlug: CHANNELS.YOUTUBE_UPLOADS,
    panelKey: 'youtubeMessageId',
    matchCustomIds: [],
    matchTitles: ['youtube'],
    build: () => buildYoutubePanelPayload(),
  },
  ...PANEL_DEFINITIONS.map((def) => ({
    id: def.category,
    label: def.title,
    description: def.description.replace(/\*\*/g, ''),
    channelSlug: def.channelSlug,
    panelKey: def.panelKey,
    matchCustomIds: [`${BUTTON_IDS.SUPPORT_OPEN_PREFIX}${def.category}`],
    matchTitles: [def.title.toLowerCase(), def.buttonLabel.toLowerCase()],
    build: (guild) => buildPanelPayload(def, guild.iconURL({ size: 128 })),
  })),
];

function getBuiltinPanelDef(panelId) {
  return BUILTIN_PANELS.find((p) => p.id === panelId) || null;
}

function getChannelKey(panelKey) {
  return `${panelKey}ChannelId`;
}

async function resolveGuildTextChannel(guild, explicitChannelId, fallbackSlug, fallbackSavedChannelId) {
  const tryFetch = async (id) => {
    if (!id) return null;
    const ch = await guild.channels.fetch(id).catch(() => null);
    return ch && ch.isTextBased() && ch.type !== ChannelType.GuildCategory ? ch : null;
  };

  if (explicitChannelId) {
    const ch = await tryFetch(explicitChannelId);
    if (!ch) throw new Error('Selected Discord channel was not found or is not text-based.');
    return ch;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const bySaved = await tryFetch(fallbackSavedChannelId);
  if (bySaved) return bySaved;

  if (fallbackSlug) {
    const byConfig = await tryFetch(cfg.channels[fallbackSlug]);
    if (byConfig) return byConfig;

    const fetched = await guild.channels.fetch().catch(() => null);
    if (fetched) {
      const target = fallbackSlug.toLowerCase();
      const textList = [...fetched.values()].filter(
        (c) => c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
      );
      const match =
        textList.find((c) => stripChannelNameDecoration(c.name) === target) ||
        textList.find((c) => {
          const normalized = stripChannelNameDecoration(c.name);
          return normalized.includes(target) && (target !== 'support' || !normalized.includes('script-support'));
        });
      if (match) return match;
    }
  }

  return null;
}

function messageMatchesPanel(msg, clientUserId, def) {
  if (!msg || msg.author?.id !== clientUserId) return false;
  if (Array.isArray(def.matchCustomIds) && def.matchCustomIds.length > 0) {
    for (const row of msg.components || []) {
      for (const comp of row.components || []) {
        if (def.matchCustomIds.includes(comp.customId)) return true;
      }
    }
  }
  if (Array.isArray(def.matchTitles) && def.matchTitles.length > 0 && Array.isArray(msg.embeds)) {
    for (const emb of msg.embeds) {
      const title = (emb.title || '').toLowerCase();
      if (title && def.matchTitles.some((t) => title.includes(t))) return true;
    }
  }
  return false;
}

function getCustomPanelsList(cfg) {
  const raw = cfg?.panels?.customPanels;
  return Array.isArray(raw) ? raw : [];
}

async function listPanels(guild, clientUserId) {
  const cfg = configRepo.getServerConfig(guild.id);
  const fetched = await guild.channels.fetch().catch(() => null);
  const channelById = new Map();
  if (fetched) {
    for (const ch of fetched.values()) {
      if (ch) channelById.set(ch.id, ch);
    }
  }

  const builtins = BUILTIN_PANELS.map((def) => {
    const savedChannelId = cfg.panels[getChannelKey(def.panelKey)] || null;
    const mappedChannelId = cfg.channels[def.channelSlug] || null;
    let resolvedChannelId = savedChannelId || mappedChannelId || null;

    if (!resolvedChannelId && fetched) {
      const target = def.channelSlug.toLowerCase();
      const textList = [...fetched.values()].filter(
        (c) => c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
      );
      const fallback =
        textList.find((c) => stripChannelNameDecoration(c.name) === target) ||
        textList.find((c) => {
          const normalized = stripChannelNameDecoration(c.name);
          return normalized.includes(target) && (target !== 'support' || !normalized.includes('script-support'));
        });
      if (fallback) resolvedChannelId = fallback.id;
    }

    const ch = resolvedChannelId ? channelById.get(resolvedChannelId) : null;
    const messageId = cfg.panels[def.panelKey] || null;

    return {
      id: def.id,
      label: def.label,
      description: def.description,
      channelSlug: def.channelSlug,
      channelId: ch ? ch.id : resolvedChannelId,
      channelName: ch ? ch.name : null,
      messageId,
      live: Boolean(messageId),
    };
  });

  const customPanels = getCustomPanelsList(cfg).map((cp) => {
    const ch = cp.channelId ? channelById.get(cp.channelId) : null;
    return {
      ...cp,
      channelName: ch ? ch.name : cp.channelName || null,
      channelExists: Boolean(ch),
    };
  });

  const textChannels = [];
  if (fetched) {
    for (const ch of fetched.values()) {
      if (!ch) continue;
      if (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) {
        textChannels.push({
          id: ch.id,
          name: ch.name,
          parentName: ch.parent ? ch.parent.name : null,
          position: ch.rawPosition ?? 0,
        });
      }
    }
    textChannels.sort((a, b) => a.position - b.position);
  }

  return {
    guildName: guild.name,
    botUserId: clientUserId,
    builtins,
    customPanels,
    channels: textChannels,
  };
}

async function sendBuiltinPanel(guild, clientUserId, { panelId, channelId, forceNew = true }) {
  const def = getBuiltinPanelDef(panelId);
  if (!def) throw new Error(`Unknown panel ID: ${panelId}`);

  const cfg = configRepo.getServerConfig(guild.id);
  const savedChannelId = cfg.panels[getChannelKey(def.panelKey)] || null;
  const targetChannel = await resolveGuildTextChannel(guild, channelId, def.channelSlug, null);
  if (!targetChannel) {
    throw new Error(
      `No Discord channel found for "${def.label}". Pick a target channel manually or run Add Missing Channels.`
    );
  }

  const payload = def.build(guild);
  const existingMsgId = cfg.panels[def.panelKey] || null;

  // Delete previous tracked message if replacing or moving channels
  if (existingMsgId) {
    const prevChannel = await resolveGuildTextChannel(guild, null, def.channelSlug, savedChannelId).catch(() => null);
    if (prevChannel) {
      const prevMsg = await prevChannel.messages.fetch(existingMsgId).catch(() => null);
      if (prevMsg) {
        if (!forceNew && prevChannel.id === targetChannel.id) {
          await prevMsg.edit(payload);
          configRepo.saveServerConfig(guild.id, {
            panels: {
              [def.panelKey]: prevMsg.id,
              [getChannelKey(def.panelKey)]: targetChannel.id,
            },
          });
          return {
            panelId: def.id,
            label: def.label,
            channelId: targetChannel.id,
            channelName: targetChannel.name,
            messageId: prevMsg.id,
            updated: true,
          };
        }
        await prevMsg.delete().catch(() => null);
      }
    }
  }

  const sent = await targetChannel.send(payload);
  configRepo.saveServerConfig(guild.id, {
    panels: {
      [def.panelKey]: sent.id,
      [getChannelKey(def.panelKey)]: targetChannel.id,
    },
  });

  auditRepo.log('panel_sent', clientUserId, guild.id, {
    panelId: def.id,
    channelId: targetChannel.id,
    messageId: sent.id,
  });

  return {
    panelId: def.id,
    label: def.label,
    channelId: targetChannel.id,
    channelName: targetChannel.name,
    messageId: sent.id,
    updated: false,
  };
}

async function removeBuiltinPanel(guild, clientUserId, { panelId }) {
  const def = getBuiltinPanelDef(panelId);
  if (!def) throw new Error(`Unknown panel ID: ${panelId}`);

  const cfg = configRepo.getServerConfig(guild.id);
  const existingMsgId = cfg.panels[def.panelKey] || null;
  const savedChannelId = cfg.panels[getChannelKey(def.panelKey)] || null;
  let deletedCount = 0;

  const checkedChannelIds = new Set();
  const candidates = [];
  for (const id of [savedChannelId, cfg.channels[def.channelSlug]]) {
    if (!id || checkedChannelIds.has(id)) continue;
    checkedChannelIds.add(id);
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (ch && ch.isTextBased()) candidates.push(ch);
  }
  if (candidates.length === 0) {
    const fallback = await resolveGuildTextChannel(guild, null, def.channelSlug, null).catch(() => null);
    if (fallback) candidates.push(fallback);
  }

  for (const ch of candidates) {
    if (existingMsgId) {
      const msg = await ch.messages.fetch(existingMsgId).catch(() => null);
      if (msg) {
        const ok = await msg.delete().then(() => true).catch(() => false);
        if (ok) deletedCount += 1;
      }
    }
    // Also clean up any older orphaned copies sent by this bot matching this panel
    const recent = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    if (recent) {
      for (const msg of recent.values()) {
        if (msg.id === existingMsgId) continue;
        if (messageMatchesPanel(msg, clientUserId, def)) {
          const ok = await msg.delete().then(() => true).catch(() => false);
          if (ok) deletedCount += 1;
        }
      }
    }
  }

  configRepo.saveServerConfig(guild.id, {
    panels: {
      [def.panelKey]: null,
      [getChannelKey(def.panelKey)]: null,
    },
  });

  auditRepo.log('panel_removed', clientUserId, guild.id, {
    panelId: def.id,
    deletedCount,
  });

  return {
    panelId: def.id,
    label: def.label,
    deletedCount,
  };
}

function buildCustomPanelComponents({ buttonMode, buttonLabel, buttonUrl }) {
  const mode = String(buttonMode || 'none').trim();
  if (mode === 'none') return [];

  const label = (typeof buttonLabel === 'string' && buttonLabel.trim() ? buttonLabel.trim() : '').slice(0, 80);

  if (mode === 'link') {
    const url = typeof buttonUrl === 'string' ? buttonUrl.trim() : '';
    if (!/^https?:\/\//i.test(url)) {
      throw new Error('Link button URL must start with https:// or http://');
    }
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(label || 'Open Link')
          .setURL(url)
      ),
    ];
  }

  if (mode === 'verify') {
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(BUTTON_IDS.VERIFY_START)
          .setLabel(label || 'Verify Account')
          .setEmoji('✅')
          .setStyle(ButtonStyle.Success)
      ),
    ];
  }

  if (mode === 'claim-key') {
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(BUTTON_IDS.CLAIM_KEY)
          .setLabel(label || 'Claim Key')
          .setEmoji('🔑')
          .setStyle(ButtonStyle.Primary)
      ),
    ];
  }

  const supportMatch = PANEL_DEFINITIONS.find((d) => d.category === mode);
  if (supportMatch) {
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`${BUTTON_IDS.SUPPORT_OPEN_PREFIX}${supportMatch.category}`)
          .setLabel(label || supportMatch.buttonLabel)
          .setEmoji(supportMatch.icon || '💬')
          .setStyle(supportMatch.buttonStyle || ButtonStyle.Primary)
      ),
    ];
  }

  throw new Error(`Unsupported panel button mode: ${mode}`);
}

async function sendCustomPanel(guild, clientUserId, payload = {}) {
  const channelId = typeof payload.channelId === 'string' ? payload.channelId.trim() : '';
  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 200) : '';
  const description = typeof payload.description === 'string' ? payload.description.trim().slice(0, 3800) : '';
  const buttonMode = typeof payload.buttonMode === 'string' ? payload.buttonMode.trim() : 'none';
  const buttonLabel = typeof payload.buttonLabel === 'string' ? payload.buttonLabel.trim().slice(0, 80) : '';
  const buttonUrl = typeof payload.buttonUrl === 'string' ? payload.buttonUrl.trim().slice(0, 500) : '';
  const useBanner = Boolean(payload.useBanner);

  if (!channelId) throw new Error('Target channel is required.');
  if (!title && !description) throw new Error('Panel title or description is required.');

  const channel = await resolveGuildTextChannel(guild, channelId, null, null);
  const components = buildCustomPanelComponents({ buttonMode, buttonLabel, buttonUrl });

  let messagePayload;
  if (useBanner) {
    const { embeds, files } = buildBannerPanel({
      bannerKey: buttonMode === 'verify' ? 'verify' : buttonMode === 'claim-key' ? 'access' : 'support',
      title: title || 'Panel',
      description: description || undefined,
    });
    messagePayload = { embeds, files, components };
  } else {
    const embed = createNaeroEmbed({
      title: title || 'Panel',
      description: description || undefined,
      color: parseHexColor(payload.accentColorHex, 0x181818),
    });
    messagePayload = { embeds: [embed], components };
  }

  const sent = await channel.send(messagePayload);
  const entry = {
    id: `cp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    title: title || 'Custom Panel',
    description: description.slice(0, 240),
    channelId: channel.id,
    channelName: channel.name,
    messageId: sent.id,
    buttonMode,
    buttonLabel: buttonLabel || null,
    createdAt: new Date().toISOString(),
  };

  const cfg = configRepo.getServerConfig(guild.id);
  const nextCustom = [entry, ...getCustomPanelsList(cfg)].slice(0, 50);
  configRepo.saveServerConfig(guild.id, { panels: { customPanels: nextCustom } });

  auditRepo.log('custom_panel_sent', clientUserId, guild.id, {
    customPanelId: entry.id,
    channelId: channel.id,
    messageId: sent.id,
    buttonMode,
  });

  return entry;
}

async function removeCustomPanel(guild, clientUserId, { customPanelId }) {
  const id = typeof customPanelId === 'string' ? customPanelId.trim() : '';
  if (!id) throw new Error('customPanelId is required.');

  const cfg = configRepo.getServerConfig(guild.id);
  const existing = getCustomPanelsList(cfg);
  const target = existing.find((item) => item.id === id);
  if (!target) throw new Error('Custom panel not found.');

  let deleted = false;
  if (target.channelId && target.messageId) {
    const ch = await guild.channels.fetch(target.channelId).catch(() => null);
    if (ch && ch.isTextBased()) {
      const msg = await ch.messages.fetch(target.messageId).catch(() => null);
      if (msg) {
        deleted = await msg.delete().then(() => true).catch(() => false);
      }
    }
  }

  const nextCustom = existing.filter((item) => item.id !== id);
  configRepo.saveServerConfig(guild.id, { panels: { customPanels: nextCustom } });

  auditRepo.log('custom_panel_removed', clientUserId, guild.id, {
    customPanelId: id,
    deleted,
  });

  return { id, deleted };
}

module.exports = {
  BUILTIN_PANELS,
  listPanels,
  sendBuiltinPanel,
  removeBuiltinPanel,
  sendCustomPanel,
  removeCustomPanel,
};
