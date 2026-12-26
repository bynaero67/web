const fs = require('node:fs');
const path = require('node:path');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  StringSelectMenuBuilder,
} = require('discord.js');
const { BRAND, BUTTON_IDS, CHANNELS, SELECT_IDS } = require('../config/constants');
const { auditRepo, configRepo, keyRepo } = require('../database/repositories');
const { maskKey } = require('../utils/crypto');
const {
  buildBannerPanel,
  createNaeroEmbed,
  errorEmbed,
  formatChannelMention,
  resolveChannelBySlug,
  stepLine,
  successEmbed,
  warningEmbed,
} = require('../utils/embeds');
const logger = require('../utils/logger');
const rateLimiter = require('../utils/rateLimiter');
const { sendDashboardEvent } = require('./supportSystem');

const PENDING_LINK_MSG =
  'your link is still sitting bro complete it then you can request another one';

function formatDuration(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return 'Standard';
  if (hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? '1 Day (24h)' : `${days} Days (${hours}h)`;
  }
  return `${hours} Hours`;
}

function formatRemaining(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return `${m}m ${rem}s`;
}

async function callWebsiteKeyBridge(eventName, payload = {}) {
  // Prefer hosted IPC when running inside the Naero dashboard
  if (typeof process.send === 'function') {
    return sendDashboardEvent(eventName, payload, 15000);
  }

  // Optional HTTP bridge for standalone Railway Discord bot deployments
  const siteUrl = (
    process.env.NAERO_API_URL ||
    process.env.NAERO_SITE_URL ||
    process.env.APP_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const apiSecret = (
    process.env.NAERO_API_SECRET ||
    process.env.NAERO_BOT_API_SECRET ||
    ''
  ).trim();
  if (!siteUrl || !apiSecret) {
    return null;
  }

  let routePath = '';
  let method = 'POST';
  if (eventName === 'key_plans_list') {
    routePath = '/api/bot-bridge/plans';
    method = 'GET';
  } else if (eventName === 'key_link_status') {
    routePath = '/api/bot-bridge/key-link/status';
  } else if (eventName === 'key_link_request') {
    routePath = '/api/bot-bridge/key-link/request';
  } else if (eventName === 'key_link_claim') {
    routePath = '/api/bot-bridge/key-link/claim';
  } else if (eventName === 'key_link_my_key') {
    routePath = '/api/bot-bridge/my-key';
  } else {
    return null;
  }

  const res = await fetch(`${siteUrl}${routePath}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiSecret}`,
      'Content-Type': 'application/json',
    },
    ...(method === 'POST'
      ? {
          body: JSON.stringify({
            platform: 'discord',
            userId: payload.discordUserId || payload.userId,
            userTag: payload.userTag,
            planId: payload.planId,
            provider: payload.provider,
          }),
        }
      : {}),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Website key API returned HTTP ${res.status}`);
  }
  return data;
}

function buildActiveLinkComponents(url) {
  const row = new ActionRowBuilder();
  if (url && /^https?:\/\//i.test(url)) {
    row.addComponents(
      new ButtonBuilder()
        .setLabel('Open Verification Link')
        .setStyle(ButtonStyle.Link)
        .setURL(url)
        .setEmoji('🔗')
    );
  }
  row.addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.CLAIM_CHECK)
      .setLabel('I Finished — Claim Key')
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅')
  );
  return [row];
}

function buildKeyClaimPanelPayload() {
  const { embeds, files } = buildBannerPanel({
    bannerKey: 'access',
    title: '🔑 Key Access',
    description: 'Get or check your key below.',
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.CLAIM_KEY)
      .setLabel('Get Key')
      .setEmoji('🔑')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.CLAIM_CHECK)
      .setLabel('Check Key')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.VIEW_MY_KEY)
      .setLabel('My Key')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.KEY_HELP)
      .setLabel('Key Help')
      .setEmoji('❓')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds, components: [row], files };
}

const DEFAULT_PROVIDERS = [
  {
    id: 'lootlabs',
    label: 'LootLabs',
    emojiName: 'naero_lootlabs',
    fallbackEmoji: '🟣',
    description: 'Dynamic content locker with anti-bypass verification.',
    mediaId: 'a0000000-0000-4000-8000-000000000101',
    enabled: true,
    configured: false,
  },
  {
    id: 'linkvertise',
    label: 'Linkvertise',
    emojiName: 'naero_linkvertise',
    fallbackEmoji: '🟠',
    description: 'Fast Linkvertise checkpoint with anti-bypass token.',
    mediaId: 'a0000000-0000-4000-8000-000000000102',
    enabled: true,
    configured: false,
  },
  {
    id: 'workink',
    label: 'Work.ink',
    emojiName: 'naero_workink',
    fallbackEmoji: '🟢',
    description: 'Quick Work.ink checkpoint with anti-bypass protection.',
    mediaId: 'a0000000-0000-4000-8000-000000000103',
    enabled: true,
    configured: false,
  },
];

function resolveLocalProviderLogo(providerId) {
  const safeId = ['lootlabs', 'linkvertise', 'workink'].includes(providerId) ? providerId : null;
  if (!safeId) return null;
  const candidates = [
    path.resolve(__dirname, '..', '..', 'assets', 'providers', `${safeId}.png`),
    path.resolve(__dirname, '..', '..', '..', 'public', 'assets', 'providers', `${safeId}.png`),
    path.resolve(process.cwd(), 'public', 'assets', 'providers', `${safeId}.png`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function ensureProviderEmojis(guild, providers) {
  const result = new Map();
  if (!guild) return result;
  await guild.emojis.fetch().catch(() => null);

  for (const prov of providers) {
    const def = DEFAULT_PROVIDERS.find((d) => d.id === prov.id);
    if (!def) continue;
    const existing = guild.emojis.cache.find((e) => e.name === def.emojiName);
    if (existing) {
      result.set(prov.id, { id: existing.id, name: existing.name });
      continue;
    }

    // Prefer Media Host URL, fall back to local PNG if URL isn't reachable from bot container
    let attachment = null;
    if (prov.iconUrl && /^https?:\/\//i.test(prov.iconUrl)) {
      try {
        const res = await fetch(prov.iconUrl, { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 0 && buf.length < 256 * 1024) {
            attachment = buf;
          }
        }
      } catch {
        attachment = null;
      }
    }
    if (!attachment) {
      const localPath = resolveLocalProviderLogo(prov.id);
      if (localPath) attachment = localPath;
    }
    if (!attachment) continue;

    try {
      const created = await guild.emojis.create({
        attachment,
        name: def.emojiName,
        reason: 'Naero Get Key provider logo for dropdown menu',
      });
      result.set(prov.id, { id: created.id, name: created.name });
    } catch (err) {
      logger.warn(
        'KeySystem',
        `Could not upload guild emoji ${def.emojiName} (${err.message}); falling back to unicode emoji.`
      );
    }
  }

  return result;
}

function buildGetKeyPanelPayload() {
  const { embeds, files } = buildBannerPanel({
    bannerKey: 'get-key',
    title: '🗝️ Get Key',
    description: [
      'Generate your personal **Naero** verification link in two steps:',
      '',
      '**1.** Choose your key duration.',
      '**2.** Pick your preferred verification provider (**LootLabs**, **Linkvertise**, or **Work.ink**).',
      '',
      'After completing the link, click **Check Key** to claim your private key.',
    ].join('\n'),
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.CLAIM_KEY)
      .setLabel('Get Key')
      .setEmoji('🗝️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.CLAIM_CHECK)
      .setLabel('Check Key')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.VIEW_MY_KEY)
      .setLabel('My Key')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.KEY_HELP)
      .setLabel('Key Help')
      .setEmoji('❓')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds, components: [row], files };
}

async function publishGetKeyPanel(guild, { forceNew = false, warnings = null } = {}) {
  const channel = await resolveChannelBySlug(guild, CHANNELS.GET_KEY);
  if (!channel) {
    const msg = `Channel #${CHANNELS.GET_KEY} was not found in "${guild.name}".`;
    logger.warn('KeySystem', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const payload = buildGetKeyPanelPayload();
  const existingMsgId = cfg.panels.getKeyMessageId;
  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return msg.id;
        } catch (editErr) {
          logger.warn(
            'KeySystem',
            `Editing existing #get-key panel failed (${editErr.message}); posting fresh panel instead.`
          );
          await msg.delete().catch(() => null);
        }
      } else {
        await msg.delete().catch(() => null);
      }
    }
  }

  try {
    const sent = await channel.send(payload);
    configRepo.saveServerConfig(guild.id, { panels: { getKeyMessageId: sent.id } });
    return sent.id;
  } catch (sendErr) {
    const msg = `Could not post #${CHANNELS.GET_KEY} panel: ${sendErr.message}`;
    logger.error('KeySystem', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

async function publishKeyClaimPanel(guild, { forceNew = false, warnings = null } = {}) {
  const channel = await resolveChannelBySlug(guild, CHANNELS.CLAIM_KEY);
  if (!channel) {
    const msg = `Channel #${CHANNELS.CLAIM_KEY} was not found in "${guild.name}".`;
    logger.warn('KeySystem', msg);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }

  const cfg = configRepo.getServerConfig(guild.id);
  const payload = buildKeyClaimPanelPayload(guild.id, guild.iconURL({ size: 128 }));
  const existingMsgId = cfg.panels.claimKeyMessageId;
  if (existingMsgId) {
    const msg = await channel.messages.fetch(existingMsgId).catch(() => null);
    if (msg) {
      if (!forceNew) {
        try {
          await msg.edit(payload);
          return msg.id;
        } catch (editErr) {
          logger.warn(
            'KeySystem',
            `Editing existing #claim-a-key panel failed (${editErr.message}); posting fresh panel instead.`
          );
          await msg.delete().catch(() => null);
        }
      } else {
        await msg.delete().catch(() => null);
      }
    }
  }

  try {
    const sent = await channel.send(payload);
    configRepo.saveServerConfig(guild.id, { panels: { claimKeyMessageId: sent.id } });
    return sent.id;
  } catch (sendErr) {
    const msg = `Could not post #${CHANNELS.CLAIM_KEY} panel: ${sendErr.message}`;
    logger.error('KeySystem', msg, sendErr);
    if (Array.isArray(warnings)) warnings.push(msg);
    return null;
  }
}

async function renderLinkResult(interaction, res, isFollowUp = false) {
  const send = (payload) =>
    isFollowUp ? interaction.editReply(payload) : interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });

  if (res.outcome === 'already_active') {
    await send({
      embeds: [
        warningEmbed(
          'Finish Your Active Link First',
          [
            `**${res.message || PENDING_LINK_MSG}**`,
            '',
            `Plan: **${res.planName || 'Naero Access'}**`,
            `Progress: **${res.completedCheckpoints ?? 0}/${res.requiredCheckpoints ?? 1}** checkpoints completed`,
            res.remainingSeconds ? `Expires in: **${formatRemaining(res.remainingSeconds)}**` : '',
          ]
            .filter(Boolean)
            .join('\n')
        ),
      ],
      components: buildActiveLinkComponents(res.url),
    });
    return;
  }

  if (res.outcome === 'created' || res.outcome === 'next_checkpoint') {
    await send({
      embeds: [
        createNaeroEmbed({
          title:
            res.outcome === 'next_checkpoint'
              ? `Next Checkpoint Ready (${res.planName || 'Naero'})`
              : `Fresh ${res.planName || 'Naero'} Link Created`,
          description: [
            res.message || 'Open your personal verification link below to unlock your key.',
            '',
            `Plan: **${res.planName || 'Naero Access'}**`,
            `Checkpoints: **${res.completedCheckpoints ?? 0}/${res.requiredCheckpoints ?? 1}**`,
            res.remainingSeconds ? `Expires in: **${formatRemaining(res.remainingSeconds)}**` : '',
            '',
            'Once finished, click **I Finished — Claim Key** below.',
          ]
            .filter(Boolean)
            .join('\n'),
          color: BRAND.accentColor,
        }),
      ],
      components: buildActiveLinkComponents(res.url),
    });
    return;
  }

  if (res.outcome === 'claimed') {
    const expiresLine = res.expiresAt
      ? `Expires <t:${Math.floor(new Date(res.expiresAt).getTime() / 1000)}:R>`
      : '';
    await send({
      embeds: [
        successEmbed(
          res.alreadyClaimed ? 'Your Claimed Access Key' : 'Access Key Claimed!',
          [
            res.message || 'Your unique **Naero** access key is ready:',
            '',
            `\`\`\`text\n${res.key}\n\`\`\``,
            `Plan: **${res.planName || 'Naero'}**${expiresLine ? ` · ${expiresLine}` : ''}`,
          ].join('\n')
        ),
      ],
      components: [],
    });
    return;
  }

  if (res.outcome === 'no_active_link') {
    await send({
      embeds: [
        warningEmbed(
          'No Active Link',
          res.message || 'You do not have an active verification link right now. Click **Claim Key** and choose a duration to start.'
        ),
      ],
      components: [],
    });
    return;
  }

  await send({
    embeds: [errorEmbed('Key System Error', res.message || 'Unable to process your key request right now.')],
    components: [],
  });
}

async function handleClaimKeyButton(interaction) {
  const userId = interaction.user.id;
  const limit = rateLimiter.consume(`claim-key:${userId}`, 6, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before retrying.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const statusRes = await callWebsiteKeyBridge('key_link_status', { discordUserId: userId });

    if (statusRes) {
      if (
        statusRes.outcome === 'already_active' ||
        statusRes.outcome === 'next_checkpoint' ||
        statusRes.outcome === 'claimed'
      ) {
        await renderLinkResult(interaction, statusRes, true);
        return;
      }

      const plansRes = await callWebsiteKeyBridge('key_plans_list');
      const plans = Array.isArray(plansRes?.plans) ? plansRes.plans : [];
      if (plans.length > 0) {
        const select = new StringSelectMenuBuilder()
          .setCustomId(SELECT_IDS.CLAIM_PLAN_SELECT)
          .setPlaceholder('Choose your key duration...')
          .addOptions(
            plans.slice(0, 25).map((p) => ({
              label: `${p.name} — ${p.checkpointCount} link${p.checkpointCount === 1 ? '' : 's'}`.slice(0, 100),
              description: (p.description || formatDuration(p.durationHours)).slice(0, 100),
              value: String(p.id).slice(0, 100),
              emoji: '⏱️',
            }))
          );

        const row = new ActionRowBuilder().addComponents(select);
        await interaction.editReply({
          embeds: [
            createNaeroEmbed({
              title: 'Choose Your Key Duration',
              description: [
                'Pick a duration below to generate a **fresh unique link** just for you.',
                '',
                'Once your link is created, complete it first before requesting another one.',
              ].join('\n'),
              color: BRAND.accentColor,
            }),
          ],
          components: [row],
        });
        return;
      }
    }
  } catch (err) {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          'Website Key API Unavailable',
          err instanceof Error ? err.message : 'Unable to reach the Naero website key API right now.'
        ),
      ],
    });
    return;
  }

  // Fallback for completely standalone bots without website IPC or HTTP bridge configured
  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const supportMention = formatChannelMention(cfg.channels, CHANNELS.SUPPORT);
  const result = keyRepo.claimKeyAtomic(userId);

  if (result.outcome === 'empty') {
    auditRepo.log('key_claim_empty', userId, userId);
    await interaction.editReply({
      embeds: [
        warningEmbed(
          'Website Key API Not Linked',
          `Connect this bot via the Naero dashboard (or set \`NAERO_SITE_URL\` + \`NAERO_BOT_API_SECRET\`) to generate live per-user key links. You can also ask in ${supportMention}.`
        ),
      ],
    });
    return;
  }

  if (result.outcome === 'already_claimed') {
    await interaction.editReply({
      embeds: [
        createNaeroEmbed({
          title: 'Key Already Claimed',
          description: `\`\`\`text\n${result.key.key_value}\n\`\`\`\nTier: **${result.key.tier}**`,
          color: BRAND.secondaryColor,
        }),
      ],
    });
    return;
  }

  auditRepo.log('key_claimed', userId, String(result.key.id), {
    keyPreview: maskKey(result.key.key_value),
    tier: result.key.tier,
  });

  await interaction.editReply({
    embeds: [
      successEmbed(
        'Access Key Claimed',
        `\`\`\`text\n${result.key.key_value}\n\`\`\`\nTier: **${result.key.tier}**`
      ),
    ],
  });
}

async function handleClaimPlanSelect(interaction) {
  const userId = interaction.user.id;
  const planId = interaction.values?.[0] || '';
  if (!planId) {
    await interaction.reply({
      embeds: [warningEmbed('Invalid Selection', 'Please choose a valid key duration.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const limit = rateLimiter.consume(`claim-plan:${userId}`, 8, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before continuing.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferUpdate();

  try {
    const plansRes = await callWebsiteKeyBridge('key_plans_list');
    const plans = Array.isArray(plansRes?.plans) ? plansRes.plans : [];
    const selectedPlan = plans.find((p) => String(p.id) === String(planId));
    const apiProviders = Array.isArray(plansRes?.providers) && plansRes.providers.length > 0
      ? plansRes.providers
      : DEFAULT_PROVIDERS;

    const emojiMap = await ensureProviderEmojis(interaction.guild, apiProviders);

    const enabledProviders = apiProviders.filter((p) => p.enabled !== false);
    const displayProviders = enabledProviders.length > 0 ? enabledProviders : apiProviders;

    const providerSelect = new StringSelectMenuBuilder()
      .setCustomId(`${SELECT_IDS.CLAIM_PROVIDER_SELECT_PREFIX}${planId}`.slice(0, 100))
      .setPlaceholder('Choose your verification provider...')
      .addOptions(
        displayProviders.slice(0, 25).map((prov) => {
          const def = DEFAULT_PROVIDERS.find((d) => d.id === prov.id);
          const customEmoji = emojiMap.get(prov.id);
          return {
            label: (prov.label || def?.label || prov.id).slice(0, 100),
            description: (prov.description || def?.description || 'Create verification link').slice(0, 100),
            value: String(prov.id).slice(0, 100),
            emoji: customEmoji || def?.fallbackEmoji || '🔗',
          };
        })
      );

    const row = new ActionRowBuilder().addComponents(providerSelect);
    await interaction.editReply({
      embeds: [
        createNaeroEmbed({
          title: 'Step 2 · Choose Verification Provider',
          description: [
            selectedPlan
              ? `Duration selected: **${selectedPlan.name}** (${selectedPlan.checkpointCount} checkpoint${selectedPlan.checkpointCount === 1 ? '' : 's'})`
              : 'Duration selected!',
            '',
            'Pick the provider you want from the dropdown below to generate your personal verification link.',
          ].join('\n'),
          color: BRAND.accentColor,
        }),
      ],
      components: [row],
    });
  } catch (err) {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          'Provider List Unavailable',
          err instanceof Error ? err.message : 'Could not load verification providers right now.'
        ),
      ],
      components: [],
    });
  }
}

async function handleClaimProviderSelect(interaction) {
  const userId = interaction.user.id;
  const planId = interaction.customId.slice(SELECT_IDS.CLAIM_PROVIDER_SELECT_PREFIX.length).trim();
  const provider = (interaction.values?.[0] || '').trim().toLowerCase();

  if (!planId || !['lootlabs', 'linkvertise', 'workink'].includes(provider)) {
    await interaction.reply({
      embeds: [warningEmbed('Invalid Selection', 'Please pick a valid verification provider.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const limit = rateLimiter.consume(`claim-provider:${userId}`, 6, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before requesting another link.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferUpdate();

  try {
    const userTag = interaction.user.username || interaction.user.tag || userId;
    const res = await callWebsiteKeyBridge('key_link_request', {
      discordUserId: userId,
      userTag,
      planId,
      provider,
    });
    if (!res) {
      await interaction.editReply({
        embeds: [
          errorEmbed(
            'Website Key API Not Connected',
            'Start this bot from the Naero dashboard or set `NAERO_SITE_URL` + `NAERO_BOT_API_SECRET`.'
          ),
        ],
        components: [],
      });
      return;
    }

    auditRepo.log('key_link_requested', userId, planId, { outcome: res.outcome, provider });
    await renderLinkResult(interaction, res, true);
  } catch (err) {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          'Link Creation Failed',
          err instanceof Error ? err.message : 'Could not create your verification link right now.'
        ),
      ],
      components: [],
    });
  }
}

async function handleClaimCheckButton(interaction) {
  const userId = interaction.user.id;
  const limit = rateLimiter.consume(`claim-check:${userId}`, 8, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before checking again.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const res = await callWebsiteKeyBridge('key_link_claim', { discordUserId: userId });
    if (!res) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Website Key API Not Connected',
            'Start this bot from the Naero dashboard or set `NAERO_SITE_URL` + `NAERO_BOT_API_SECRET`.'
          ),
        ],
      });
      return;
    }

    await renderLinkResult(interaction, res, true);

    if (res.outcome === 'claimed') {
      const cfg = configRepo.getServerConfig(interaction.guild.id);
      const keyLogChannelId = cfg.channels[CHANNELS.KEY_MANAGEMENT];
      if (keyLogChannelId) {
        const ch = await interaction.guild.channels.fetch(keyLogChannelId).catch(() => null);
        if (ch && ch.isTextBased()) {
          const logEmbed = createNaeroEmbed({
            title: 'Website Key Claimed',
            color: BRAND.accentColor,
            fields: [
              { name: 'User', value: `<@${userId}> (\`${userId}\`)`, inline: true },
              { name: 'Key Preview', value: `\`${res.keyPreview || maskKey(res.key || '')}\``, inline: true },
              { name: 'Plan', value: res.planName || 'Naero', inline: true },
            ],
          });
          await ch.send({ embeds: [logEmbed] }).catch(() => null);
        }
      }
    }
  } catch (err) {
    await interaction.editReply({
      embeds: [
        errorEmbed(
          'Claim Check Failed',
          err instanceof Error ? err.message : 'Unable to check your verification link right now.'
        ),
      ],
    });
  }
}

async function handleViewMyKeyButton(interaction) {
  const userId = interaction.user.id;
  const limit = rateLimiter.consume(`view-key:${userId}`, 6, 60 * 1000);
  if (!limit.allowed) {
    await interaction.reply({
      embeds: [
        warningEmbed(
          'Rate Limit Reached',
          `Please wait **${limit.retryAfterSeconds}s** before checking again.`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const apiRes = await callWebsiteKeyBridge('key_link_my_key', { discordUserId: userId });
    if (apiRes && apiRes.key) {
      const k = apiRes.key;
      const expText = k.expiresAt
        ? `Expires <t:${Math.floor(new Date(k.expiresAt).getTime() / 1000)}:R>`
        : '';
      await interaction.editReply({
        embeds: [
          createNaeroEmbed({
            title: 'Your Active Access Key',
            description: [
              `\`\`\`text\n${k.key}\n\`\`\``,
              `Plan: **${k.tier || 'Naero'}**${expText ? ` · ${expText}` : ''}`,
            ].join('\n'),
            color: BRAND.secondaryColor,
          }),
        ],
      });
      return;
    }
  } catch {
    // Fall back to local SQLite lookup if website API is temporarily unreachable
  }

  const existing = keyRepo.findClaimedByUser(userId);
  if (!existing) {
    await interaction.editReply({
      embeds: [
        warningEmbed(
          'No Claimed Key Found',
          'You have not claimed a key yet. Click **Claim Key** and choose a duration to get your personal verification link.'
        ),
      ],
    });
    return;
  }

  await interaction.editReply({
    embeds: [
      createNaeroEmbed({
        title: 'Your Active Access Key',
        description: [
          `\`\`\`text\n${existing.key_value}\n\`\`\``,
          `Tier: **${existing.tier}** · Claimed <t:${Math.floor(new Date(existing.claimed_at).getTime() / 1000)}:R>`,
        ].join('\n'),
        color: BRAND.secondaryColor,
      }),
    ],
  });
}

async function handleKeyHelpButton(interaction) {
  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const keyHelpMention = formatChannelMention(cfg.channels, CHANNELS.KEY_HELP);
  const supportMention = formatChannelMention(cfg.channels, CHANNELS.SUPPORT);

  await interaction.reply({
    embeds: [
      createNaeroEmbed({
        title: 'Key Access Help',
        color: BRAND.accentColor,
        description: [
          'Follow these steps if you are having trouble getting or checking your **Naero** key:',
          '',
          `1. Click **Get Key** and choose a duration to generate a personal link.`,
          `2. Complete the required checkpoints in your browser.`,
          `3. Return here and click **Check Key** to claim it.`,
          `4. Use **My Key** anytime to view your active key privately.`,
          '',
          `Still stuck? Post in ${keyHelpMention} or open a ticket in ${supportMention}.`,
        ].join('\n'),
        footerText: BRAND.footerText || 'NAERO • Official System',
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = {
  buildGetKeyPanelPayload,
  publishGetKeyPanel,
  buildKeyClaimPanelPayload,
  publishKeyClaimPanel,
  handleClaimKeyButton,
  handleClaimPlanSelect,
  handleClaimProviderSelect,
  handleClaimCheckButton,
  handleViewMyKeyButton,
  handleKeyHelpButton,
  ensureProviderEmojis,
};
