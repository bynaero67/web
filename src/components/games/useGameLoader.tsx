import { useCallback, useState } from 'react';
import { Eye, FolderTree } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { getLocalGameIcon } from '../../lib/defaultGames';
import type { NaeroGame } from '../../types/naero';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Overlay';
import { useToast } from '../ui/Toast';
import type { GameLoadPhase } from './GameCard';

export interface LoadedGamePayload {
  ready: boolean;
  game: NaeroGame;
  checksum: string;
  loadedAt: string;
}

function formatCompactCount(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K`;
  return String(num);
}

export function useGameLoader(_onOpenLoader?: () => void) {
  void _onOpenLoader;
  const [phases, setPhases] = useState<Record<string, GameLoadPhase>>({});
  const [loadedPayload, setLoadedPayload] = useState<LoadedGamePayload | null>(null);
  const { toast, updateToast } = useToast();

  const triggerLoad = useCallback(
    async (game: NaeroGame) => {
      if (phases[game.id] === 'loading-label' || phases[game.id] === 'loading-game') {
        return;
      }

      setPhases((prev) => ({ ...prev, [game.id]: 'loading-label' }));

      const toastId = toast({
        type: 'loading',
        title: `Inspecting ${game.name}`,
        description: 'Checking module details and compatibility...',
        dedupeKey: `load-${game.id}`,
      });

      const minLabelTimer = new Promise((resolve) => setTimeout(resolve, 420));
      const minTransitionTimer = new Promise((resolve) => setTimeout(resolve, 900));

      const fetchPromise = apiFetch<LoadedGamePayload & { error?: string }>(
        `/api/roblox/games/${encodeURIComponent(game.id)}/load`,
        { method: 'POST' }
      );

      await minLabelTimer;
      setPhases((prev) => ({ ...prev, [game.id]: 'loading-game' }));

      const [res] = await Promise.all([fetchPromise, minTransitionTimer]);

      if (res.ok && res.data.ready && res.data.game) {
        setPhases((prev) => ({ ...prev, [game.id]: 'idle' }));
        setLoadedPayload(res.data);
        updateToast(toastId, {
          type: 'success',
          title: `${res.data.game.name} Ready`,
          description: 'Module details loaded.',
        });
      } else {
        setPhases((prev) => ({ ...prev, [game.id]: 'error' }));
        updateToast(toastId, {
          type: 'error',
          title: `Failed to load ${game.name}`,
          description: res.data.error || 'Unable to reach module endpoint.',
        });
        setTimeout(() => {
          setPhases((prev) => ({ ...prev, [game.id]: 'idle' }));
        }, 1600);
      }
    },
    [phases, toast, updateToast]
  );

  const LoadedGameModal = () => {
    if (!loadedPayload) return null;

    return (
      <Dialog
        open={Boolean(loadedPayload)}
        onClose={() => setLoadedPayload(null)}
        title={loadedPayload.game.name}
        subtitle={`${loadedPayload.game.category} · Checksum ${loadedPayload.checksum}`}
      >
        <div className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 aspect-square overflow-hidden bg-[#141518] border border-[#24262B] shrink-0 flex items-center justify-center">
              {loadedPayload.game.category === 'Tools' ? (
                loadedPayload.game.id === 'naero-explorer' ? (
                  <FolderTree className="w-6 h-6 text-[#F2F1ED] stroke-[1.5]" aria-hidden="true" />
                ) : (
                  <Eye className="w-6 h-6 text-[#F2F1ED] stroke-[1.5]" aria-hidden="true" />
                )
              ) : (
                <img
                  src={loadedPayload.game.iconUrl || getLocalGameIcon(loadedPayload.game.id)}
                  alt={loadedPayload.game.name}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const fallback = getLocalGameIcon(loadedPayload.game.id);
                    if (!e.currentTarget.src.endsWith(fallback)) {
                      e.currentTarget.src = fallback;
                    }
                  }}
                  className="w-full h-full object-cover grayscale-[25%]"
                />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#92949A]">
                Included Modules
              </p>
              <p className="mt-1 text-xs text-[#D8D8D5] leading-relaxed font-light">
                {loadedPayload.game.features.join(' · ')}
              </p>
            </div>
          </div>

          {loadedPayload.game.category !== 'Tools' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#08090B] border border-[#24262B] p-3">
                <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73]">
                  Active Players
                </p>
                <p className="mt-1 font-mono text-sm text-[#F2F1ED] tabular-nums">
                  {formatCompactCount(loadedPayload.game.playing)}
                </p>
              </div>
              <div className="bg-[#08090B] border border-[#24262B] p-3">
                <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73]">
                  Total Visits
                </p>
                <p className="mt-1 font-mono text-sm text-[#F2F1ED] tabular-nums">
                  {formatCompactCount(loadedPayload.game.visits)}
                </p>
              </div>
            </div>
          )}

          {loadedPayload.game.executors.length > 0 && (
            <div className="bg-[#08090B] border border-[#24262B] p-4">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73] mb-2">
                Supported Executors
              </p>
              <p className="font-mono text-[11px] text-[#D8D8D5] leading-relaxed">
                {loadedPayload.game.executors.join(' · ')}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end pt-1">
            <Button variant="secondary" size="sm" onClick={() => setLoadedPayload(null)}>
              <span>Close</span>
            </Button>
          </div>
        </div>
      </Dialog>
    );
  };

  return { phases, triggerLoad, LoadedGameModal };
}
