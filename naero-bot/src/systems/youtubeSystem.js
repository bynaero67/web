const fs = require('node:fs');
const path = require('node:path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { BRAND, CHANNELS } = require('../config/constants');
const { readRebuilderConfig, writeRebuilderConfig } = require('../config/rebuilderConfig');
const { configRepo } = require('../database/repositories');
const { buildBannerPanel, createNaeroEmbed, resolveChannelBySlug } = require('../utils/embeds');
const logger = require('../utils/logger');

const ALLOWED_YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const YT_CONSENT_COOKIE = 'CONSENT=YES+cb.20210328-17-p0.en+FX+678; SOCS=CAI';
let pollTimer = null;
let checking = false;

function getStateFilePath() {
  const rootDir = path.resolve(__dirname, '..', '..');
  const dataDir = path.resolve(rootDir, process.env.DATA_DIR || './data');
  return path.join(dataDir, 'youtube-state.json');
}

function readYoutubeState() {
  try {
    const filePath = getStateFilePath();
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
    }
  } catch {
    // ignore corrupt state
  }
  return {};
}

function writeYoutubeState(patch = {}) {
  const current = readYoutubeState();
  const next = { ...current, ...patch };
  try {
    const filePath = getStateFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  } catch (err) {
    logger.warn('YouTube', `Failed saving YouTube state: ${err.message}`);
  }
  return next;
}

function decodeXml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&amp;/g, '&')
    .trim();
}

function extractSafeChannelIdFromInput(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^UC[a-zA-Z0-9_-]{20,26}$/.test(value)) {
    return value;
  }
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://www.youtube.com/${value.replace(/^\/+/, '')}`);
    if (parsed.protocol !== 'https:' || !ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    const match = parsed.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]{20,26})/);
    if (match) return match[1];
  } catch {
    return null;
  }
  return null;
}

function normalizeYoutubeLookupUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^@[a-zA-Z0-9._-]{2,40}$/.test(value)) {
    return `https://www.youtube.com/${value}`;
  }
  if (/^UC[a-zA-Z0-9_-]{20,26}$/.test(value)) {
    return `https://www.youtube.com/channel/${value}`;
  }
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://www.youtube.com/${value.replace(/^\/+/, '')}`);
    if (parsed.protocol !== 'https:' || !ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    parsed.pathname = parsed.pathname.replace(/\/(videos|shorts|streams|playlists|community|featured|about)\/?$/i, '');
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

async function resolveYoutubeChannelId(rawInput, cachedChannelId = '') {
  const direct = extractSafeChannelIdFromInput(rawInput);
  if (direct) return direct;

  if (!rawInput && /^UC[a-zA-Z0-9_-]{20,26}$/.test(cachedChannelId || '')) {
    return cachedChannelId;
  }

  const lookupUrl = normalizeYoutubeLookupUrl(rawInput);
  if (!lookupUrl) {
    throw new Error('Provide a valid YouTube channel URL, @handle, or UC... channel ID.');
  }

  const res = await fetch(lookupUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: YT_CONSENT_COOKIE,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Could not reach YouTube channel page (HTTP ${res.status}).`);
  }
  const html = await res.text();
  const patterns = [
    /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,26})"/i,
    /<meta\s+itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]{20,26})"/i,
    /itemprop="channelId"\s+content="(UC[a-zA-Z0-9_-]{20,26})"/i,
    /"externalId":"(UC[a-zA-Z0-9_-]{20,26})"/,
    /"browseId":"(UC[a-zA-Z0-9_-]{20,26})"/,
    /"channelId":"(UC[a-zA-Z0-9_-]{20,26})"/,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) {
      return m[1];
    }
  }
  throw new Error('Could not find a YouTube channel ID on that page. Paste the UC... channel ID directly.');
}

function parseAtomFeedEntries(xml) {
  const entries = [];
  const blockRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[1];
    const videoId = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1]?.trim();
    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) continue;
    const title = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || 'New Video');
    const authorName = decodeXml(
      (block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/) || [])[1] || 'YouTube'
    );
    const published = (block.match(/<published>([^<]+)<\/published>/) || [])[1]?.trim() || '';
    const linkMatch = block.match(/<link[^>]+href="([^"]+)"/);
    const url =
      linkMatch && /^https:\/\/(www\.)?youtube\.com\//i.test(decodeXml(linkMatch[1]))
        ? decodeXml(linkMatch[1])
        : `https://www.youtube.com/watch?v=${videoId}`;
    entries.push({
      videoId,
      title: title.slice(0, 240),
      authorName: authorName.slice(0, 100),
      published,
      url,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }
  return entries;
}

async function fetchLatestYoutubeVideos(channelId) {
  if (!/^UC[a-zA-Z0-9_-]{20,26}$/.test(channelId || '')) {
    throw new Error('Invalid YouTube channel ID.');
  }
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'NaeroBot/1.0', Cookie: YT_CONSENT_COOKIE },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`YouTube RSS feed returned HTTP ${res.status}.`);
  }
  const xml = await res.text();
  return parseAtomFeedEntries(xml);
}

async function resolveYoutubeDiscordChannel(guild) {
  const bySlug = await resolveChannelBySlug(guild, CHANNELS.YOUTUBE_UPLOADS).catch(() => null);
  if (bySlug) return bySlug;

  await guild.channels.fetch().catch(() => null);
  const found = guild.channels.cache.find(
    (c) =>
      c.isTextBased() &&
      !c.isVoiceBased() &&
      (c.name.toLowerCase().includes('youtube') || c.name.toLowerCase().includes('uploads'))
  );
  if (found) {
    configRepo.saveServerConfig(guild.id, { channels: { [CHANNELS.YOUTUBE_UPLOADS]: found.id } });
    return found;
  }
  return null;
}

function buildYoutubePanelPayload() {
  const rc = readRebuilderConfig();
  const channelUrl = normalizeYoutubeLookupUrl(rc.youtubeChannelUrl || rc.youtubeChannelId || '');
  const descriptionLines = [
    'Official showcases, script tutorials, and update previews are posted here automatically.',
    '',
    channelUrl
      ? `**Connected Channel:** [Open on YouTube](${channelUrl})`
      : '**Status:** Connect your YouTube channel in **Fortress → Bot → Rebuilder** to enable auto-posts.',
    rc.youtubeEnabled ? '**Auto-Post:** Enabled (checks every 5 minutes)' : '**Auto-Post:** Paused',
  ];

  const { embeds, files } = buildBannerPanel({
    bannerKey: 'youtube',
    title: '📺 YouTube Uploads',
    description: descriptionLines.join('\n'),
  });

  const components = channelUrl
    ? [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setStyle(ButtonStyle.Link)
            .setLabel('Subscribe on YouTube')
            .setURL(channelUrl)
        ),
      ]
    : [];

  return { embeds, files, components };
}

async function publishYoutubePanel(guild, { forceNew = false, warnings = null } = {}) {
  const channel = await resolveYoutubeDiscordChannel(guild);
  if (!channel) {
    const msg = `Channel #${CHANNELS.YOUTUBE_UPLOADS} was not found in "${guild.name}".`;
    logger.warn('YouTube', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const payload = buildYoutubePanelPayload();
  const cfg = configRepo.getServerConfig(guild.id);
  const existingMsgId = cfg.panels?.youtubeMessageId;

  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return `<#${channel.id}>`;
        } catch (editErr) {
          logger.warn('YouTube', `Editing #youtube-uploads panel failed (${editErr.message}); reposting.`);
          await msg.delete().catch(() => null);
        }
      } else {
        await msg.delete().catch(() => null);
      }
    }
  }

  try {
    const sent = await channel.send(payload);
    configRepo.saveServerConfig(guild.id, { panels: { youtubeMessageId: sent.id } });
    return `<#${channel.id}>`;
  } catch (sendErr) {
    const msg = `Could not post #${CHANNELS.YOUTUBE_UPLOADS} panel: ${sendErr.message}`;
    logger.error('YouTube', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

async function postVideoEmbed(channel, video, pingEveryone = false) {
  const publishedDate = video.published ? new Date(video.published) : null;
  const timestampNote =
    publishedDate && !Number.isNaN(publishedDate.getTime())
      ? `\n\nPublished <t:${Math.floor(publishedDate.getTime() / 1000)}:R>`
      : '';
  const embed = createNaeroEmbed({
    title: video.title,
    description: `**${video.authorName}** just uploaded a new video on YouTube!${timestampNote}`,
    color: 0xb51f32,
    image: video.thumbnail,
    footerText: `${BRAND.name || 'NAERO'} · YouTube Uploads`,
    showTimestamp: false,
  });
  embed.setURL(video.url);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel('Watch on YouTube')
      .setURL(video.url)
  );

  await channel.send({
    content: pingEveryone
      ? `@everyone New upload from **${video.authorName}**!`
      : `New upload from **${video.authorName}**!`,
    embeds: [embed],
    components: [row],
    allowedMentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
  });
}

async function checkYoutubeUploads(guild, { forcePost = false, overrideUrl, overridePing } = {}) {
  if (!guild) return { posted: false, reason: 'Guild unavailable.' };
  const rc = readRebuilderConfig();
  const channelUrl = typeof overrideUrl === 'string' && overrideUrl.trim() ? overrideUrl.trim() : rc.youtubeChannelUrl;
  const pingEveryone = typeof overridePing === 'boolean' ? overridePing : Boolean(rc.youtubePingEveryone);

  if (!channelUrl && !rc.youtubeChannelId) {
    return { posted: false, reason: 'No YouTube channel configured.' };
  }
  if (!forcePost && !rc.youtubeEnabled) {
    return { posted: false, reason: 'YouTube auto-post is disabled.' };
  }

  const targetChannel = await resolveYoutubeDiscordChannel(guild);
  if (!targetChannel) {
    return {
      posted: false,
      reason: 'YouTube Discord channel not found. Rebuild the server to create #youtube-uploads.',
    };
  }

  const resolvedChannelId = await resolveYoutubeChannelId(channelUrl, rc.youtubeChannelId);
  if (resolvedChannelId !== rc.youtubeChannelId) {
    writeRebuilderConfig({ youtubeChannelId: resolvedChannelId });
  }

  const entries = await fetchLatestYoutubeVideos(resolvedChannelId);
  if (entries.length === 0) {
    return { posted: false, channelId: resolvedChannelId, reason: 'No videos found in this YouTube feed yet.' };
  }

  const state = readYoutubeState();
  const guildState = state[guild.id] || {};
  const lastVideoId = guildState.lastVideoId || '';
  const lastChannelId = guildState.channelId || '';
  const latest = entries[0];

  if (!forcePost && (!lastVideoId || lastChannelId !== resolvedChannelId)) {
    writeYoutubeState({
      [guild.id]: {
        channelId: resolvedChannelId,
        lastVideoId: latest.videoId,
        updatedAt: new Date().toISOString(),
      },
    });
    logger.info('YouTube', `Initialized feed baseline for ${resolvedChannelId} at video ${latest.videoId}`);
    return { posted: false, channelId: resolvedChannelId, baselineVideoId: latest.videoId, title: latest.title };
  }

  if (!forcePost && latest.videoId === lastVideoId) {
    return { posted: false, channelId: resolvedChannelId, reason: 'Already up to date.' };
  }

  const toPost = forcePost
    ? [latest]
    : (() => {
        const idx = entries.findIndex((e) => e.videoId === lastVideoId);
        const unseen = idx > 0 ? entries.slice(0, Math.min(idx, 3)) : [latest];
        return unseen.reverse();
      })();

  for (const video of toPost) {
    await postVideoEmbed(targetChannel, video, pingEveryone);
  }

  writeYoutubeState({
    [guild.id]: {
      channelId: resolvedChannelId,
      lastVideoId: latest.videoId,
      updatedAt: new Date().toISOString(),
    },
  });

  logger.info('YouTube', `Posted ${toPost.length} video(s) to #${targetChannel.name} (${latest.title})`);
  return {
    posted: true,
    count: toPost.length,
    channelId: resolvedChannelId,
    discordChannelName: targetChannel.name,
    video: latest,
  };
}

function startYoutubeInterval(client, guildId) {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  const runTick = async () => {
    if (checking) return;
    checking = true;
    try {
      const rc = readRebuilderConfig();
      if (!rc.youtubeEnabled || (!rc.youtubeChannelUrl && !rc.youtubeChannelId)) return;
      const guild = client.guilds.cache.get(guildId);
      if (!guild) return;
      await checkYoutubeUploads(guild, { forcePost: false });
    } catch (err) {
      logger.warn('YouTube', `Feed poll failed: ${err.message}`);
    } finally {
      checking = false;
    }
  };

  setTimeout(() => void runTick(), 20000);
  pollTimer = setInterval(() => void runTick(), POLL_INTERVAL_MS);
  if (typeof pollTimer.unref === 'function') pollTimer.unref();
}

module.exports = {
  buildYoutubePanelPayload,
  publishYoutubePanel,
  checkYoutubeUploads,
  resolveYoutubeChannelId,
  startYoutubeInterval,
};
