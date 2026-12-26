const { parseHexColor, readRebuilderConfig } = require('./rebuilderConfig');

const initialBrand = readRebuilderConfig();

module.exports = {
  BRAND: {
    name: initialBrand.brandName,
    footerText: initialBrand.footerText || 'NAERO • Official System',
    accentColor: parseHexColor(initialBrand.accentColorHex, 0xb51f32), // Official NAERO crimson accent
    secondaryColor: 0x92949a, // Official NAERO muted text
    obsidianColor: 0x08090b,
    panelColor: 0x141518,
    successColor: 0xf2f1ed,
    warningColor: 0x92949a,
    errorColor: 0x801c2b,
    panelBannerUrl: initialBrand.panelBannerUrl || '',
    ownerUsername: initialBrand.ownerUsername || 'Felix',
    defaultLoaderUrl: (
      process.env.LOADER_URL ||
      process.env.NAERO_EDGE_LOADER_URL ||
      'https://naero.cyou/api/loader'
    ).trim(),
    defaultLoadstring: `loadstring(game:HttpGet("${(
      process.env.LOADER_URL ||
      process.env.NAERO_EDGE_LOADER_URL ||
      'https://naero.cyou/api/loader'
    ).trim()}"))()`,
  },
  applyBrandOverrides(patch = {}) {
    if (typeof patch.brandName === 'string' && patch.brandName.trim()) {
      this.BRAND.name = patch.brandName.trim().slice(0, 48);
    }
    if (typeof patch.footerText === 'string' && patch.footerText.trim()) {
      this.BRAND.footerText = patch.footerText.trim().slice(0, 96);
    }
    if (typeof patch.accentColorHex === 'string') {
      this.BRAND.accentColor = parseHexColor(patch.accentColorHex, this.BRAND.accentColor);
    }
    if (typeof patch.ownerRoleName === 'string' && patch.ownerRoleName.trim()) {
      this.ROLES.OWNER = patch.ownerRoleName.trim().slice(0, 64);
    }
    if (typeof patch.ownerUsername === 'string') {
      this.BRAND.ownerUsername = patch.ownerUsername.trim().slice(0, 64);
    }
    if (typeof patch.panelBannerUrl === 'string') {
      this.BRAND.panelBannerUrl = patch.panelBannerUrl.trim();
    }
  },
  ROLES: {
    OWNER: initialBrand.ownerRoleName || 'The Whale himself',
    ADMIN: 'Admin',
    MODERATOR: 'Moderator',
    VIP: 'VIP',
    VERIFIED: 'Verified',
    UNVERIFIED: 'Unverified',
  },
  CATEGORIES: {
    SERVER_STATS: 'SERVER STATS',
    INFORMATION: 'INFORMATION',
    VERIFICATION: 'VERIFICATION',
    NAERO_ACCESS: 'KEY & LOADER',
    COMMUNITY: 'COMMUNITY',
    CREATIONS: 'CREATIONS',
    YOUTUBE: 'YOUTUBE',
    SUPPORT_DESK: 'SUPPORT',
    OPEN_TICKETS: 'TICKETS',
    VOICE_CHANNELS: 'VOICE CHANNELS',
    STAFF_ONLY: 'STAFF HQ & LOGS',
  },
  CATEGORY_DISPLAY: {
    'SERVER STATS': '╭・📊・SERVER STATS',
    INFORMATION: '┃・📌・INFO & RULES',
    VERIFICATION: '┃・🛡️・VERIFICATION',
    'KEY & LOADER': '┃・🔑・KEY & LOADER',
    COMMUNITY: '┃・💬・COMMUNITY',
    CREATIONS: '┃・🎨・CREATIONS',
    YOUTUBE: '┃・📺・YOUTUBE',
    SUPPORT: '┃・🎧・SUPPORT DESK',
    TICKETS: '┃・🟢・OPEN TICKETS',
    'VOICE CHANNELS': '┃・🔊・VOICE LOUNGE',
    'STAFF HQ & LOGS': '╰・🔒・STAFF HQ & LOGS',
  },
  CATEGORY_LEGACY_NAMES: {
    'SERVER STATS': ['server stats', 'server status'],
    INFORMATION: ['information', 'info & rules', 'start here'],
    VERIFICATION: ['verification'],
    'KEY & LOADER': ['naero access', 'scripts', 'scripts & access', 'key & loader'],
    COMMUNITY: ['community'],
    CREATIONS: ['creations', 'community creations'],
    YOUTUBE: ['youtube', 'videos', 'uploads'],
    SUPPORT: ['support desk', 'support'],
    TICKETS: ['tickets', 'open tickets', 'active tickets', 'support tickets'],
    'VOICE CHANNELS': ['voice channels', 'voice lounge', 'voice'],
    'STAFF HQ & LOGS': ['staff only', 'staff hq', 'staff hq & logs'],
  },
  CHANNELS: {
    STATS_HUB_STATUS: 'stats-hub-status',
    STATS_MEMBERS: 'stats-members',
    STATS_ONLINE: 'stats-online',
    STATS_BOOSTS: 'stats-boosts',
    WELCOME: 'welcome',
    GOODBYE: 'goodbye',
    RULES: 'rules',
    ANNOUNCEMENTS: 'announcements',
    VERIFY: 'verify',
    GENERAL: 'general',
    ENGLISH: 'english',
    SPANISH: 'spanish',
    RUSSIAN: 'russian',
    GAME_REQUESTS: 'game-requests',
    SUGGESTIONS: 'suggestions',
    SHOWCASE: 'showcase',
    MEDIA: 'media',
    YOUTUBE_UPLOADS: 'youtube-uploads',
    SCRIPT_SUPPORT: 'script-support',
    BUG_REPORTS: 'bug-reports',
    SUPPORT: 'support',
    OPEN_TICKETS_QUEUE: 'open-tickets',
    FAQ: 'faq',
    GET_KEY: 'get-key',
    CLAIM_KEY: 'claim-a-key',
    KEY_HELP: 'key-help',
    LOADER_SCRIPTS: 'loader-scripts',
    SUPPORTED_GAMES: 'supported-games',
    UPDATES: 'updates',
    VC_GENERAL: 'vc-general',
    VC_SCRIPTING: 'vc-scripting',
    VC_GAMING: 'vc-gaming',
    VC_SUPPORT_WAITING: 'vc-support-waiting',
    STAFF_CHAT: 'staff-chat',
    BOT_COMMANDS: 'bot-commands',
    KEY_MANAGEMENT: 'key-management',
    VERIFICATION_LOGS: 'verification-logs',
    MOD_LOGS: 'mod-logs',
    TICKET_TRANSCRIPTS: 'ticket-transcripts',
  },
  CHANNEL_META: {
    welcome: {
      displayName: '👋┃welcome',
      topic: 'Naero · Welcome cards for members joining the community.',
    },
    rules: {
      displayName: '📜┃rules',
      topic: 'Naero · Official community guidelines and license policy.',
    },
    announcements: {
      displayName: '📢┃announcements',
      topic: 'Naero · Major releases, patch notes, and live service notices.',
    },
    goodbye: {
      displayName: '🚪┃goodbye',
      topic: 'Naero · Farewell log for members leaving the community.',
    },
    verify: {
      displayName: '✅┃verify',
      topic: 'Naero · Click Verify Account below to unlock the server.',
    },
    'get-key': {
      displayName: '🗝️┃get-key',
      topic: 'Naero · Pick a key duration and verification provider to generate your personal link.',
    },
    'claim-a-key': {
      displayName: '🔑┃claim-a-key',
      topic: 'Naero · Generate a fresh personal license key privately.',
    },
    'loader-scripts': {
      displayName: '📦┃loader-scripts',
      topic: 'Naero · Official PC and Mobile loader scripts (copy carefully).',
    },
    'supported-games': {
      displayName: '🕹️┃supported-games',
      topic: 'Naero · Live roster of supported Roblox games and statuses.',
    },
    updates: {
      displayName: '🚀┃updates',
      topic: 'Naero · Script changelogs, compatibility updates, and version notes.',
    },
    'key-help': {
      displayName: '❓┃key-help',
      topic: 'Naero · Checkpoint help, key status inquiries, and loader setup.',
      slowmodeSeconds: 5,
    },
    general: {
      displayName: '💬┃general',
      topic: 'Naero · Global hangout chat for verified members.',
    },
    english: {
      displayName: '🏴󠁧󠁢󠁥󠁮󠁧󠁿┃english',
      topic: 'Naero · English community chat for verified members.',
    },
    spanish: {
      displayName: '🇪🇸┃spanish',
      topic: 'Naero · Chat en español para miembros verificados.',
    },
    russian: {
      displayName: '🇷🇺┃russian',
      topic: 'Naero · Русский чат для верифицированных участников.',
    },
    media: {
      displayName: '🖼️┃media',
      type: 'forum',
      topic: 'Naero · Share clips, screenshots, and highlights in forum posts.',
      slowmodeSeconds: 5,
      availableTags: ['Showcase', 'Clips', 'Screenshots', 'Edits'],
    },
    'youtube-uploads': {
      displayName: '📺┃youtube-uploads',
      topic: 'Naero · Automatic YouTube uploads (read-only channel).',
    },
    showcase: {
      displayName: '✨┃showcase',
      topic: 'Naero · Script showcases, configs, and community creations.',
      slowmodeSeconds: 5,
    },
    'game-requests': {
      displayName: '🎮┃game-requests',
      topic: 'Naero · Suggest and vote on the next supported Roblox games.',
      slowmodeSeconds: 10,
    },
    suggestions: {
      displayName: '💡┃suggestions',
      topic: 'Naero · Share ideas for the website, scripts, and Discord server.',
      slowmodeSeconds: 10,
    },
    support: {
      displayName: '🎧┃support',
      topic: 'Naero · Open a private ticket synced with the website Support Reports tab.',
      slowmodeSeconds: 5,
    },
    'script-support': {
      displayName: '🛠️┃script-support',
      topic: 'Naero · Executor compatibility, loader errors, and script help.',
      slowmodeSeconds: 5,
    },
    'bug-reports': {
      displayName: '🐛┃bug-reports',
      topic: 'Naero · Structured bug reports routed straight to the NAERO team.',
      slowmodeSeconds: 10,
    },
    faq: {
      displayName: '📖┃faq',
      topic: 'Naero · Common answers, setup steps, and troubleshooting guides.',
    },
    'vc-general': {
      displayName: '🔊┃General VC',
      type: 'voice',
    },
    'vc-scripting': {
      displayName: '💻┃Scripting Lounge',
      type: 'voice',
    },
    'vc-gaming': {
      displayName: '🎮┃Gaming Squad',
      type: 'voice',
      userLimit: 10,
    },
    'vc-support-waiting': {
      displayName: '🎧┃Support Waiting',
      type: 'voice',
      userLimit: 6,
    },
    'staff-chat': {
      displayName: '🛡️┃staff-chat',
      topic: 'Naero Staff · Private coordination and incoming ticket alerts.',
    },
    'bot-commands': {
      displayName: '🤖┃bot-commands',
      topic: 'Naero Staff · Internal management and administrative slash commands.',
    },
    'key-management': {
      displayName: '🗝️┃key-management',
      topic: 'Naero Admin · Automated license generation, claim, and audit feed.',
    },
    'verification-logs': {
      displayName: '📋┃verification-logs',
      topic: 'Naero Staff · Automated verification pass and audit records.',
    },
    'mod-logs': {
      displayName: '⚖️┃mod-logs',
      topic: 'Naero Staff · Moderation action and audit logs.',
    },
    'ticket-transcripts': {
      displayName: '📄┃ticket-transcripts',
      topic: 'Naero Staff · Archived support ticket transcripts.',
    },
    'open-tickets': {
      displayName: '🎫┃open-tickets',
      topic: 'Naero Staff · Live queue of open support tickets. New ticket channels appear below.',
    },
  },
  BUTTON_IDS: {
    VERIFY_START: 'naero_verify_start',
    VERIFY_OPEN_MODAL: 'naero_verify_open_modal',
    CLAIM_KEY: 'naero_claim_key',
    CLAIM_CHECK: 'naero_claim_check',
    VIEW_MY_KEY: 'naero_view_my_key',
    KEY_HELP: 'naero_key_help',
    LOADER_COPY_LINK: 'naero_loader_copy_link',
    LOADER_INSTALL_GUIDE: 'naero_loader_install_guide',
    LOADER_SUPPORT: 'naero_loader_support',
    KEYLIST_PAGE_PREFIX: 'naero_keylist_page:',
    SUPPORT_OPEN_PREFIX: 'naero_support_open:',
    TICKET_CLAIM: 'naero_ticket_claim',
    TICKET_CLOSE: 'naero_ticket_close',
    TICKET_REOPEN: 'naero_ticket_reopen',
    TICKET_ADD_MEMBER: 'naero_ticket_add_member',
    TICKET_REMOVE_MEMBER: 'naero_ticket_remove_member',
    TICKET_TRANSCRIPT: 'naero_ticket_transcript',
    ONBOARDING_TOGGLE_PREFIX: 'naero_onboard_toggle:',
  },
  SELECT_IDS: {
    CLAIM_PLAN_SELECT: 'naero_claim_plan_select',
    CLAIM_PROVIDER_SELECT_PREFIX: 'naero_claim_provider_select:',
    ONBOARDING_ROLES_SELECT: 'naero_onboarding_roles_select',
  },
  MODAL_IDS: {
    VERIFY_SUBMIT: 'naero_verify_submit',
    VERIFY_CODE_INPUT: 'naero_verify_code_input',
    SUPPORT_MODAL_PREFIX: 'naero_support_modal:',
    SUPPORT_SUBJECT_INPUT: 'naero_support_subject',
    SUPPORT_DETAILS_INPUT: 'naero_support_details',
    TICKET_ADD_MEMBER_MODAL: 'naero_ticket_add_member_modal',
    TICKET_REMOVE_MEMBER_MODAL: 'naero_ticket_remove_member_modal',
    TICKET_MEMBER_ID_INPUT: 'naero_ticket_member_id_input',
  },
  SECURITY: {
    VERIFY_CODE_TTL_MS: 5 * 60 * 1000, // 5 minutes
    VERIFY_MAX_ATTEMPTS: 3,
    VERIFY_COOLDOWN_MS: 60 * 1000, // 60s cooldown after 3 failures
    KEY_PREFIX: 'NR',
  },
};
