import type { AppTab, FortressSection } from '../types/naero';

export interface ParsedRoute {
  tab: AppTab;
  fortressSection: FortressSection;
}

const FORTRESS_SUBSECTION_MAP: Record<string, FortressSection> = {
  '': 'overview',
  '/overview': 'overview',
  '/analytics': 'analytics',
  '/keys': 'keys',
  '/key-generator': 'key-generator',
  '/key-validator': 'key-validator',
  '/get-key': 'get-key',
  '/users': 'users',
  '/verification': 'verification',
  '/checkpoints': 'checkpoints',
  '/lootlabs': 'lootlabs',
  '/linkvertise': 'linkvertise',
  '/workink': 'workink',
  '/loader': 'loader',
  '/loader/editor': 'loader-editor',
  '/game-loaders': 'game-loaders',
  '/hosting': 'hosting',
  '/pastebin': 'pastebin',
  '/obfuscator': 'obfuscator',
  '/media-host': 'media-host',
  '/image-editor': 'image-editor',
  '/support': 'support',
  '/dc-support': 'dc-support',
  '/67tuffboi/67': 'overview',
  '/settings': 'settings',
  '/logs': 'logs',
  '/discord-bot': 'discord-bot',
  '/invite': 'invite',
  '/telegram-bot': 'telegram-bot',
  '/notifications': 'notifications',
  '/component-lab': 'component-lab',
  '/number-lab': 'number-lab',
  '/rbx-bridge': 'rbx-bridge',
  '/mcp-studio': 'mcp-studio',
  '/rbx-bridge/editor': 'rbx-bridge-editor',
  '/rbx-bridge/sessions': 'rbx-bridge-sessions',
  '/rbx-bridge/logs': 'rbx-bridge-logs',
  '/rbx-bridge/config': 'rbx-bridge-config',
};

const FORTRESS_SECTION_TO_PATH: Record<FortressSection, string> = {
  overview: '/fortress',
  analytics: '/fortress/analytics',
  keys: '/fortress/keys',
  'key-generator': '/fortress/key-generator',
  'key-validator': '/fortress/key-validator',
  'get-key': '/fortress/get-key',
  users: '/fortress/users',
  verification: '/fortress/verification',
  checkpoints: '/fortress/checkpoints',
  lootlabs: '/fortress/lootlabs',
  linkvertise: '/fortress/linkvertise',
  workink: '/fortress/workink',
  loader: '/fortress/loader',
  'loader-editor': '/fortress/loader/editor',
  'game-loaders': '/fortress/game-loaders',
  hosting: '/fortress/hosting',
  pastebin: '/fortress/pastebin',
  obfuscator: '/fortress/obfuscator',
  'media-host': '/fortress/media-host',
  'image-editor': '/fortress/image-editor',
  support: '/fortress/support',
  'dc-support': '/fortress/dc-support',
  settings: '/fortress/settings',
  logs: '/fortress/logs',
  'discord-bot': '/fortress/discord-bot',
  invite: '/fortress/invite',
  'telegram-bot': '/fortress/telegram-bot',
  notifications: '/fortress/notifications',
  'component-lab': '/fortress/component-lab',
  'number-lab': '/fortress/number-lab',
  'rbx-bridge': '/fortress/rbx-bridge',
  'mcp-studio': '/fortress/mcp-studio',
  'rbx-bridge-editor': '/fortress/rbx-bridge/editor',
  'rbx-bridge-sessions': '/fortress/rbx-bridge/sessions',
  'rbx-bridge-logs': '/fortress/rbx-bridge/logs',
  'rbx-bridge-config': '/fortress/rbx-bridge/config',
};

export function resolveAuthModeFromPath(pathname: string): 'login' | 'register' {
  const clean = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/signup' || clean === '/register') {
    return 'register';
  }
  return 'login';
}

export function parsePathname(pathname: string): ParsedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return { tab: 'home', fortressSection: 'overview' };
  if (clean === '/games') return { tab: 'games', fortressSection: 'overview' };
  if (clean === '/keys') return { tab: 'keys', fortressSection: 'overview' };
  if (clean === '/dashboard' || clean === '/account') {
    return { tab: 'dashboard', fortressSection: 'overview' };
  }
  if (clean === '/loader') return { tab: 'loader', fortressSection: 'overview' };
  if (clean === '/discord') return { tab: 'discord', fortressSection: 'overview' };
  if (clean === '/status') return { tab: 'status', fortressSection: 'overview' };
  if (clean === '/updates' || clean === '/changelog') return { tab: 'updates', fortressSection: 'overview' };
  if (clean === '/faq' || clean === '/help') return { tab: 'faq', fortressSection: 'overview' };
  if (clean === '/terms' || clean === '/tos') return { tab: 'terms', fortressSection: 'overview' };
  if (clean === '/privacy') return { tab: 'privacy', fortressSection: 'overview' };
  if (
    clean === '/auth' ||
    clean === '/login' ||
    clean === '/signin' ||
    clean === '/signup' ||
    clean === '/register'
  ) {
    return { tab: 'auth', fortressSection: 'overview' };
  }
  if (clean === '/get-access') return { tab: 'get-access', fortressSection: 'overview' };
  if (clean === '/verify') return { tab: 'verify', fortressSection: 'overview' };
  if (clean === '/claim') return { tab: 'claim', fortressSection: 'overview' };
  if (
    clean === '/pastebin' ||
    clean === '/pastebin/new' ||
    clean === '/pastebin/explore' ||
    clean.startsWith('/pastebin/edit/')
  ) {
    return { tab: 'fortress', fortressSection: 'pastebin' };
  }
  if (clean.startsWith('/paste/')) {
    return { tab: 'pastebin', fortressSection: 'overview' };
  }
  if (clean === '/component-lab') return { tab: 'fortress', fortressSection: 'component-lab' };

  if (clean === '/fortress' || clean.startsWith('/fortress/')) {
    const suffix = clean.slice('/fortress'.length);
    const section = FORTRESS_SUBSECTION_MAP[suffix] ?? 'overview';
    return { tab: 'fortress', fortressSection: section };
  }

  if (clean === '/admin' || clean.startsWith('/admin/')) {
    const suffix = clean.slice('/admin'.length);
    const section = FORTRESS_SUBSECTION_MAP[suffix] ?? 'overview';
    return { tab: 'fortress', fortressSection: section };
  }

  return { tab: 'not-found', fortressSection: 'overview' };
}

export type PastebinSubRoute =
  | { view: 'dashboard' }
  | { view: 'new' }
  | { view: 'explore' }
  | { view: 'edit'; id: string }
  | { view: 'view'; slug: string };

export function parsePastebinRoute(pathname: string): PastebinSubRoute {
  const clean = pathname.replace(/\/+$/, '') || '/pastebin';
  if (clean === '/pastebin/new') return { view: 'new' };
  if (clean === '/pastebin/explore') return { view: 'explore' };
  if (clean.startsWith('/pastebin/edit/')) {
    const id = decodeURIComponent(clean.slice('/pastebin/edit/'.length)).trim();
    if (id && /^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return { view: 'edit', id };
    }
    return { view: 'dashboard' };
  }
  if (clean.startsWith('/paste/')) {
    const slug = decodeURIComponent(clean.slice('/paste/'.length)).trim();
    if (slug && /^[a-zA-Z0-9_-]{4,64}$/.test(slug)) {
      return { view: 'view', slug };
    }
    return { view: 'dashboard' };
  }
  return { view: 'dashboard' };
}

export function buildPathForRoute(tab: AppTab, section: FortressSection = 'overview'): string {
  switch (tab) {
    case 'home':
      return '/';
    case 'games':
      return '/games';
    case 'keys':
      return '/keys';
    case 'dashboard':
      return '/dashboard';
    case 'loader':
      return '/loader';
    case 'discord':
      return '/discord';
    case 'status':
      return '/status';
    case 'updates':
      return '/updates';
    case 'faq':
      return '/faq';
    case 'terms':
      return '/terms';
    case 'privacy':
      return '/privacy';
    case 'auth':
      return '/auth';
    case 'get-access':
      return '/get-access';
    case 'verify':
      return '/verify';
    case 'claim':
      return '/claim';
    case 'pastebin':
      return '/fortress/pastebin';
    case 'fortress':
      return FORTRESS_SECTION_TO_PATH[section] || '/fortress';
    case 'not-found':
      return '/404';
  }
}
