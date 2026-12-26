const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_ONBOARDING_ROLES = [
  {
    id: 'announcements',
    label: 'Announcements',
    roleName: 'Ping · Announcements',
    emoji: '📢',
    description: 'Major hub updates, server news, and important alerts',
    colorHex: '#B51F32',
  },
  {
    id: 'script-updates',
    label: 'Script Updates',
    roleName: 'Ping · Script Updates',
    emoji: '⚡',
    description: 'New releases, patches, and loader changelogs',
    colorHex: '#818CF8',
  },
  {
    id: 'giveaways',
    label: 'Giveaways & Events',
    roleName: 'Ping · Giveaways',
    emoji: '🎁',
    description: 'Community giveaways, key drops, and special events',
    colorHex: '#A855F7',
  },
  {
    id: 'status-alerts',
    label: 'Status Alerts',
    roleName: 'Ping · Status Alerts',
    emoji: '🟢',
    description: 'Executor compatibility, maintenance, and uptime notices',
    colorHex: '#3FDC9A',
  },
  {
    id: 'sneak-peeks',
    label: 'Sneak Peeks',
    roleName: 'Ping · Sneak Peeks',
    emoji: '👀',
    description: 'Early previews of upcoming scripts and features',
    colorHex: '#FFC861',
  },
];

const DEFAULT_ONBOARDING_CONFIG = {
  enabled: false,
  title: 'Customize Your Pings',
  description:
    'Pick the exact notifications you want to receive. Select or unselect any role below at any time — zero unwanted spam.',
  footerNote: 'You can change your notification preferences anytime.',
  channelMode: 'select', // 'select' | 'buttons'
  requireVerified: false,
  roles: DEFAULT_ONBOARDING_ROLES,
};

const DEFAULT_REBUILDER_CONFIG = {
  brandName: 'Naero',
  footerText: 'Naero · Automated Access & Community Platform',
  accentColorHex: '#B51F32',
  ownerRoleName: 'The Whale himself',
  ownerUsername: 'Felix',
  panelBannerUrl: '',
  wipeBeforeRebuild: true,
  addMissingOnly: false,
  includeStatsChannels: true,
  includeVoiceChannels: true,
  includeSupportCategory: true,
  includeCreationsCategory: true,
  includeYoutubeCategory: true,
  youtubeEnabled: false,
  youtubeChannelUrl: '',
  youtubeChannelId: '',
  youtubePingEveryone: false,
  syncAppearance: true,
  publishPanels: true,
  rebuildPanels: true,
  presenceStatus: 'online',
  presenceText: '',
  presenceLogoUrl: '',
  nameStyle: null,
  onboarding: DEFAULT_ONBOARDING_CONFIG,
};

function getConfigFilePath() {
  const rootDir = path.resolve(__dirname, '..', '..');
  const dataDir = path.resolve(rootDir, process.env.DATA_DIR || './data');
  return path.join(dataDir, 'rebuilder-config.json');
}

function parseHexColor(hex, fallback = 0xb51f32) {
  if (typeof hex !== 'string') return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return parseInt(cleaned, 16);
}

function sanitizeHttpsUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeNameStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fontId =
    typeof raw.fontId === 'number' && Number.isInteger(raw.fontId) && raw.fontId >= 1 && raw.fontId <= 8
      ? raw.fontId
      : 1;
  const effectId =
    typeof raw.effectId === 'number' && Number.isInteger(raw.effectId) && raw.effectId >= 1 && raw.effectId <= 5
      ? raw.effectId
      : 2;
  const colors = Array.isArray(raw.colors)
    ? raw.colors
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter((c) => /^#?[0-9a-fA-F]{6}$/.test(c))
        .map((c) => `#${c.replace(/^#/, '').toUpperCase()}`)
        .slice(0, 2)
    : ['#F2F1ED', '#B51F32'];

  return {
    fontId,
    effectId,
    colors: colors.length > 0 ? colors : ['#F2F1ED', '#B51F32'],
    syncRoleColor: typeof raw.syncRoleColor === 'boolean' ? raw.syncRoleColor : true,
    applyUnicodeFont: typeof raw.applyUnicodeFont === 'boolean' ? raw.applyUnicodeFont : false,
  };
}

function sanitizeOnboardingRole(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 48) : '';
  if (!label) return null;
  const idRaw = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : label;
  const id = idRaw.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || `role-${idx + 1}`;
  const roleName =
    typeof raw.roleName === 'string' && raw.roleName.trim()
      ? raw.roleName.trim().slice(0, 64)
      : `Ping · ${label}`;
  const emoji = typeof raw.emoji === 'string' && raw.emoji.trim() ? raw.emoji.trim().slice(0, 12) : '🔔';
  const description = typeof raw.description === 'string' ? raw.description.trim().slice(0, 100) : '';
  const colorHex =
    typeof raw.colorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(raw.colorHex.trim())
      ? `#${raw.colorHex.trim().replace(/^#/, '').toUpperCase()}`
      : '#B51F32';
  return { id, label, roleName, emoji, description, colorHex };
}

function sanitizeOnboardingConfig(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_ONBOARDING_CONFIG,
      roles: DEFAULT_ONBOARDING_ROLES.map((r) => ({ ...r })),
    };
  }
  const roles = Array.isArray(raw.roles)
    ? raw.roles.map((r, i) => sanitizeOnboardingRole(r, i)).filter(Boolean).slice(0, 15)
    : DEFAULT_ONBOARDING_ROLES.map((r) => ({ ...r }));

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_ONBOARDING_CONFIG.enabled,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim().slice(0, 80)
        : DEFAULT_ONBOARDING_CONFIG.title,
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.trim().slice(0, 500)
        : DEFAULT_ONBOARDING_CONFIG.description,
    footerNote:
      typeof raw.footerNote === 'string' && raw.footerNote.trim()
        ? raw.footerNote.trim().slice(0, 120)
        : DEFAULT_ONBOARDING_CONFIG.footerNote,
    channelMode: raw.channelMode === 'buttons' ? 'buttons' : 'select',
    requireVerified: Boolean(raw.requireVerified),
    roles: roles.length > 0 ? roles : DEFAULT_ONBOARDING_ROLES.map((r) => ({ ...r })),
  };
}

function readRebuilderConfig() {
  const filePath = getConfigFilePath();
  let stored = {};
  try {
    if (fs.existsSync(filePath)) {
      stored = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
    }
  } catch {
    stored = {};
  }

  return {
    brandName:
      (typeof stored.brandName === 'string' && stored.brandName.trim()) ||
      (typeof process.env.NAERO_BRAND_NAME === 'string' && process.env.NAERO_BRAND_NAME.trim()) ||
      DEFAULT_REBUILDER_CONFIG.brandName,
    footerText:
      (typeof stored.footerText === 'string' && stored.footerText.trim()) ||
      (typeof process.env.NAERO_FOOTER_TEXT === 'string' && process.env.NAERO_FOOTER_TEXT.trim()) ||
      DEFAULT_REBUILDER_CONFIG.footerText,
    accentColorHex:
      (typeof stored.accentColorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(stored.accentColorHex.trim())
        ? `#${stored.accentColorHex.trim().replace(/^#/, '').toUpperCase()}`
        : null) ||
      DEFAULT_REBUILDER_CONFIG.accentColorHex,
    ownerRoleName:
      (typeof stored.ownerRoleName === 'string' && stored.ownerRoleName.trim().slice(0, 64)) ||
      DEFAULT_REBUILDER_CONFIG.ownerRoleName,
    ownerUsername:
      typeof stored.ownerUsername === 'string'
        ? stored.ownerUsername.trim().slice(0, 64)
        : DEFAULT_REBUILDER_CONFIG.ownerUsername,
    panelBannerUrl: sanitizeHttpsUrl(stored.panelBannerUrl),
    wipeBeforeRebuild:
      typeof stored.wipeBeforeRebuild === 'boolean'
        ? stored.wipeBeforeRebuild
        : DEFAULT_REBUILDER_CONFIG.wipeBeforeRebuild,
    addMissingOnly:
      typeof stored.addMissingOnly === 'boolean'
        ? stored.addMissingOnly
        : DEFAULT_REBUILDER_CONFIG.addMissingOnly,
    includeStatsChannels:
      typeof stored.includeStatsChannels === 'boolean'
        ? stored.includeStatsChannels
        : DEFAULT_REBUILDER_CONFIG.includeStatsChannels,
    includeVoiceChannels:
      typeof stored.includeVoiceChannels === 'boolean'
        ? stored.includeVoiceChannels
        : DEFAULT_REBUILDER_CONFIG.includeVoiceChannels,
    includeSupportCategory:
      typeof stored.includeSupportCategory === 'boolean'
        ? stored.includeSupportCategory
        : DEFAULT_REBUILDER_CONFIG.includeSupportCategory,
    includeCreationsCategory:
      typeof stored.includeCreationsCategory === 'boolean'
        ? stored.includeCreationsCategory
        : DEFAULT_REBUILDER_CONFIG.includeCreationsCategory,
    includeYoutubeCategory:
      typeof stored.includeYoutubeCategory === 'boolean'
        ? stored.includeYoutubeCategory
        : DEFAULT_REBUILDER_CONFIG.includeYoutubeCategory,
    youtubeEnabled:
      typeof stored.youtubeEnabled === 'boolean'
        ? stored.youtubeEnabled
        : DEFAULT_REBUILDER_CONFIG.youtubeEnabled,
    youtubeChannelUrl:
      typeof stored.youtubeChannelUrl === 'string'
        ? stored.youtubeChannelUrl.trim().slice(0, 300)
        : DEFAULT_REBUILDER_CONFIG.youtubeChannelUrl,
    youtubeChannelId:
      typeof stored.youtubeChannelId === 'string' && /^UC[a-zA-Z0-9_-]{20,26}$/.test(stored.youtubeChannelId.trim())
        ? stored.youtubeChannelId.trim()
        : '',
    youtubePingEveryone:
      typeof stored.youtubePingEveryone === 'boolean'
        ? stored.youtubePingEveryone
        : DEFAULT_REBUILDER_CONFIG.youtubePingEveryone,
    syncAppearance:
      typeof stored.syncAppearance === 'boolean'
        ? stored.syncAppearance
        : DEFAULT_REBUILDER_CONFIG.syncAppearance,
    publishPanels:
      typeof stored.publishPanels === 'boolean'
        ? stored.publishPanels
        : DEFAULT_REBUILDER_CONFIG.publishPanels,
    rebuildPanels:
      typeof stored.rebuildPanels === 'boolean'
        ? stored.rebuildPanels
        : DEFAULT_REBUILDER_CONFIG.rebuildPanels,
    presenceStatus: ['online', 'idle', 'dnd', 'invisible'].includes(stored.presenceStatus)
      ? stored.presenceStatus
      : DEFAULT_REBUILDER_CONFIG.presenceStatus,
    presenceText:
      typeof stored.presenceText === 'string'
        ? stored.presenceText.trim().slice(0, 128)
        : DEFAULT_REBUILDER_CONFIG.presenceText,
    presenceLogoUrl:
      typeof stored.presenceLogoUrl === 'string' ? stored.presenceLogoUrl.trim().slice(0, 200000) : '',
    nameStyle: sanitizeNameStyle(stored.nameStyle),
    onboarding: sanitizeOnboardingConfig(stored.onboarding),
  };
}

function writeRebuilderConfig(patch = {}) {
  const current = readRebuilderConfig();
  const next = {
    ...current,
    ...(typeof patch.brandName === 'string' && patch.brandName.trim()
      ? { brandName: patch.brandName.trim().slice(0, 48) }
      : {}),
    ...(typeof patch.footerText === 'string' && patch.footerText.trim()
      ? { footerText: patch.footerText.trim().slice(0, 96) }
      : {}),
    ...(typeof patch.accentColorHex === 'string' && /^#?[0-9a-fA-F]{6}$/.test(patch.accentColorHex.trim())
      ? { accentColorHex: `#${patch.accentColorHex.trim().replace(/^#/, '').toUpperCase()}` }
      : {}),
    ...(typeof patch.ownerRoleName === 'string' && patch.ownerRoleName.trim()
      ? { ownerRoleName: patch.ownerRoleName.trim().slice(0, 64) }
      : {}),
    ...(typeof patch.ownerUsername === 'string'
      ? { ownerUsername: patch.ownerUsername.trim().slice(0, 64) }
      : {}),
    ...(typeof patch.panelBannerUrl === 'string'
      ? { panelBannerUrl: sanitizeHttpsUrl(patch.panelBannerUrl) }
      : {}),
    ...(typeof patch.wipeBeforeRebuild === 'boolean' ? { wipeBeforeRebuild: patch.wipeBeforeRebuild } : {}),
    ...(typeof patch.addMissingOnly === 'boolean' ? { addMissingOnly: patch.addMissingOnly } : {}),
    ...(typeof patch.includeStatsChannels === 'boolean' ? { includeStatsChannels: patch.includeStatsChannels } : {}),
    ...(typeof patch.includeVoiceChannels === 'boolean' ? { includeVoiceChannels: patch.includeVoiceChannels } : {}),
    ...(typeof patch.includeSupportCategory === 'boolean' ? { includeSupportCategory: patch.includeSupportCategory } : {}),
    ...(typeof patch.includeCreationsCategory === 'boolean' ? { includeCreationsCategory: patch.includeCreationsCategory } : {}),
    ...(typeof patch.includeYoutubeCategory === 'boolean' ? { includeYoutubeCategory: patch.includeYoutubeCategory } : {}),
    ...(typeof patch.youtubeEnabled === 'boolean' ? { youtubeEnabled: patch.youtubeEnabled } : {}),
    ...(typeof patch.youtubeChannelUrl === 'string' ? { youtubeChannelUrl: patch.youtubeChannelUrl.trim().slice(0, 300) } : {}),
    ...(typeof patch.youtubeChannelId === 'string' && (!patch.youtubeChannelId.trim() || /^UC[a-zA-Z0-9_-]{20,26}$/.test(patch.youtubeChannelId.trim()))
      ? { youtubeChannelId: patch.youtubeChannelId.trim() }
      : {}),
    ...(typeof patch.youtubePingEveryone === 'boolean' ? { youtubePingEveryone: patch.youtubePingEveryone } : {}),
    ...(typeof patch.syncAppearance === 'boolean' ? { syncAppearance: patch.syncAppearance } : {}),
    ...(typeof patch.publishPanels === 'boolean' ? { publishPanels: patch.publishPanels } : {}),
    ...(typeof patch.rebuildPanels === 'boolean' ? { rebuildPanels: patch.rebuildPanels } : {}),
    ...(typeof patch.presenceStatus === 'string' &&
    ['online', 'idle', 'dnd', 'invisible'].includes(patch.presenceStatus)
      ? { presenceStatus: patch.presenceStatus }
      : {}),
    ...(typeof patch.presenceText === 'string'
      ? { presenceText: patch.presenceText.trim().slice(0, 128) }
      : {}),
    ...(typeof patch.presenceLogoUrl === 'string'
      ? { presenceLogoUrl: patch.presenceLogoUrl.trim().slice(0, 200000) }
      : {}),
    ...(patch.nameStyle !== undefined ? { nameStyle: sanitizeNameStyle(patch.nameStyle) } : {}),
    ...(patch.onboarding !== undefined ? { onboarding: sanitizeOnboardingConfig(patch.onboarding) } : {}),
  };

  const filePath = getConfigFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

module.exports = {
  DEFAULT_ONBOARDING_CONFIG,
  DEFAULT_ONBOARDING_ROLES,
  DEFAULT_REBUILDER_CONFIG,
  parseHexColor,
  readRebuilderConfig,
  sanitizeOnboardingConfig,
  writeRebuilderConfig,
};
