export type LoaderEndpointKind = 'game' | 'tool';

export interface LoaderEndpointSpec {
  id: string;
  kind: LoaderEndpointKind;
  name: string;
  slug: string;
  aliases: string[];
  storageSlug: string;
  routePath: string;
  placeId: number;
  category: string;
  description: string;
  starterLua: string;
}

export const RESERVED_API_SLUGS = new Set([
  'loader',
  'loader.lua',
  'fortress',
  'roblox',
  'media',
  'auth',
  'access',
  'keys',
  'verify',
  'claim',
  'health',
  'status',
  'tools',
  'games',
  'pastes',
  'paste',
  'bot-bridge',
  'webhook',
  'postback',
  'csrf',
  'session',
  'user',
  'users',
  'notifications',
  'settings',
  'analytics',
  'logs',
  'invite',
  'invites',
  'support',
  'faq',
  'updates',
  'browser-check',
  'obfuscate',
]);

function buildStarterGameLua(name: string, slug: string, placeId: number): string {
  return `-- NAERO // ${name}
-- Endpoint: /api/${slug}
-- PlaceId: ${placeId}
-- Edit this script anytime inside Fortress -> Game & Tool Loaders.

local Players = game:GetService("Players")
local LocalPlayer = Players.LocalPlayer

if game.PlaceId ~= ${placeId} and ${placeId} > 0 then
    warn("[NAERO] Loaded ${name} script (PlaceId: " .. tostring(game.PlaceId) .. ")")
else
    print("[NAERO] Loaded ${name} for " .. (LocalPlayer and LocalPlayer.Name or "Player"))
end
`;
}

function buildStarterToolLua(name: string, slug: string, description: string): string {
  return `-- NAERO Tools // ${name}
-- Endpoint: /api/tools/${slug}
-- ${description}
-- Edit this script anytime inside Fortress -> Game & Tool Loaders.

print("[NAERO Tools] ${name} initialized.")
`;
}

export const GAME_LOADER_ENDPOINTS: LoaderEndpointSpec[] = [
  {
    id: 'murder-mystery-2',
    kind: 'game',
    name: 'Murder Mystery 2',
    slug: 'murder-mystery-2',
    aliases: ['mm2'],
    storageSlug: 'loader-game-murder-mystery-2',
    routePath: '/api/murder-mystery-2',
    placeId: 142823291,
    category: 'FPS & Combat',
    description: 'Role ESP, Coin Magnet, Gun Drop Notify, Sheriff Assist.',
    starterLua: buildStarterGameLua('Murder Mystery 2', 'murder-mystery-2', 142823291),
  },
  {
    id: '99-nights-in-the-forest',
    kind: 'game',
    name: '99 Nights in the Forest',
    slug: '99-nights-in-the-forest',
    aliases: ['99nights', '99-nights'],
    storageSlug: 'loader-game-99-nights-in-the-forest',
    routePath: '/api/99-nights-in-the-forest',
    placeId: 79546208627805,
    category: 'Obby & Movement',
    description: 'Auto Survive, Campfire Fuel, Entity ESP, Item Collector.',
    starterLua: buildStarterGameLua('99 Nights in the Forest', '99-nights-in-the-forest', 79546208627805),
  },
  {
    id: 'brookhaven-rp',
    kind: 'game',
    name: 'Brookhaven RP',
    slug: 'brookhaven-rp',
    aliases: ['brookhaven'],
    storageSlug: 'loader-game-brookhaven-rp',
    routePath: '/api/brookhaven-rp',
    placeId: 4924922222,
    category: 'Roleplay',
    description: 'Vehicle Tuning, Avatar Presets, Server Waypoints, Audio Sync.',
    starterLua: buildStarterGameLua('Brookhaven RP', 'brookhaven-rp', 4924922222),
  },
  {
    id: 'fps-flick',
    kind: 'game',
    name: '[FPS] Flick',
    slug: 'fps-flick',
    aliases: ['flick'],
    storageSlug: 'loader-game-fps-flick',
    routePath: '/api/fps-flick',
    placeId: 136801880565837,
    category: 'FPS & Combat',
    description: 'Silent Aim, Smooth Flick Assist, Box & Skeleton ESP, Recoil Control.',
    starterLua: buildStarterGameLua('[FPS] Flick', 'fps-flick', 136801880565837),
  },
  {
    id: 'rochess',
    kind: 'game',
    name: 'RoChess!',
    slug: 'rochess',
    aliases: ['chess', 'rochess!'],
    storageSlug: 'loader-game-rochess',
    routePath: '/api/rochess',
    placeId: 130878180532794,
    category: 'Strategy',
    description: 'Best Move Finder, Evaluation Bar, Board Overlay, Auto Hint.',
    starterLua: buildStarterGameLua('RoChess!', 'rochess', 130878180532794),
  },
];

export const TOOL_LOADER_ENDPOINTS: LoaderEndpointSpec[] = [
  {
    id: 'naero-explorer',
    kind: 'tool',
    name: 'Naero Explorer',
    slug: 'naero-dex',
    aliases: ['naero-explorer', 'explorer', 'dex'],
    storageSlug: 'loader-tool-naero-explorer',
    routePath: '/api/naero-dex',
    placeId: 0,
    category: 'Tools',
    description: 'Instance Tree, Property Inspector, Script Viewer, Live Search.',
    starterLua: `-- NAERO Tools // Naero Explorer
-- Endpoint: /api/naero-dex
-- Instance Tree, Property Inspector, Script Viewer, Live Search.
-- Edit this script anytime inside Fortress -> Game & Tool Loaders.

print("[NAERO Tools] Naero Explorer initialized.")
`,
  },
  {
    id: 'naero-spy',
    kind: 'tool',
    name: 'Naero Spy',
    slug: 'naero-spy',
    aliases: ['spy'],
    storageSlug: 'loader-tool-naero-spy',
    routePath: '/api/tools/naero-spy',
    placeId: 0,
    category: 'Tools',
    description: 'RemoteEvent Monitor, RemoteFunction Logger, Argument Viewer, Copy Call Snippet.',
    starterLua: buildStarterToolLua(
      'Naero Spy',
      'naero-spy',
      'RemoteEvent Monitor, RemoteFunction Logger, Argument Viewer, Copy Call Snippet.'
    ),
  },
];

export const ALL_LOADER_ENDPOINTS: LoaderEndpointSpec[] = [
  ...GAME_LOADER_ENDPOINTS,
  ...TOOL_LOADER_ENDPOINTS,
];

export function normalizeEndpointSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\.(lua|luau|txt)$/i, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function findLoaderEndpointBySlug(
  kind: LoaderEndpointKind,
  rawSlug: string
): LoaderEndpointSpec | null {
  const clean = normalizeEndpointSlug(rawSlug);
  if (!clean) return null;
  const list = kind === 'tool' ? TOOL_LOADER_ENDPOINTS : GAME_LOADER_ENDPOINTS;
  return (
    list.find(
      (item) =>
        item.slug === clean ||
        item.id === clean ||
        item.aliases.includes(clean)
    ) ?? null
  );
}

export function findLoaderEndpointById(id: string): LoaderEndpointSpec | null {
  const clean = normalizeEndpointSlug(id);
  return ALL_LOADER_ENDPOINTS.find((item) => item.id === clean || item.slug === clean) ?? null;
}

export function getLoaderRoutePathForGame(game: { id: string; category?: string }): string {
  const clean = normalizeEndpointSlug(game.id);
  const directMatch = ALL_LOADER_ENDPOINTS.find(
    (item) => item.id === clean || item.slug === clean || item.aliases.includes(clean)
  );
  if (directMatch) return directMatch.routePath;
  const isTool = game.category === 'Tools';
  return isTool ? `/api/tools/${clean}` : `/api/${clean}`;
}
