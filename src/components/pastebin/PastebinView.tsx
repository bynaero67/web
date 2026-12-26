import { useCallback, useEffect, useState } from 'react';
import { Compass, FolderCode, Plus } from 'lucide-react';
import { cn } from '../../lib/designSystem';
import { parsePastebinRoute, type PastebinSubRoute } from '../../lib/routes';
import type { NaeroUser } from '../../types/naero';
import { Button } from '../ui/Button';
import { PastebinDashboard } from './PastebinDashboard';
import { PastebinEditorPage } from './PastebinEditorPage';
import { PastebinExplorePage } from './PastebinExplorePage';
import { PastebinViewerPage } from './PastebinViewerPage';

interface PastebinViewProps {
  user: NaeroUser | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  embedded?: boolean;
  onExit?: () => void;
}

export function PastebinView({
  user,
  onOpenAuth,
  embedded = false,
  onExit,
}: PastebinViewProps) {
  const [subRoute, setSubRoute] = useState<PastebinSubRoute>(() =>
    embedded ? { view: 'dashboard' } : parsePastebinRoute(window.location.pathname)
  );

  useEffect(() => {
    if (embedded) return;
    const onPopState = () => {
      setSubRoute(parsePastebinRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [embedded]);

  const navigateSub = useCallback(
    (path: string) => {
      const next = parsePastebinRoute(path);
      if (!embedded && window.location.pathname !== path) {
        window.history.pushState(null, '', path);
      }
      setSubRoute(next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [embedded]
  );

  // Public standalone mode: only render shared individual /paste/:slug viewer
  if (!embedded) {
    const slug = subRoute.view === 'view' ? subRoute.slug : '';
    const goHome = () => {
      if (onExit) {
        onExit();
        return;
      }
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    };

    return (
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-10">
        {slug ? (
          <PastebinViewerPage
            slug={slug}
            user={user}
            onBack={goHome}
            onEdit={() => {
              window.location.href = '/fortress/pastebin';
            }}
            onOpenPaste={(nextSlug) => navigateSub(`/paste/${nextSlug}`)}
            onDeleted={goHome}
          />
        ) : (
          <div className="border border-[#24262B] bg-[#0D0E10] p-10 text-center space-y-4">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#92949A]">
              Paste not found
            </p>
            <Button variant="secondary" size="sm" onClick={goHome}>
              Return Home
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar (Fortress Admin only) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24262B] pb-4">
        <div className="inline-flex items-center border border-[#24262B] bg-[#0D0E10]">
          <button
            type="button"
            onClick={() => navigateSub('/pastebin')}
            className={cn(
              'h-9 px-4 inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] transition-colors cursor-pointer whitespace-nowrap',
              subRoute.view === 'dashboard'
                ? 'bg-[#F2F1ED] text-[#08090B] font-medium'
                : 'text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21]'
            )}
          >
            <FolderCode className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Library</span>
          </button>
          <button
            type="button"
            onClick={() => navigateSub('/pastebin/explore')}
            className={cn(
              'h-9 px-4 inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] transition-colors cursor-pointer whitespace-nowrap border-l border-[#24262B]',
              subRoute.view === 'explore'
                ? 'bg-[#F2F1ED] text-[#08090B] font-medium'
                : 'text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21]'
            )}
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Explore</span>
          </button>
        </div>

        {subRoute.view !== 'new' && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigateSub('/pastebin/new')}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Paste</span>
          </Button>
        )}
      </div>

      {subRoute.view === 'dashboard' && (
        <PastebinDashboard
          user={user}
          onOpenAuth={onOpenAuth}
          onCreateNew={() => navigateSub('/pastebin/new')}
          onOpenExplore={() => navigateSub('/pastebin/explore')}
          onOpenPaste={(slug) => navigateSub(`/paste/${slug}`)}
          onEditPaste={(id) => navigateSub(`/pastebin/edit/${id}`)}
        />
      )}

      {subRoute.view === 'explore' && (
        <PastebinExplorePage
          onOpenPaste={(slug) => navigateSub(`/paste/${slug}`)}
          onCreateNew={() => navigateSub('/pastebin/new')}
        />
      )}

      {subRoute.view === 'new' && (
        <PastebinEditorPage
          mode="new"
          user={user}
          onOpenAuth={onOpenAuth}
          onBack={() => navigateSub('/pastebin')}
          onSaved={(paste) => navigateSub(`/paste/${paste.rawSlug}`)}
        />
      )}

      {subRoute.view === 'edit' && (
        <PastebinEditorPage
          mode="edit"
          editId={subRoute.id}
          user={user}
          onOpenAuth={onOpenAuth}
          onBack={() => navigateSub('/pastebin')}
          onSaved={(paste) => navigateSub(`/paste/${paste.rawSlug}`)}
        />
      )}

      {subRoute.view === 'view' && (
        <PastebinViewerPage
          slug={subRoute.slug}
          user={user}
          onBack={() => navigateSub('/pastebin')}
          onEdit={(id) => navigateSub(`/pastebin/edit/${id}`)}
          onOpenPaste={(nextSlug) => navigateSub(`/paste/${nextSlug}`)}
          onDeleted={() => navigateSub('/pastebin')}
        />
      )}
    </div>
  );
}
