import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroGame } from '../../types/naero';
import { EditorialKicker } from '../brand/EditorialDecor';
import { GameCard } from '../games/GameCard';
import { useGameLoader } from '../games/useGameLoader';
import { SearchBar } from '../ui/Controls';
import { Tabs } from '../ui/Overlay';
import { NaeroSkeleton } from '../ui/NaeroFeedback';

interface GamesViewProps {
  games: NaeroGame[];
  loading: boolean;
  onOpenLoader: () => void;
}

const CATEGORIES = [
  { id: 'All', label: 'All' },
  { id: 'FPS & Combat', label: 'Combat' },
  { id: 'Obby & Movement', label: 'Survival' },
  { id: 'Roleplay', label: 'Roleplay' },
  { id: 'Strategy', label: 'Strategy' },
  { id: 'Tools', label: 'Tools' },
] as const;

type CategoryFilter = (typeof CATEGORIES)[number]['id'];

export function GamesView({ games, loading, onOpenLoader }: GamesViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('All');
  const shouldReduce = useReducedMotion();
  const { phases, triggerLoad, LoadedGameModal } = useGameLoader(onOpenLoader);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      const catMatch = category === 'All' || g.category === category;
      const textMatch =
        !q ||
        g.name.toLowerCase().includes(q) ||
        g.features.some((f) => f.toLowerCase().includes(q));
      return catMatch && textMatch;
    });
  }, [games, search, category]);

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 py-14 lg:py-20">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-10 pb-9 border-b border-[#24262B]">
        <div>
          <EditorialKicker accent jp="記録">
            Archive Catalog
          </EditorialKicker>
          <h1 className="mt-4 leading-[0.94] tracking-[-0.02em] text-[#F2F1ED]">
            <span className="font-poster uppercase font-semibold text-4xl sm:text-5xl">
              Supported{' '}
            </span>
            <span className="font-editorial italic font-normal text-[#D8D8D5] text-4xl sm:text-5xl">
              Experiences
            </span>
          </h1>
          <p className="mt-3 text-sm text-[#92949A] max-w-xl font-light leading-relaxed">
            Curated Roblox games and built-in utility tools. Select any plate to inspect its
            supported features and compatibility.
          </p>
        </div>

        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search game, tool, or module..."
          ariaLabel="Search supported Roblox games and tools"
          className="w-full md:w-80"
        />
      </div>

      <div className="mb-9 overflow-x-auto pb-1">
        <Tabs
          items={[...CATEGORIES]}
          value={category}
          onChange={setCategory}
          layoutId="games-category-tab"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <NaeroSkeleton
              key={idx}
              variant="image"
              className="aspect-square"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#0D0E10] border border-[#24262B] p-14 text-center">
          <p className="font-editorial italic text-3xl text-[#F2F1ED]">No Matching Modules</p>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#666A73]">
            Adjust your search query or return to the All archive view.
          </p>
        </div>
      ) : (
        <motion.div
          initial={shouldReduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
          className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5"
        >
          {filtered.map((game, idx) => (
            <motion.div
              key={game.id}
              initial={shouldReduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.34,
                delay: shouldReduce ? 0 : Math.min(idx * 0.04, 0.28),
                ease: NAERO_TOKENS.ease,
              }}
            >
              <GameCard
                game={game}
                phase={phases[game.id] ?? 'idle'}
                onSelect={(selected) => void triggerLoad(selected)}
              />
            </motion.div>
          ))}
        </motion.div>
      )}

      <LoadedGameModal />
    </div>
  );
}
