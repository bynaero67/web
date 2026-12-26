import { getLoaderRoutePathForGame } from './loaderEndpoints';

export interface NaeroGame {
  id: string;
  name: string;
  placeId: number;
  universeId: number;
  category: 'FPS & Combat' | 'RPG & Grind' | 'Obby & Movement' | 'Roleplay' | 'Strategy' | 'Tools';
  iconUrl: string | null;
  playing: number;
  visits: number;
  features: string[];
  executors: string[];
  accentTag: string;
  loaderPath?: string;
}

interface GameSeed {
  id: string;
  name: string;
  placeId: number;
  universeId?: number;
  category: NaeroGame['category'];
  features: string[];
  executors: string[];
  accentTag: string;
  fallbackPlaying: number;
  fallbackVisits: number;
  fallbackIconUrl: string;
}

const POPULAR_GAME_SEEDS: GameSeed[] = [
  {
    id: 'murder-mystery-2',
    name: 'Murder Mystery 2',
    placeId: 142823291,
    universeId: 66654135,
    category: 'FPS & Combat',
    features: ['Role ESP', 'Coin Magnet', 'Gun Drop Notify', 'Sheriff Assist'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Classic',
    fallbackPlaying: 118000,
    fallbackVisits: 17500000000,
    fallbackIconUrl: '/assets/games/murder-mystery-2.png',
  },
  {
    id: '99-nights-in-the-forest',
    name: '99 Nights in the Forest',
    placeId: 79546208627805,
    universeId: 7326934954,
    category: 'Obby & Movement',
    features: ['Auto Survive', 'Campfire Fuel', 'Entity ESP', 'Item Collector'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Survival',
    fallbackPlaying: 180000,
    fallbackVisits: 3200000000,
    fallbackIconUrl: '/assets/games/99-nights-in-the-forest.png',
  },
  {
    id: 'brookhaven-rp',
    name: 'Brookhaven RP',
    placeId: 4924922222,
    universeId: 1686885941,
    category: 'Roleplay',
    features: ['Vehicle Tuning', 'Avatar Presets', 'Server Waypoints', 'Audio Sync'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Roleplay',
    fallbackPlaying: 410000,
    fallbackVisits: 54000000000,
    fallbackIconUrl: '/assets/games/brookhaven-rp.png',
  },
  {
    id: 'fps-flick',
    name: '[FPS] Flick',
    placeId: 136801880565837,
    universeId: 8795154789,
    category: 'FPS & Combat',
    features: ['Silent Aim', 'Smooth Flick Assist', 'Box & Skeleton ESP', 'Recoil Control'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'FPS',
    fallbackPlaying: 28000,
    fallbackVisits: 450000000,
    fallbackIconUrl: '/assets/games/fps-flick.png',
  },
  {
    id: 'rochess',
    name: 'RoChess!',
    placeId: 130878180532794,
    universeId: 10773907070,
    category: 'Strategy',
    features: ['Best Move Finder', 'Evaluation Bar', 'Board Overlay', 'Auto Hint'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Chess',
    fallbackPlaying: 15697,
    fallbackVisits: 92149689,
    fallbackIconUrl: '/assets/games/rochess.png',
  },
  {
    id: 'naero-explorer',
    name: 'Naero Explorer',
    placeId: 0,
    universeId: 0,
    category: 'Tools',
    features: ['Instance Tree', 'Property Inspector', 'Script Viewer', 'Live Search'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Explorer',
    fallbackPlaying: 0,
    fallbackVisits: 0,
    fallbackIconUrl: '',
  },
  {
    id: 'naero-spy',
    name: 'Naero Spy',
    placeId: 0,
    universeId: 0,
    category: 'Tools',
    features: ['RemoteEvent Monitor', 'RemoteFunction Logger', 'Argument Viewer', 'Copy Call Snippet'],
    executors: ['Delta', 'Arceus X Neo', 'Wave', 'Codex', 'Synapse Z', 'Potassium', 'Volt', 'Velocity', 'Xeno', 'Solara'],
    accentTag: 'Spy',
    fallbackPlaying: 0,
    fallbackVisits: 0,
    fallbackIconUrl: '',
  },
];

let cachedGames: NaeroGame[] | null = null;
let cacheExpiresAt = 0;

async function resolveUniverseId(placeId: number): Promise<number | null> {
  try {
    const resp = await fetch(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { universeId?: number };
    return typeof data.universeId === 'number' ? data.universeId : null;
  } catch {
    return null;
  }
}

export async function getPopularRobloxGames(): Promise<NaeroGame[]> {
  const now = Date.now();
  if (cachedGames && now < cacheExpiresAt) {
    return cachedGames;
  }

  // Resolve any missing universeIds first (skip non-game Tools with placeId <= 0)
  const resolvedSeeds = await Promise.all(
    POPULAR_GAME_SEEDS.map(async (seed) => {
      if (seed.category === 'Tools' || seed.placeId <= 0) return { ...seed, universeId: 0 };
      if (seed.universeId) return { ...seed, universeId: seed.universeId };
      const resolved = await resolveUniverseId(seed.placeId);
      return { ...seed, universeId: resolved ?? 0 };
    })
  );

  const universeIds = resolvedSeeds.map((s) => s.universeId).filter((id) => id > 0);
  const iconMap = new Map<number, string>();
  const statsMap = new Map<number, { playing: number; visits: number; name?: string }>();

  if (universeIds.length > 0) {
    const idList = universeIds.join(',');
    const [iconsRes, detailsRes] = await Promise.allSettled([
      fetch(
        `https://thumbnails.roblox.com/v1/games/icons?universeIds=${idList}&returnPolicy=PlaceHolder&size=512x512&format=Png&isCircular=false`,
        { signal: AbortSignal.timeout(5000) }
      ),
      fetch(`https://games.roblox.com/v1/games?universeIds=${idList}`, {
        signal: AbortSignal.timeout(5000),
      }),
    ]);

    if (iconsRes.status === 'fulfilled' && iconsRes.value.ok) {
      const iconJson = (await iconsRes.value.json()) as {
        data?: Array<{ targetId: number; state: string; imageUrl: string }>;
      };
      for (const item of iconJson.data ?? []) {
        if (item.imageUrl) {
          iconMap.set(item.targetId, item.imageUrl);
        }
      }
    }

    if (detailsRes.status === 'fulfilled' && detailsRes.value.ok) {
      const detailsJson = (await detailsRes.value.json()) as {
        data?: Array<{ id: number; name?: string; playing?: number; visits?: number }>;
      };
      for (const item of detailsJson.data ?? []) {
        statsMap.set(item.id, {
          name: item.name,
          playing: typeof item.playing === 'number' ? item.playing : 0,
          visits: typeof item.visits === 'number' ? item.visits : 0,
        });
      }
    }
  }

  const games: NaeroGame[] = resolvedSeeds.map((seed) => {
    const stats = seed.universeId ? statsMap.get(seed.universeId) : undefined;
    return {
      id: seed.id,
      name: seed.name,
      placeId: seed.placeId,
      universeId: seed.universeId,
      category: seed.category,
      iconUrl:
        seed.category === 'Tools'
          ? null
          : ((seed.universeId ? iconMap.get(seed.universeId) : undefined) ?? seed.fallbackIconUrl),
      playing: stats?.playing && stats.playing > 0 ? stats.playing : seed.fallbackPlaying,
      visits: stats?.visits && stats.visits > 0 ? stats.visits : seed.fallbackVisits,
      features: seed.features,
      executors: seed.executors,
      accentTag: seed.accentTag,
      loaderPath: getLoaderRoutePathForGame({ id: seed.id, category: seed.category }),
    };
  });

  cachedGames = games;
  cacheExpiresAt = now + 15 * 60 * 1000;
  return games;
}
