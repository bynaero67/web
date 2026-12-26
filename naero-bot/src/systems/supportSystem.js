const crypto = require('node:crypto');
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const {
  BRAND,
  BUTTON_IDS,
  CATEGORIES,
  CATEGORY_DISPLAY,
  CATEGORY_LEGACY_NAMES,
  CHANNELS,
  MODAL_IDS,
  ROLES,
} = require('../config/constants');
const { auditRepo, configRepo, ticketRepo } = require('../database/repositories');
const {
  buildBannerPanel,
  createNaeroEmbed,
  errorEmbed,
  formatChannelMention,
  resolveChannelBySlug,
  successEmbed,
  warningEmbed,
} = require('../utils/embeds');
const logger = require('../utils/logger');
const { hasStaffRole, isBotOwner } = require('../utils/permissions');

const PANEL_DEFINITIONS = [
  {
    category: 'game-request',
    channelSlug: CHANNELS.GAME_REQUESTS,
    panelKey: 'gameRequestsMessageId',
    authorLabel: 'Community Voting',
    icon: '🎮',
    accent: 'accent',
    title: 'Game Requests & New Script Voting',
    description: 'Suggest the next Roblox experience you want supported inside **Naero** — submissions route straight to the **Staff Dashboard** for review.',
    checklist: [
      'Game title and official Roblox link or Place ID',
      'Top features, farms, or utilities you want added',
    ],
    queueLabel: '`Roadmap Queue`',
    buttonLabel: 'Request a Game',
    buttonStyle: ButtonStyle.Primary,
    subjectLabel: 'Game Name / Place URL',
    subjectPlaceholder: 'e.g. Blox Fruits / Roblox Place ID',
    detailsLabel: 'Requested Features & Notes',
    detailsPlaceholder: 'Describe what features, auto-farms, or utilities you would like added...',
  },
  {
    category: 'script-support',
    channelSlug: CHANNELS.SCRIPT_SUPPORT,
    panelKey: 'scriptSupportMessageId',
    authorLabel: 'Technical Desk',
    icon: '🛠️',
    accent: 'accent',
    title: 'Script Support & Bug Reports',
    description: 'Hit a loader issue, executor incompatibility, or in-game module bug? File a structured report straight into the **Naero Staff Inbox**.',
    checklist: [
      'Your executor name + platform (PC or Mobile)',
      'Exact console error or steps to reproduce the bug',
    ],
    queueLabel: '`Bug Triage`',
    buttonLabel: 'Report Script Issue',
    buttonStyle: ButtonStyle.Primary,
    subjectLabel: 'Executor & Game / Module',
    subjectPlaceholder: 'e.g. Wave / Mobile Delta — Main Loader',
    detailsLabel: 'What Happened?',
    detailsPlaceholder: 'Paste any console errors, steps to reproduce, and your platform (PC/Mobile)...',
  },
  {
    category: 'bug-report',
    channelSlug: CHANNELS.BUG_REPORTS,
    panelKey: 'bugReportsMessageId',
    authorLabel: 'Bug Triage',
    icon: '🐛',
    accent: 'accent',
    title: 'Bug Reports',
    description: 'Found a bug in a script, loader, or the website? Click below to submit a structured report straight to the **Naero Staff Team**.',
    checklist: [
      'Game name, executor, and platform (PC or Mobile)',
      'Exact error message or steps to reproduce the bug',
    ],
    queueLabel: '`Bug Queue`',
    buttonLabel: 'Report a Bug',
    buttonStyle: ButtonStyle.Danger,
    subjectLabel: 'Bug Title / Affected Feature',
    subjectPlaceholder: 'e.g. Loader crash on startup / ESP glitch',
    detailsLabel: 'Steps to Reproduce & Error Logs',
    detailsPlaceholder: 'Explain what happened, how to reproduce it, and include any errors...',
  },
  {
    category: 'support',
    channelSlug: CHANNELS.SUPPORT,
    panelKey: 'supportMessageId',
    authorLabel: 'Member Support',
    icon: '🎧',
    accent: 'accent',
    title: 'Naero Member Support',
    description: 'Need help from the Naero team regarding your account, access, or general questions? Open a private ticket synced with the **Staff Dashboard**.',
    checklist: [
      'Clear summary of your question or issue',
      'Keep your Discord DMs open for staff replies',
    ],
    queueLabel: '`General Desk`',
    buttonLabel: 'Open Support Ticket',
    buttonStyle: ButtonStyle.Primary,
    subjectLabel: 'Subject',
    subjectPlaceholder: 'Brief summary of how we can help...',
    detailsLabel: 'Full Details',
    detailsPlaceholder: 'Provide as much context as possible so staff can assist right away...',
  },
  {
    category: 'key-help',
    channelSlug: CHANNELS.KEY_HELP,
    panelKey: 'keyHelpMessageId',
    authorLabel: 'License Support',
    icon: '❓',
    accent: 'accent',
    title: 'License Key & Checkpoint Assistance',
    description: 'Stuck on a verification checkpoint, key binding, or claim error? Submit a **Key Help** ticket and staff will inspect it directly.',
    checklist: [
      'Plan duration or masked key preview (e.g. `NR-XXXX`)',
      'Where you got stuck *(never share passwords)*',
    ],
    queueLabel: '`License Queue`',
    buttonLabel: 'Request Key Help',
    buttonStyle: ButtonStyle.Primary,
    subjectLabel: 'Plan or Masked Key Preview',
    subjectPlaceholder: 'e.g. 24h Plan or NR-XXXX...',
    detailsLabel: 'Describe the Key / Verification Issue',
    detailsPlaceholder: 'Tell us where you got stuck (never share private passwords)...',
  },
];

const pendingRpcWaiters = new Map();

function initSupportIpcListener() {
  if (global.__naeroSupportIpcInit) return;
  global.__naeroSupportIpcInit = true;
  process.on('message', (msg) => {
    if (!msg || typeof msg !== 'object' || msg.type !== 'bot_event_reply') return;
    const waiter = pendingRpcWaiters.get(msg.id);
    if (!waiter) return;
    pendingRpcWaiters.delete(msg.id);
    clearTimeout(waiter.timer);
    if (msg.ok) {
      waiter.resolve(msg.data || {});
    } else {
      waiter.reject(new Error(msg.error || 'Dashboard rejected request submission.'));
    }
  });
}

function sendDashboardEvent(event, payload, timeoutMs = 10000) {
  initSupportIpcListener();
  if (typeof process.send !== 'function') {
    return Promise.resolve({
      ticketCode: `NR-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      status: 'open',
      offlineLocalOnly: true,
    });
  }
  const id = `evt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRpcWaiters.delete(id);
      reject(new Error('Naero Dashboard RPC timed out while saving ticket.'));
    }, timeoutMs);

    pendingRpcWaiters.set(id, { resolve, reject, timer });
    process.send({
      type: 'bot_event_rpc',
      id,
      event,
      payload,
    });
  });
}

const SIMPLE_PANEL_COPY = {
  'game-request': { icon: '🎮', title: '🎮 Game Requests', text: 'Click below to suggest a new Roblox game.' },
  'script-support': { icon: '🛠️', title: '🛠️ Script Support', text: 'Need help with a script or executor? Open a ticket below.' },
  'bug-report': { icon: '🐛', title: '🐛 Bug Reports', text: 'Found a bug? Click below to send a report directly to staff.' },
  support: { icon: '🎧', title: '🎧 Support', text: 'Open a private support ticket below.' },
  'key-help': { icon: '❓', title: '❓ Key Help', text: 'Stuck with a key or checkpoint? Open a ticket below.' },
};

function buildPanelPayload(def) {
  const copy = SIMPLE_PANEL_COPY[def.category] || {
    icon: def.icon || '💬',
    title: def.title,
    text: def.description,
  };
  const { embeds, files } = buildBannerPanel({
    bannerKey: def.category === 'key-help' ? 'access' : 'support',
    title: copy.title,
    description: copy.text,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${BUTTON_IDS.SUPPORT_OPEN_PREFIX}${def.category}`)
      .setLabel(def.buttonLabel)
      .setEmoji(copy.icon)
      .setStyle(def.buttonStyle || ButtonStyle.Primary)
  );

  return { embeds, components: [row], files };
}

async function publishSupportPanels(guild, { forceNew = false, warnings = null } = {}) {
  const posted = [];
  const iconUrl = guild.iconURL({ size: 128 });

  for (const def of PANEL_DEFINITIONS) {
    const channel = await resolveChannelBySlug(guild, def.channelSlug);
    if (!channel) {
      const msg = `Channel #${def.channelSlug} was not found in "${guild.name}".`;
      logger.warn('SupportSystem', msg);
      if (Array.isArray(warnings)) warnings.push(msg);
      continue;
    }

    const cfg = configRepo.getServerConfig(guild.id);
    const payload = buildPanelPayload(def, iconUrl);
    const existingMsgId = cfg.panels[def.panelKey];
    let updated = false;

    if (existingMsgId) {
      const existingMsg = await channel.messages.fetch(existingMsgId).catch(() => null);
      if (existingMsg) {
        if (!forceNew) {
          try {
            await existingMsg.edit(payload);
            updated = true;
          } catch (editErr) {
            logger.warn(
              'SupportSystem',
              `Editing existing #${def.channelSlug} panel failed (${editErr.message}); posting fresh panel instead.`
            );
            await existingMsg.delete().catch(() => null);
          }
        } else {
          await existingMsg.delete().catch(() => null);
        }
      }
    }

    if (!updated) {
      try {
        const sent = await channel.send(payload);
        configRepo.saveServerConfig(guild.id, { panels: { [def.panelKey]: sent.id } });
      } catch (sendErr) {
        const msg = `Could not post #${def.channelSlug} panel: ${sendErr.message}`;
        logger.error('SupportSystem', msg, sendErr);
        if (Array.isArray(warnings)) warnings.push(msg);
        continue;
      }
    }

    posted.push(`<#${channel.id}>`);
  }

  return posted;
}

async function handleSupportOpenButton(interaction) {
  const category = interaction.customId.slice(BUTTON_IDS.SUPPORT_OPEN_PREFIX.length);
  const def = PANEL_DEFINITIONS.find((item) => item.category === category);
  if (!def) {
    await interaction.reply({
      embeds: [errorEmbed('Unknown Panel', 'This support panel category is no longer configured.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(`${MODAL_IDS.SUPPORT_MODAL_PREFIX}${def.category}`)
    .setTitle(`${BRAND.name} · ${def.buttonLabel}`.slice(0, 45));

  const subjectInput = new TextInputBuilder()
    .setCustomId(MODAL_IDS.SUPPORT_SUBJECT_INPUT)
    .setLabel(def.subjectLabel.slice(0, 45))
    .setPlaceholder(def.subjectPlaceholder.slice(0, 100))
    .setStyle(TextInputStyle.Short)
    .setMinLength(3)
    .setMaxLength(160)
    .setRequired(true);

  const detailsInput = new TextInputBuilder()
    .setCustomId(MODAL_IDS.SUPPORT_DETAILS_INPUT)
    .setLabel(def.detailsLabel.slice(0, 45))
    .setPlaceholder(def.detailsPlaceholder.slice(0, 100))
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1800)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(subjectInput),
    new ActionRowBuilder().addComponents(detailsInput)
  );

  await interaction.showModal(modal);
}

async function handleSupportModalSubmit(interaction) {
  const category = interaction.customId.slice(MODAL_IDS.SUPPORT_MODAL_PREFIX.length);
  const def = PANEL_DEFINITIONS.find((item) => item.category === category);
  if (!def) {
    await interaction.reply({
      embeds: [errorEmbed('Unknown Ticket Type', 'Could not resolve ticket category.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const subject = interaction.fields.getTextInputValue(MODAL_IDS.SUPPORT_SUBJECT_INPUT).trim();
  const details = interaction.fields.getTextInputValue(MODAL_IDS.SUPPORT_DETAILS_INPUT).trim();
  const memberName =
    interaction.member?.displayName ||
    interaction.user.globalName ||
    interaction.user.username ||
    'Member';

  try {
    let ticketCode = `NR-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    let dashboardSynced = false;
    try {
      const res = await sendDashboardEvent('discord_request_submit', {
        category: def.category,
        discordUserId: interaction.user.id,
        discordUsername: memberName,
        discordTag: `@${interaction.user.username}`,
        discordAvatarUrl: interaction.user.displayAvatarURL({ size: 128 }),
        guildId: interaction.guild.id,
        channelId: interaction.channelId,
        channelName: interaction.channel?.name || def.channelSlug,
        subject,
        details,
        extraMeta: { platform: 'discord' },
      });
      if (res && res.ticketCode) ticketCode = res.ticketCode;
      dashboardSynced = !res?.offlineLocalOnly;
    } catch (rpcErr) {
      logger.warn(
        'SupportSystem',
        `Dashboard RPC unavailable for ${def.category}; continuing locally with ${ticketCode}: ${rpcErr.message}`
      );
    }

    auditRepo.log('support_ticket_created', interaction.user.id, interaction.guild.id, {
      ticketCode,
      category: def.category,
      subject,
      dashboardSynced,
    });

    // Notify open-tickets queue (or fall back to staff-chat) on Discord if configured
    const cfg = configRepo.getServerConfig(interaction.guild.id);
    const staffRoleIds = [ROLES.OWNER, ROLES.ADMIN, ROLES.MODERATOR]
      .map((n) => cfg.roles[n])
      .filter(Boolean);

    let ticketChannelMention = null;
    try {
      const botMember = interaction.guild.members.me;
      if (botMember?.permissions?.has(PermissionFlagsBits.ManageChannels)) {
        await interaction.guild.channels.fetch().catch(() => null);
        const safeCode = ticketCode.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'ticket';
        const ticketLegacyNames = (CATEGORY_LEGACY_NAMES[CATEGORIES.OPEN_TICKETS] || []).map((n) =>
          n.toLowerCase()
        );
        const desiredTicketsCatName =
          CATEGORY_DISPLAY[CATEGORIES.OPEN_TICKETS] || '┃・🟢・OPEN TICKETS';

        let ticketsCategory =
          (cfg.channels['tickets-category'] &&
            interaction.guild.channels.cache.get(cfg.channels['tickets-category'])) ||
          interaction.guild.channels.cache.find((c) => {
            if (c.type !== ChannelType.GuildCategory) return false;
            const lower = c.name.toLowerCase();
            return (
              lower === desiredTicketsCatName.toLowerCase() ||
              /ticket/i.test(lower) ||
              ticketLegacyNames.some((legacy) => lower.includes(legacy))
            );
          }) ||
          null;

        if (!ticketsCategory) {
          const catOverwrites = [
            { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            {
              id: interaction.client.user.id,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.ManageChannels,
                PermissionFlagsBits.AttachFiles,
              ],
            },
            ...staffRoleIds.map((rid) => ({
              id: rid,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles,
              ],
            })),
          ];
          ticketsCategory = await interaction.guild.channels
            .create({
              name: desiredTicketsCatName,
              type: ChannelType.GuildCategory,
              permissionOverwrites: catOverwrites,
              reason: 'Naero support system: ensure OPEN TICKETS category exists',
            })
            .catch(() => null);
        }

        if (ticketsCategory?.id && cfg.channels['tickets-category'] !== ticketsCategory.id) {
          configRepo.saveServerConfig(interaction.guild.id, {
            channels: { ...cfg.channels, 'tickets-category': ticketsCategory.id },
          });
          cfg.channels['tickets-category'] = ticketsCategory.id;
        }

        const parentId = ticketsCategory?.id || interaction.channel?.parentId || null;

        const overwrites = [
          { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
            ],
          },
          {
            id: interaction.client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.AttachFiles,
            ],
          },
          ...staffRoleIds.map((rid) => ({
            id: rid,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
            ],
          })),
        ];

        const ticketCh = await interaction.guild.channels.create({
          name: `🟢┃ticket-${safeCode}`.slice(0, 90),
          type: ChannelType.GuildText,
          parent: parentId || undefined,
          topic: `${ticketCode} · ${def.category} · ${interaction.user.tag}`,
          permissionOverwrites: overwrites,
        });

        ticketRepo.create({
          ticketCode,
          guildId: interaction.guild.id,
          channelId: ticketCh.id,
          ownerId: interaction.user.id,
          category: def.category,
          subject,
        });

        await ticketCh.send({
          content: `<@${interaction.user.id}>`,
          embeds: [
            createNaeroEmbed({
              title: `🟢 ${ticketCode} · ${def.buttonLabel}`,
              description: [
                `**Opened by:** <@${interaction.user.id}>`,
                `**Category:** \`${def.category}\``,
                `**Subject:** ${subject}`,
                '',
                details.slice(0, 1400),
              ].join('\n'),
              color: BRAND.accentColor,
              footerText: BRAND.footerText || 'NAERO • Official System',
            }),
          ],
          components: buildTicketControls('open'),
        });

        ticketChannelMention = `<#${ticketCh.id}>`;
      }
    } catch (channelErr) {
      logger.warn('SupportSystem', `Could not create private ticket channel: ${channelErr.message}`);
    }

    const alertChannelId =
      cfg.channels[CHANNELS.OPEN_TICKETS_QUEUE] || cfg.channels[CHANNELS.STAFF_CHAT];
    if (alertChannelId) {
      const alertCh = await interaction.guild.channels.fetch(alertChannelId).catch(() => null);
      if (alertCh && alertCh.isTextBased()) {
        await alertCh
          .send({
            embeds: [
              createNaeroEmbed({
                description: [
                  `### 🟢 ${def.buttonLabel}`,
                  `**${subject}**`,
                  '',
                  details.slice(0, 600),
                  ticketChannelMention ? `\n**Channel:** ${ticketChannelMention}` : '',
                  '',
                  `-# ${ticketCode}  ·  ${def.category}  ·  <@${interaction.user.id}>`,
                ]
                  .filter(Boolean)
                  .join('\n'),
                color: 0x3c4354,
                footerText: `${BRAND.name}  ·  Ticket Alert`,
              }),
            ],
          })
          .catch(() => null);
      }
    }

    const isBugReport = def.category === 'bug-report';
    await interaction.editReply({
      embeds: [
        createNaeroEmbed({
          title: `${isBugReport ? 'Bug Report Submitted' : 'Request Submitted'} · ${ticketCode}`,
          description: [
            dashboardSynced
              ? `Your **${def.title}** submission has been sent directly to the **${BRAND.name} Staff Team** and synced to the dashboard.`
              : `Your **${def.title}** submission has been logged and sent to the **${BRAND.name} Staff Team**.`,
            '',
            `**Reference:** \`${ticketCode}\``,
            ticketChannelMention ? `**Ticket Channel:** ${ticketChannelMention}` : '',
            `**Subject:** ${subject}`,
            '',
            ticketChannelMention
              ? 'Head over to your private ticket channel above to add screenshots or continue with staff.'
              : 'Keep your DMs open — staff will follow up with you directly.',
          ]
            .filter(Boolean)
            .join('\n'),
          color: BRAND.successColor,
        }),
      ],
    });
  } catch (err) {
    logger.error('SupportSystem', 'Failed submitting ticket to dashboard', err);
    await interaction.editReply({
      embeds: [
        errorEmbed(
          'Submission Error',
          'Could not deliver your request to the dashboard right now. Please try again in a moment.'
        ),
      ],
    });
  }
}

function buildTicketControls(status = 'open') {
  const isClosed = status === 'closed';
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.TICKET_CLAIM)
      .setLabel('Claim Ticket')
      .setEmoji('🙋')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isClosed),
    isClosed
      ? new ButtonBuilder()
          .setCustomId(BUTTON_IDS.TICKET_REOPEN)
          .setLabel('Reopen Ticket')
          .setEmoji('🔓')
          .setStyle(ButtonStyle.Success)
      : new ButtonBuilder()
          .setCustomId(BUTTON_IDS.TICKET_CLOSE)
          .setLabel('Close Ticket')
          .setEmoji('🔒')
          .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.TICKET_TRANSCRIPT)
      .setLabel('Create Transcript')
      .setEmoji('📄')
      .setStyle(ButtonStyle.Secondary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.TICKET_ADD_MEMBER)
      .setLabel('Add Member')
      .setEmoji('➕')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(BUTTON_IDS.TICKET_REMOVE_MEMBER)
      .setLabel('Remove Member')
      .setEmoji('➖')
      .setStyle(ButtonStyle.Secondary)
  );
  return [row1, row2];
}

function canManageTicket(interaction, config, ticket) {
  if (isBotOwner(interaction.user?.id, config)) return true;
  if (hasStaffRole(interaction.member)) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return true;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return true;
  if (ticket && ticket.owner_id === interaction.user?.id) return false;
  return false;
}

async function handleTicketClaimButton(interaction, config) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket) {
    await interaction.reply({
      embeds: [errorEmbed('Not a Ticket Channel', 'This channel is not tracked as an active ticket.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Staff Only', 'Only staff members can claim tickets.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  ticketRepo.claim(interaction.channelId, interaction.user.id);
  auditRepo.log('ticket_claimed', interaction.user.id, ticket.owner_id, { ticketCode: ticket.ticket_code });

  await interaction.reply({
    embeds: [successEmbed('Ticket Claimed', `<@${interaction.user.id}> is now handling **${ticket.ticket_code}**.`)],
  });
}

async function handleTicketCloseButton(interaction, config) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket) {
    await interaction.reply({
      embeds: [errorEmbed('Not a Ticket Channel', 'This channel is not tracked as an active ticket.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (ticket.owner_id !== interaction.user.id && !canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Permission Denied', 'Only the ticket owner or staff can close this ticket.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  ticketRepo.setStatus(interaction.channelId, 'closed');
  await interaction.channel.permissionOverwrites
    .edit(ticket.owner_id, { SendMessages: false, ViewChannel: true })
    .catch(() => null);

  if (typeof interaction.channel?.setName === 'function') {
    const safeCode = ticket.ticket_code.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'ticket';
    await interaction.channel.setName(`🔴┃ticket-${safeCode}`.slice(0, 90), 'Naero ticket closed').catch(() => null);
  }

  auditRepo.log('ticket_closed', interaction.user.id, ticket.owner_id, { ticketCode: ticket.ticket_code });
  await interaction.message?.edit({ components: buildTicketControls('closed') }).catch(() => null);
  await interaction.reply({
    embeds: [
      warningEmbed(
        'Ticket Closed',
        `Closed by <@${interaction.user.id}>. Staff can click **Reopen Ticket** or **Create Transcript** below.`
      ),
    ],
  });
}

async function handleTicketReopenButton(interaction, config) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket) {
    await interaction.reply({
      embeds: [errorEmbed('Not a Ticket Channel', 'This channel is not tracked as an active ticket.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Staff Only', 'Only staff members can reopen tickets.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  ticketRepo.setStatus(interaction.channelId, 'open');
  await interaction.channel.permissionOverwrites
    .edit(ticket.owner_id, { SendMessages: true, ViewChannel: true })
    .catch(() => null);

  if (typeof interaction.channel?.setName === 'function') {
    const safeCode = ticket.ticket_code.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'ticket';
    await interaction.channel.setName(`🟢┃ticket-${safeCode}`.slice(0, 90), 'Naero ticket reopened').catch(() => null);
  }

  auditRepo.log('ticket_reopened', interaction.user.id, ticket.owner_id, { ticketCode: ticket.ticket_code });
  await interaction.message?.edit({ components: buildTicketControls('open') }).catch(() => null);
  await interaction.reply({
    embeds: [successEmbed('Ticket Reopened', `Reopened by <@${interaction.user.id}>.`)],
  });
}

async function handleTicketMemberModalTrigger(interaction, config, mode) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket || !canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Staff Only', 'Only staff members can manage ticket participants.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const isAdd = mode === 'add';
  const modal = new ModalBuilder()
    .setCustomId(isAdd ? MODAL_IDS.TICKET_ADD_MEMBER_MODAL : MODAL_IDS.TICKET_REMOVE_MEMBER_MODAL)
    .setTitle(isAdd ? 'Add Member to Ticket' : 'Remove Member from Ticket');

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId(MODAL_IDS.TICKET_MEMBER_ID_INPUT)
        .setLabel('Discord User ID')
        .setPlaceholder('e.g. 123456789012345678')
        .setStyle(TextInputStyle.Short)
        .setMinLength(15)
        .setMaxLength(22)
        .setRequired(true)
    )
  );

  await interaction.showModal(modal);
}

async function handleTicketMemberModalSubmit(interaction, config, mode) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket || !canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Staff Only', 'Only staff members can manage ticket participants.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const targetId = interaction.fields.getTextInputValue(MODAL_IDS.TICKET_MEMBER_ID_INPUT).replace(/[^\d]/g, '');
  if (!targetId) {
    await interaction.reply({
      embeds: [errorEmbed('Invalid User ID', 'Provide a numeric Discord user ID.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (mode === 'add') {
    await interaction.channel.permissionOverwrites.edit(targetId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
    });
    auditRepo.log('ticket_member_added', interaction.user.id, targetId, { ticketCode: ticket.ticket_code });
    await interaction.reply({
      embeds: [successEmbed('Member Added', `<@${targetId}> can now view and reply in this ticket.`)],
    });
  } else {
    if (targetId === ticket.owner_id) {
      await interaction.reply({
        embeds: [warningEmbed('Cannot Remove Owner', 'The ticket owner cannot be removed from their own ticket.')],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.channel.permissionOverwrites.delete(targetId).catch(() => null);
    auditRepo.log('ticket_member_removed', interaction.user.id, targetId, { ticketCode: ticket.ticket_code });
    await interaction.reply({
      embeds: [warningEmbed('Member Removed', `<@${targetId}> was removed from this ticket.`)],
    });
  }
}

async function handleTicketTranscriptButton(interaction, config) {
  const ticket = ticketRepo.getByChannelId(interaction.channelId);
  if (!ticket) {
    await interaction.reply({
      embeds: [errorEmbed('Not a Ticket Channel', 'This channel is not tracked as an active ticket.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (!canManageTicket(interaction, config, ticket)) {
    await interaction.reply({
      embeds: [errorEmbed('Staff Only', 'Only staff members can generate transcripts.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const messages = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
  const sorted = messages ? Array.from(messages.values()).reverse() : [];
  const lines = [
    `NAERO TICKET TRANSCRIPT`,
    `Code: ${ticket.ticket_code}`,
    `Category: ${ticket.category}`,
    `Owner: ${ticket.owner_id}`,
    `Subject: ${ticket.subject}`,
    `Exported At: ${new Date().toISOString()}`,
    `Exported By: ${interaction.user.tag} (${interaction.user.id})`,
    '------------------------------------------------------------',
    ...sorted.map(
      (m) => `[${m.createdAt.toISOString()}] ${m.author.tag} (${m.author.id}): ${m.content || (m.embeds.length ? '[embed]' : '[attachment]')}`
    ),
  ];
  const transcriptText = lines.join('\n');
  ticketRepo.saveTranscript(interaction.channelId, transcriptText);
  auditRepo.log('ticket_transcript_created', interaction.user.id, ticket.owner_id, {
    ticketCode: ticket.ticket_code,
    messageCount: sorted.length,
  });

  const file = new AttachmentBuilder(Buffer.from(transcriptText, 'utf8'), {
    name: `transcript-${ticket.ticket_code.toLowerCase()}.txt`,
  });

  const cfg = configRepo.getServerConfig(interaction.guild.id);
  const archiveId = cfg.channels[CHANNELS.TICKET_TRANSCRIPTS] || cfg.channels[CHANNELS.STAFF_CHAT];
  let postedTo = null;
  if (archiveId) {
    const archiveCh = await interaction.guild.channels.fetch(archiveId).catch(() => null);
    if (archiveCh && archiveCh.isTextBased()) {
      await archiveCh
        .send({
          embeds: [
            createNaeroEmbed({
              title: `Transcript · ${ticket.ticket_code}`,
              description: `Owner: <@${ticket.owner_id}> · Exported by <@${interaction.user.id}> · **${sorted.length}** messages`,
              color: BRAND.accentColor,
              footerText: BRAND.footerText || 'NAERO • Official System',
            }),
          ],
          files: [file],
        })
        .catch(() => null);
      postedTo = `<#${archiveCh.id}>`;
    }
  }

  await interaction.editReply({
    embeds: [
      successEmbed(
        'Transcript Saved',
        postedTo
          ? `Transcript archived to ${postedTo} and saved in the database (**${sorted.length}** messages).`
          : `Transcript saved in the database (**${sorted.length}** messages).`
      ),
    ],
    files: postedTo ? [] : [file],
  });
}

module.exports = {
  PANEL_DEFINITIONS,
  buildPanelPayload,
  sendDashboardEvent,
  publishSupportPanels,
  handleSupportOpenButton,
  handleSupportModalSubmit,
  buildTicketControls,
  handleTicketClaimButton,
  handleTicketCloseButton,
  handleTicketReopenButton,
  handleTicketMemberModalTrigger,
  handleTicketMemberModalSubmit,
  handleTicketTranscriptButton,
};
