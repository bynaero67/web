import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { AuthView } from './components/auth/AuthView';
import { FortressConsole } from './components/fortress/FortressConsole';
import { HomeView } from './components/home/HomeView';
import { BrowserCheckGate } from './components/layout/BrowserCheckGate';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { Navbar } from './components/layout/Navbar';
import { ClaimView } from './components/pages/ClaimView';
import { DashboardView } from './components/pages/DashboardView';
import { DiscordView } from './components/pages/DiscordView';
import { FaqView } from './components/pages/FaqView';
import { GamesView } from './components/pages/GamesView';
import { GetAccessView } from './components/pages/GetAccessView';
import { KeysView } from './components/pages/KeysView';
import { LegalView } from './components/pages/LegalView';
import { LoaderView } from './components/pages/LoaderView';
import { NotFoundView } from './components/pages/NotFoundView';
import { StatusView } from './components/pages/StatusView';
import { UpdatesView } from './components/pages/UpdatesView';
import { VerifyView } from './components/pages/VerifyView';
import { PastebinView } from './components/pastebin/PastebinView';
import { SupportFormModal } from './components/support/SupportFormModal';
import { ToastProvider, useToast } from './components/ui/Toast';
import { ToggleStyleProvider } from './components/toggles/ToggleStyleContext';
import { EditorialCursor, ScrollProgressRail } from './components/motion/InteractionSystem';
import { AmbientSpotlight } from './components/motion/FloatingEditorial';
import {
  apiFetch,
  clearSavedSessionAuth,
  getLastAuthMethod,
  saveLastAuthMethod,
} from './lib/api';
import { BRAND } from './lib/brand';
import { DEFAULT_GAMES, getLocalGameIcon } from './lib/defaultGames';
import { NAERO_TOKENS } from './lib/designSystem';
import { buildPathForRoute, parsePathname, resolveAuthModeFromPath } from './lib/routes';
import type { AppTab, FortressSection, NaeroGame, NaeroUser } from './types/naero';

function NaeroShell() {
  const [routeState, setRouteState] = useState<{
    tab: AppTab;
    fortressSection: FortressSection;
  }>(() => parsePathname(window.location.pathname));
  const [returnTabAfterAuth, setReturnTabAfterAuth] = useState<AppTab>('keys');
  const [user, setUser] = useState<NaeroUser | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [games, setGames] = useState<NaeroGame[]>(DEFAULT_GAMES);
  const [gamesLoading, setGamesLoading] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>(() =>
    resolveAuthModeFromPath(window.location.pathname)
  );
  const [supportOpen, setSupportOpen] = useState(false);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const activeTab = routeState.tab;
  const fortressSection = routeState.fortressSection;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('resetToken');
    if (token) {
      setResetToken(token);
      setRouteState({ tab: 'auth', fortressSection: 'overview' });
      return;
    }
    if (
      params.get('discordError') ||
      params.get('discordProviderToken') ||
      params.get('discordSupabaseToken')
    ) {
      setRouteState({ tab: 'auth', fortressSection: 'overview' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRouteState(parsePathname(window.location.pathname));
      setAuthInitialMode(resolveAuthModeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (activeTab === 'not-found') return;
    const titles: Record<Exclude<AppTab, 'not-found'>, string> = {
      home: `${BRAND.name} · ${BRAND.headlineTop} ${BRAND.headlineMuted}`,
      games: `Games — ${BRAND.name}`,
      keys: `Keys — ${BRAND.name}`,
      dashboard: `Dashboard — ${BRAND.name}`,
      loader: `Loader — ${BRAND.name}`,
      pastebin: `Paste — ${BRAND.name}`,
      discord: `Discord — ${BRAND.name}`,
      status: `Status & Compatibility — ${BRAND.name}`,
      updates: `Updates — ${BRAND.name}`,
      faq: `FAQ & Troubleshooting — ${BRAND.name}`,
      terms: `Terms of Service — ${BRAND.name}`,
      privacy: `Privacy Policy — ${BRAND.name}`,
      auth: `Sign in — ${BRAND.name}`,
      'get-access': `Get Access — ${BRAND.name}`,
      verify: `Verify — ${BRAND.name}`,
      claim: `Claim Key — ${BRAND.name}`,
      fortress: `Fortress Admin — ${BRAND.name}`,
    };
    document.title = titles[activeTab];
  }, [activeTab]);

  const persistUserAuthMethod = useCallback((nextUser: NaeroUser | null) => {
    if (!nextUser?.lastAuthProvider) return;
    if (nextUser.lastAuthProvider === 'discord') {
      const prev = getLastAuthMethod();
      const prevDiscord = prev?.provider === 'discord' ? prev : null;
      saveLastAuthMethod('discord', {
        displayName: nextUser.discord?.displayName || prevDiscord?.displayName || nextUser.username,
        username: nextUser.discord?.username ?? prevDiscord?.username ?? null,
        avatarUrl: nextUser.discord?.avatarUrl ?? prevDiscord?.avatarUrl ?? null,
        highestRole: nextUser.discord?.highestRole
          ? {
              name: nextUser.discord.highestRole.name,
              colorHex: nextUser.discord.highestRole.colorHex,
            }
          : (prevDiscord?.highestRole ?? null),
      });
    } else {
      saveLastAuthMethod('email', {
        displayName: nextUser.username,
        username: null,
        avatarUrl: null,
        highestRole: null,
      });
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const sessionRes = await apiFetch<{ user: NaeroUser | null }>('/api/auth/session');
    if (sessionRes.ok) {
      const nextUser = sessionRes.data.user ?? null;
      setUser(nextUser);
      persistUserAuthMethod(nextUser);
    }
  }, [persistUserAuthMethod]);

  useEffect(() => {
    clearSavedSessionAuth();
    let active = true;
    const loadInitialData = async () => {
      const [sessionRes, gamesRes] = await Promise.all([
        apiFetch<{ user: NaeroUser | null }>('/api/auth/session'),
        apiFetch<{ games: NaeroGame[] }>('/api/roblox/games'),
      ]);

      if (!active) return;
      if (sessionRes.ok) {
        const nextUser = sessionRes.data.user ?? null;
        setUser(nextUser);
        persistUserAuthMethod(nextUser);
      }
      if (gamesRes.ok && Array.isArray(gamesRes.data.games) && gamesRes.data.games.length > 0) {
        setGames(
          gamesRes.data.games.map((g) => ({
            ...g,
            iconUrl: g.category === 'Tools' ? null : g.iconUrl || getLocalGameIcon(g.id),
          }))
        );
      }
      setGamesLoading(false);
    };

    void loadInitialData();
    return () => {
      active = false;
    };
  }, [persistUserAuthMethod]);

  const navigateTo = useCallback(
    (tab: AppTab, section: FortressSection = 'overview') => {
      const targetPath = buildPathForRoute(tab, section);
      if (window.location.pathname !== targetPath || window.location.search) {
        window.history.pushState(null, '', targetPath);
      }
      setRouteState({ tab, fortressSection: section });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      navigateTo(tab, tab === 'fortress' ? fortressSection : 'overview');
    },
    [fortressSection, navigateTo]
  );

  const handleSelectFortressSection = useCallback(
    (section: FortressSection) => {
      navigateTo('fortress', section);
    },
    [navigateTo]
  );

  const handleOpenAuth = useCallback(
    (nextTab: AppTab = 'keys', initialMode: 'login' | 'register' = 'login') => {
      setReturnTabAfterAuth(nextTab);
      setAuthInitialMode(initialMode);
      navigateTo('auth');
    },
    [navigateTo]
  );

  const handleLogout = useCallback(async () => {
    setLoggingOut(true);
    await apiFetch('/api/auth/logout', { method: 'POST' });
    clearSavedSessionAuth();
    setUser(null);
    setLoggingOut(false);
    toast({
      type: 'info',
      title: 'Signed Out',
      description: 'Your session has been closed.',
    });
  }, [toast]);

  const handleAuthSuccess = useCallback(
    (authenticatedUser: NaeroUser) => {
      setUser(authenticatedUser);
      persistUserAuthMethod(authenticatedUser);
      setResetToken(null);
      const destination =
        returnTabAfterAuth === 'fortress' ||
        (authenticatedUser.isAdmin && returnTabAfterAuth === 'home')
          ? 'fortress'
          : returnTabAfterAuth || 'keys';
      navigateTo(destination, 'overview');
    },
    [navigateTo, persistUserAuthMethod, returnTabAfterAuth]
  );

  if (activeTab === 'fortress') {
    return (
      <ErrorBoundary
        fullScreen
        resetKey={`fortress:${fortressSection}`}
        onGoHome={() => navigateTo('home')}
      >
        <FortressConsole
          user={user}
          section={fortressSection}
          onSelectSection={handleSelectFortressSection}
          onExitFortress={() => navigateTo('home')}
          onOpenAuth={() => handleOpenAuth('fortress')}
          onLogout={handleLogout}
          onRefreshSession={refreshSession}
        />
      </ErrorBoundary>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#08090B] text-[#F2F1ED]">
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        user={user}
        onOpenAuth={() => handleOpenAuth('home')}
        onOpenFortress={() => navigateTo('fortress', 'overview')}
        onLogout={handleLogout}
        loggingOut={loggingOut}
      />

      <main className="flex-1">
        <ErrorBoundary resetKey={`${activeTab}:${fortressSection}`} onGoHome={() => navigateTo('home')}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={shouldReduce ? false : { opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: NAERO_TOKENS.easing.exit } }}
              transition={{ duration: shouldReduce ? 0 : 0.2, ease: NAERO_TOKENS.easing.enter }}
            >
              {activeTab === 'home' && (
                <HomeView
                  games={games}
                  gamesLoading={gamesLoading}
                  onNavigate={handleSelectTab}
                  onOpenSupport={() => setSupportOpen(true)}
                />
              )}
              {activeTab === 'games' && (
                <GamesView
                  games={games}
                  loading={gamesLoading}
                  onOpenLoader={() => handleSelectTab('loader')}
                />
              )}
              {activeTab === 'keys' && (
                <KeysView
                  user={user}
                  onOpenAuth={() => handleOpenAuth('keys')}
                  onNavigate={handleSelectTab}
                  onOpenGetAccess={() => handleSelectTab('get-access')}
                />
              )}
              {activeTab === 'dashboard' && (
                <DashboardView
                  user={user}
                  onOpenAuth={(mode = 'login') => handleOpenAuth('dashboard', mode)}
                  onNavigate={handleSelectTab}
                  onRefreshSession={refreshSession}
                />
              )}
              {activeTab === 'get-access' && (
                <GetAccessView
                  user={user}
                  onOpenAuth={() => handleOpenAuth('get-access')}
                  onNavigate={handleSelectTab}
                />
              )}
              {activeTab === 'verify' && <VerifyView onNavigate={handleSelectTab} />}
              {activeTab === 'claim' && <ClaimView onNavigate={handleSelectTab} />}
              {activeTab === 'loader' && <LoaderView onNavigate={handleSelectTab} />}
              {activeTab === 'pastebin' && (
                <PastebinView
                  user={user}
                  onOpenAuth={(mode = 'login') => handleOpenAuth('pastebin', mode)}
                  onExit={() => handleSelectTab('home')}
                />
              )}
              {activeTab === 'discord' && <DiscordView onNavigate={handleSelectTab} />}
              {activeTab === 'status' && (
                <StatusView games={games} onNavigate={handleSelectTab} />
              )}
              {activeTab === 'updates' && <UpdatesView onNavigate={handleSelectTab} />}
              {activeTab === 'faq' && <FaqView onNavigate={handleSelectTab} />}
              {activeTab === 'terms' && (
                <LegalView mode="terms" onNavigate={handleSelectTab} />
              )}
              {activeTab === 'privacy' && (
                <LegalView mode="privacy" onNavigate={handleSelectTab} />
              )}
              {activeTab === 'auth' && (
                <AuthView
                  initialMode={authInitialMode}
                  initialResetToken={resetToken}
                  onAuthSuccess={handleAuthSuccess}
                  onCancel={() => {
                    setResetToken(null);
                    handleSelectTab('home');
                  }}
                />
              )}
              {activeTab === 'not-found' && (
                <NotFoundView
                  attemptedPath={window.location.pathname}
                  onNavigate={handleSelectTab}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </ErrorBoundary>
      </main>

      {activeTab !== 'not-found' && activeTab !== 'home' && (
        <footer className="border-t border-[#24262B] bg-[#08090B]">
          <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10 py-10 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex flex-col gap-1 text-center md:text-left">
              <div className="flex items-center justify-center md:justify-start gap-3">
                <span className="font-display text-xs font-medium uppercase tracking-[0.2em] text-[#F2F1ED]">
                  {BRAND.studioName}
                </span>
                <span aria-hidden="true" className="w-1 h-1 bg-[#B51F32]" />
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#666A73]">
                  RUNTIME
                </span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73]">
                Scripting Platform · Not affiliated with Roblox
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A]">
              <button type="button" onClick={() => handleSelectTab('games')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">Archive</button>
              <button type="button" onClick={() => handleSelectTab('loader')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">Loader</button>
              <button type="button" onClick={() => handleSelectTab('status')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">Status</button>
              <button type="button" onClick={() => handleSelectTab('updates')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">Updates</button>
              <button type="button" onClick={() => handleSelectTab('faq')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">FAQ</button>
              <button type="button" onClick={() => handleSelectTab('discord')} className="hover:text-[#F2F1ED] pb-link-underline transition-colors cursor-pointer whitespace-nowrap">Community</button>
              <span aria-hidden="true" className="hidden sm:inline text-[#24262B]">|</span>
              <button type="button" onClick={() => handleSelectTab('terms')} className="hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap">Terms</button>
              <button type="button" onClick={() => handleSelectTab('privacy')} className="hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap">Privacy</button>
            </div>
          </div>
        </footer>
      )}
      <SupportFormModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        user={user}
      />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary fullScreen>
        <ToastProvider>
          <ToggleStyleProvider>
            <ScrollProgressRail />
            <AmbientSpotlight />
            <EditorialCursor />
            <BrowserCheckGate />
            <NaeroShell />
          </ToggleStyleProvider>
        </ToastProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
