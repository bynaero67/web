import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { BRAND } from '../../lib/brand';
import { DEFAULT_GAMES, getLocalGameIcon } from '../../lib/defaultGames';
import type { NaeroGame } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';

interface NaeroHubGuiProps {
  games: NaeroGame[];
  loading: boolean;
  onSelectGame?: (game: NaeroGame) => void;
  onOpenGames?: () => void;
  onOpenLoader?: () => void;
}

export function NaeroHubGui({ games, loading, onSelectGame, onOpenGames }: NaeroHubGuiProps) {
  const tiles = useMemo<
    Array<{ id: string; name: string; iconUrl: string; game?: NaeroGame }>
  >(() => {
    const raw = games.length > 0 ? games : DEFAULT_GAMES;
    const source = raw.filter((g) => g.category !== 'Tools');
    return source.slice(0, 4).map((g) => ({
      id: g.id,
      name: g.name,
      iconUrl: g.iconUrl || getLocalGameIcon(g.id),
      game: g,
    }));
  }, [games]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [loaded, setLoaded] = useState(true);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (tiles.length === 0) return;
    let loadTimer: ReturnType<typeof setTimeout> | null = null;
    let swapTimer: ReturnType<typeof setTimeout> | null = null;

    const interval = setInterval(() => {
      setSwitching(true);
      setLoaded(false);

      swapTimer = setTimeout(() => {
        setActiveIndex((prev) => (prev + 1) % tiles.length);
        setSwitching(false);

        loadTimer = setTimeout(() => {
          setLoaded(true);
        }, 560);
      }, 200);
    }, 3200);

    return () => {
      clearInterval(interval);
      if (loadTimer) clearTimeout(loadTimer);
      if (swapTimer) clearTimeout(swapTimer);
    };
  }, [tiles.length]);

  const currentTile = tiles[activeIndex % tiles.length] ?? tiles[0];

  return (
    <div className="relative w-full max-w-[420px] lg:ml-auto select-none">
      {/* Subtle architectural frame corners */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-2 -left-2 w-4 h-4 border-t border-l border-[#383B42]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-2 -right-2 w-4 h-4 border-b border-r border-[#B51F32]/70"
      />

      <div className="relative bg-[#0D0E10]/90 backdrop-blur-md border border-[#24262B] p-4 sm:p-5">
        {/* Top editorial bar */}
        <div className="flex items-center justify-between gap-2 pb-3.5 mb-4 border-b border-[#24262B]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-6 h-6 bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
              <ShatterLogo size="xs" interactive={false} />
            </span>
            <span className="font-poster text-xs tracking-[0.2em] uppercase text-[#F2F1ED] truncate">
              {BRAND.hubName}
            </span>
          </div>
          <span className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.2em] text-[#92949A] shrink-0">
            <span className="w-1.5 h-1.5 bg-[#B51F32]" aria-hidden="true" />
            AUTO-DETECT
          </span>
        </div>

        {/* 2x2 Editorial Plate Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {loading && games.length === 0
            ? Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-square bg-[#141518] border border-[#24262B] animate-pulse"
                />
              ))
            : tiles.map((tile, idx) => {
                const isOn = idx === activeIndex % tiles.length;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => {
                      if (tile.game && onSelectGame) {
                        onSelectGame(tile.game);
                      } else if (onOpenGames) {
                        onOpenGames();
                      }
                    }}
                    className={`group relative aspect-square overflow-hidden border transition-all duration-300 cursor-pointer bg-[#141518] ${
                      isOn
                        ? 'border-[#F2F1ED]'
                        : 'border-[#24262B] opacity-55 hover:opacity-100 hover:border-[#666A73]'
                    }`}
                    data-cursor="image"
                  >
                    <img
                      src={tile.iconUrl}
                      alt={tile.name}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      onError={(e) => {
                        const fallback = getLocalGameIcon(tile.id);
                        if (!e.currentTarget.src.endsWith(fallback)) {
                          e.currentTarget.src = fallback;
                        }
                      }}
                      className={`w-full h-full object-cover transition-all duration-500 ${
                        isOn
                          ? 'grayscale-[30%] contrast-[1.06] scale-[1.02]'
                          : 'grayscale contrast-[1.08] group-hover:grayscale-0 group-hover:scale-105'
                      }`}
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-[#08090B] via-[#08090B]/70 to-transparent">
                      <span className="block font-mono text-[9px] uppercase tracking-[0.14em] text-[#F2F1ED] truncate text-left">
                        {tile.name}
                      </span>
                    </div>
                    <span className="absolute top-2 left-2 font-mono text-[9px] tracking-[0.12em] text-[#D8D8D5]/80">
                      0{idx + 1}
                    </span>
                    {isOn && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2.5 right-2.5 w-1.5 h-1.5 bg-[#B51F32]"
                      />
                    )}
                  </button>
                );
              })}
        </div>

        {/* Bottom detected strip */}
        {currentTile && (
          <div
            className={`mt-4 flex items-center gap-3 p-3 bg-[#141518] border border-[#24262B] transition-all duration-300 ${
              switching ? 'opacity-40 translate-y-1' : 'opacity-100 translate-y-0'
            }`}
          >
            <img
              src={currentTile.iconUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => {
                const fallback = getLocalGameIcon(currentTile.id);
                if (!e.currentTarget.src.endsWith(fallback)) {
                  e.currentTarget.src = fallback;
                }
              }}
              className="w-9 h-9 object-cover border border-[#24262B] grayscale-[40%] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.2em] text-[#92949A]">
                <span
                  aria-hidden="true"
                  className={`inline-block w-1 h-1 ${loaded ? 'bg-[#B51F32]' : 'bg-[#666A73]'}`}
                />
                {loaded ? 'MODULE READY' : 'DETECTING'}
              </span>
              <span className="block text-xs font-medium tracking-[0.02em] text-[#F2F1ED] truncate mt-0.5">
                {currentTile.name}
              </span>
            </div>
            <span
              className={`w-6 h-6 border flex items-center justify-center shrink-0 transition-colors ${
                loaded
                  ? 'border-[#F2F1ED]/40 text-[#F2F1ED]'
                  : 'border-[#24262B] text-[#666A73]'
              }`}
            >
              <Check size={12} strokeWidth={2} aria-hidden="true" />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
