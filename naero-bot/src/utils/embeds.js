const fs = require('node:fs');
const path = require('node:path');
const { AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { BRAND } = require('../config/constants');

const BANNER_DIR = path.resolve(__dirname, '..', '..', 'assets', 'banners');
const VALID_BANNERS = new Set([
  'welcome',
  'rules',
  'faq',
  'verify',
  'get-key',
  'access',
  'loader',
  'support',
  'youtube',
  'goodbye',
]);
const BANNER_ALIASES = {
  key: 'access',
  'claim-a-key': 'access',
  'key-help': 'access',
  'youtube-uploads': 'youtube',
  'bug-report': 'support',
  'game-request': 'support',
  'script-support': 'support',
};
const BANNER_FALLBACK = {
  rules: 'welcome',
  faq: 'rules',
  verify: 'access',
  'get-key': 'access',
  loader: 'access',
  youtube: 'loader',
  goodbye: 'welcome',
};

function resolveBannerFile(key) {
  for (const ext of ['png', 'jpg']) {
    const candidate = path.join(BANNER_DIR, `${key}.${ext}`);
    if (fs.existsSync(candidate)) {
      return { filePath: candidate, ext };
    }
  }
  return null;
}

function resolvePanelBanner(bannerKey) {
  if (BRAND.panelBannerUrl && /^https:\/\//i.test(BRAND.panelBannerUrl)) {
    return { imageUrl: BRAND.panelBannerUrl, files: [] };
  }
  const normalizedKey = BANNER_ALIASES[bannerKey] || bannerKey;
  const safeKey = VALID_BANNERS.has(normalizedKey) ? normalizedKey : null;
  if (!safeKey) return { imageUrl: null, files: [] };

  let chosenKey = safeKey;
  let found = resolveBannerFile(chosenKey);
  if (!found && BANNER_FALLBACK[chosenKey]) {
    chosenKey = BANNER_FALLBACK[chosenKey];
    found = resolveBannerFile(chosenKey);
  }
  if (!found) return { imageUrl: null, files: [] };

  const fileName = `naero-${chosenKey}.${found.ext}`;
  return {
    imageUrl: `attachment://${fileName}`,
    files: [new AttachmentBuilder(found.filePath, { name: fileName })],
  };
}

const PANEL_ACCENTS = {
  obsidian: 0x08090b,
  rules: 0x141518,
  faq: 0x1b1d21,
  verify: 0xb51f32,
  access: 0xb51f32,
  loader: 0x801c2b,
  support: 0xb51f32,
  youtube: 0xb51f32,
  goodbye: 0x1b1d21,
  welcome: 0x0d0e10,
};

function createNaeroEmbed({
  title,
  description,
  color = BRAND.accentColor,
  fields = [],
  thumbnail = null,
  image = null,
  author = null,
  footerText = BRAND.footerText,
  showTimestamp = true,
}) {
  const embed = new EmbedBuilder().setColor(color);

  if (footerText) embed.setFooter({ text: footerText });
  if (showTimestamp) embed.setTimestamp();
  if (author && author.name) embed.setAuthor(author);
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);
  if (fields.length > 0) embed.addFields(fields);
  return embed;
}

function sectionHeader(label) {
  return `**${String(label || '').trim()}**`;
}

function stepLine(num, text) {
  return `**${String(num).padStart(2, '0')}**  ·  ${text}`;
}

function buildBannerPanel({
  bannerKey,
  title,
  description,
  color = null,
  fields = [],
  thumbnail = null,
  image = null,
}) {
  const { imageUrl, files } = resolvePanelBanner(bannerKey);
  const heroUrl = image || imageUrl;

  const embed = createNaeroEmbed({
    title: title || undefined,
    description: description || undefined,
    color: color ?? BRAND.accentColor,
    fields,
    thumbnail,
    image: heroUrl || null,
    footerText: BRAND.footerText || 'NAERO • Official System',
    showTimestamp: false,
  });

  return { embeds: [embed], embed, files };
}

function successEmbed(title, description, fields = []) {
  return createNaeroEmbed({
    description: `### ${title}\n${description}`,
    color: BRAND.successColor,
    fields,
    footerText: BRAND.footerText || 'NAERO • Official System',
    showTimestamp: false,
  });
}

function warningEmbed(title, description, fields = []) {
  return createNaeroEmbed({
    description: `### ${title}\n${description}`,
    color: BRAND.warningColor,
    fields,
    footerText: BRAND.footerText || 'NAERO • Official System',
    showTimestamp: false,
  });
}

function errorEmbed(title, description, fields = []) {
  return createNaeroEmbed({
    description: `### ${title}\n${description}`,
    color: BRAND.errorColor,
    fields,
    footerText: BRAND.footerText || 'NAERO • Official System',
    showTimestamp: false,
  });
}

function formatChannelMention(channelsMap, slug) {
  const id = channelsMap && channelsMap[slug];
  return id ? `<#${id}>` : `\`#${slug}\``;
}

function stripChannelNameDecoration(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^[▸╔═╭╰─•·\s]+/u, '')
    .replace(/[═╮╯─\s]+$/u, '')
    .replace(/^[^a-z0-9]*[・│┃|\-]+\s*/u, '')
    .replace(/^[^a-z0-9]+/u, '')
    .replace(/\s+/g, '-')
    .trim();
}

function isSendableTextChannel(ch) {
  if (!ch) return false;
  const { ChannelType } = require('discord.js');
  return (
    (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement) &&
    typeof ch.isTextBased === 'function' &&
    ch.isTextBased()
  );
}

async function resolveChannelBySlug(guild, slug) {
  if (!guild || !slug) return null;
  const { configRepo } = require('../database/repositories');
  const logger = require('./logger');
  const cfg = configRepo.getServerConfig(guild.id);
  const savedId = cfg.channels?.[slug];

  if (savedId) {
    const direct = await guild.channels.fetch(savedId).catch(() => null);
    if (isSendableTextChannel(direct)) return direct;
  }

  const fetched = await guild.channels.fetch().catch(() => null);
  if (!fetched) return null;

  const target = String(slug).toLowerCase().trim();
  const candidates = [...fetched.values()].filter(isSendableTextChannel);

  // 1. Exact match after stripping emojis/box-drawing prefixes (e.g. "📜┃rules" -> "rules")
  let found = candidates.find((ch) => stripChannelNameDecoration(ch.name) === target);

  // 2. Hyphen/exact segment match (avoid "script-support" stealing "support")
  if (!found) {
    found = candidates.find((ch) => {
      const lower = String(ch.name || '').toLowerCase();
      return lower === target || lower.endsWith(`-${target}`) || lower.endsWith(`┃${target}`) || lower.endsWith(`│${target}`) || lower.endsWith(`・${target}`);
    });
  }

  // 3. Fallback substring match only if nothing more specific matched
  if (!found) {
    found = candidates.find((ch) => {
      const normalized = stripChannelNameDecoration(ch.name);
      return normalized.includes(target) && (target !== 'support' || !normalized.includes('script-support'));
    });
  }

  if (found) {
    configRepo.saveServerConfig(guild.id, { channels: { [slug]: found.id } });
    logger.info('PanelResolver', `Auto-resolved #${slug} -> #${found.name} (${found.id}) and saved to server_config.`);
  }

  return found || null;
}

module.exports = {
  PANEL_ACCENTS,
  buildBannerPanel,
  createNaeroEmbed,
  resolvePanelBanner,
  resolveChannelBySlug,
  stripChannelNameDecoration,
  sectionHeader,
  stepLine,
  successEmbed,
  warningEmbed,
  errorEmbed,
  formatChannelMention,
};
