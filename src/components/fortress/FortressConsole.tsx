import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Braces,
  ChevronLeft,
  ChevronRight,
  Code2,
  FileCode2,
  FolderTree,
  HardDrive,
  Hash,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  Link2,
  ListChecks,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  PlugZap,
  Radio,
  RefreshCw,
  ScrollText,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { FortressSection, NaeroUser } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';
import { Button } from '../ui/Button';
import { Input, SearchBar } from '../ui/Controls';
import { useToast } from '../ui/Toast';
import { FortressAnalyticsPanel } from './FortressAnalyticsPanel';
import { FortressCoreServicesCard } from './FortressCoreServicesCard';
import {
  FortressKeyGeneratorPanel,
  FortressKeysManagementPanel,
  FortressKeyValidatorPanel,
} from './FortressKeysPanel';
import { FortressGetKeyPanel } from './FortressGetKeyPanel';
import { FortressBotPanel } from './FortressBotPanel';
import { FortressInvitePanel } from './FortressInvitePanel';
import { FortressTelegramPanel } from './FortressTelegramPanel';
import { FortressLoaderPanel } from './FortressLoaderPanel';
import { FortressHostingPanel } from './FortressHostingPanel';
import { PastebinView } from '../pastebin/PastebinView';
import { FortressLogsPanel } from './FortressLogsPanel';
import { FortressGameLoadersPanel } from './FortressGameLoadersPanel';
import { FortressImageEditorPanel } from './FortressImageEditorPanel';
import { FortressMediaHostPanel } from './FortressMediaHostPanel';
import { FortressObfuscatorPanel } from './FortressObfuscatorPanel';
import { FortressUsersPanel } from './FortressUsersPanel';
import { FortressSupportPanel } from './FortressSupportPanel';
import { FortressDcSupportPanel } from './FortressDcSupportPanel';
import { ComponentLabView } from '../pages/ComponentLabView';
import { FortressNumberLab } from './FortressNumberLab';
import { FortressSettingsPanel } from './FortressSettingsPanel';
import { FortressNotificationsPanel } from './FortressNotificationsPanel';
import { NotificationCenter } from '../notifications/NotificationCenter';
import {
  FortressCheckpointsPanel,
  FortressLootlabsAndSettingsPanel,
  FortressVerificationMonitorPanel,
} from './FortressVerificationPanel';
import { FortressProviderConfigPanel } from './FortressProviderConfigPanel';
import { FortressRbxBridgePanel } from './rbx-bridge/FortressRbxBridge';

interface FortressStatusResponse {
  authenticated: boolean;
  isAdmin: boolean;
  role: string | null;
  bootstrapAvailable: boolean;
  canCurrentUserBootstrap: boolean;
}

interface FortressConsoleProps {
  user: NaeroUser | null;
  section: FortressSection;
  onSelectSection: (section: FortressSection) => void;
  onExitFortress: () => void;
  onOpenAuth: () => void;
  onLogout: () => Promise<void>;
  onRefreshSession: () => Promise<void>;
}

type NavGroup = 'Telemetry' | 'Licensing' | 'Access Flow' | 'Integrations' | 'Runtime & Audit';

const SIDEBAR_ITEMS: Array<{
  id: FortressSection;
  label: string;
  group: NavGroup;
  icon: typeof LayoutDashboard;
  iconUrl?: string;
}> = [
  { id: 'overview', label: 'Overview', group: 'Telemetry', icon: LayoutDashboard },
  { id: 'analytics', label: 'Analytics', group: 'Telemetry', icon: BarChart3 },
  { id: 'keys', label: 'Keys', group: 'Licensing', icon: KeyRound },
  { id: 'key-generator', label: 'Key Generator', group: 'Licensing', icon: Sparkles },
  { id: 'key-validator', label: 'Key Validator', group: 'Licensing', icon: ShieldCheck },
  { id: 'get-key', label: 'Get Key', group: 'Licensing', icon: Link2 },
  { id: 'users', label: 'Users', group: 'Licensing', icon: Users },
  { id: 'verification', label: 'Verification', group: 'Access Flow', icon: Activity },
  { id: 'checkpoints', label: 'Checkpoints', group: 'Access Flow', icon: ListChecks },
  { id: 'lootlabs', label: 'LootLabs', group: 'Access Flow', icon: Link2, iconUrl: '/assets/providers/lootlabs.png' },
  { id: 'linkvertise', label: 'Linkvertise', group: 'Access Flow', icon: Link2, iconUrl: '/assets/providers/linkvertise.png' },
  { id: 'workink', label: 'Work.ink', group: 'Access Flow', icon: Link2, iconUrl: '/assets/providers/workink.png' },
  { id: 'rbx-bridge', label: 'RBX Bridge', group: 'Integrations', icon: PlugZap },
  { id: 'mcp-studio', label: 'MCP Studio', group: 'Integrations', icon: Sparkles },
  { id: 'rbx-bridge-editor', label: 'Roblox Editor', group: 'Integrations', icon: Code2 },
  { id: 'rbx-bridge-sessions', label: 'Sessions', group: 'Integrations', icon: Radio },
  { id: 'rbx-bridge-logs', label: 'Activity Logs', group: 'Integrations', icon: ScrollText },
  { id: 'rbx-bridge-config', label: 'Configuration', group: 'Integrations', icon: SlidersHorizontal },
  { id: 'loader', label: 'Loader Overview', group: 'Runtime & Audit', icon: Terminal },
  { id: 'loader-editor', label: 'Loader Editor', group: 'Runtime & Audit', icon: Code2 },
  { id: 'game-loaders', label: 'Game & Tool Loaders', group: 'Runtime & Audit', icon: FolderTree },
  { id: 'hosting', label: 'Hosting', group: 'Runtime & Audit', icon: FileCode2 },
  { id: 'pastebin', label: 'Pastebin', group: 'Runtime & Audit', icon: Braces },
  { id: 'obfuscator', label: 'Obfuscator', group: 'Runtime & Audit', icon: Shield },
  { id: 'media-host', label: 'Media Host', group: 'Runtime & Audit', icon: HardDrive },
  { id: 'image-editor', label: 'Image Editor', group: 'Runtime & Audit', icon: ImageIcon },
  { id: 'discord-bot', label: 'Discord Bot', group: 'Runtime & Audit', icon: Bot },
  { id: 'invite', label: 'INVITE', group: 'Runtime & Audit', icon: UserPlus },
  { id: 'telegram-bot', label: 'Telegram Bot', group: 'Runtime & Audit', icon: Send },
  { id: 'support', label: 'Support', group: 'Runtime & Audit', icon: Inbox },
  { id: 'dc-support', label: 'Support Reports', group: 'Runtime & Audit', icon: MessageSquare },
  { id: 'notifications', label: 'Notifications', group: 'Runtime & Audit', icon: Bell },
  { id: 'component-lab', label: 'Component Lab', group: 'Runtime & Audit', icon: Layers },
  { id: 'number-lab', label: 'Number Lab', group: 'Runtime & Audit', icon: Hash },
  { id: 'settings', label: 'Settings', group: 'Runtime & Audit', icon: Settings },
  { id: 'logs', label: 'Activity Logs', group: 'Runtime & Audit', icon: ScrollText },
];

const NAV_GROUPS: NavGroup[] = ['Telemetry', 'Licensing', 'Access Flow', 'Integrations', 'Runtime & Audit'];

export function FortressConsole({
  user,
  section,
  onSelectSection,
  onExitFortress,
  onOpenAuth,
  onLogout,
  onRefreshSession,
}: FortressConsoleProps) {
  const [status, setStatus] = useState<FortressStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [bootstrapping, setBootstrapping] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('naero_fortress_sidebar_collapsed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandIndex, setCommandIndex] = useState(0);
  const searchInputWrapRef = useRef<HTMLDivElement | null>(null);
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.discord?.avatarUrl]);

  const loadStatus = useCallback(async () => {
    setChecking(true);
    setStatusError(null);
    const res = await apiFetch<FortressStatusResponse & { error?: string }>('/api/fortress/status');
    if (res.ok) {
      setStatus(res.data);
    } else {
      setStatusError(res.data?.error || 'Could not verify Fortress clearance with the server.');
      setStatus({
        authenticated: false,
        isAdmin: false,
        role: null,
        bootstrapAvailable: false,
        canCurrentUserBootstrap: false,
      });
    }
    setChecking(false);
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus, user?.id, user?.isAdmin]);

  // Close listeners handled directly inside NotificationCenter popover

  // Press Cmd/Ctrl+K to open the quick-jump command palette, or / to focus sidebar filter
  useEffect(() => {
    if (!status?.isAdmin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
        setCommandQuery('');
        setCommandIndex(0);
        return;
      }
      if (!inField && !target?.closest('.cm-editor') && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }
      if (!inField && e.key === '/') {
        e.preventDefault();
        const input = searchInputWrapRef.current?.querySelector('input');
        input?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [status?.isAdmin]);

  useEffect(() => {
    try {
      window.localStorage.setItem('naero_fortress_sidebar_collapsed_v1', sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!commandOpen) return;
    const id = window.setTimeout(() => commandInputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [commandOpen]);

  const filteredNav = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return SIDEBAR_ITEMS;
    return SIDEBAR_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
    );
  }, [quickSearch]);

  const commandResults = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return SIDEBAR_ITEMS;
    return SIDEBAR_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
    );
  }, [commandQuery]);

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && filteredNav.length > 0 && quickSearch.trim()) {
      e.preventDefault();
      onSelectSection(filteredNav[0].id);
      setQuickSearch('');
    } else if (e.key === 'Escape') {
      setQuickSearch('');
    }
  };

  const handleCommandKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCommandIndex((idx) => (commandResults.length ? (idx + 1) % commandResults.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCommandIndex((idx) =>
        commandResults.length ? (idx - 1 + commandResults.length) % commandResults.length : 0
      );
    } else if (e.key === 'Enter' && commandResults[commandIndex]) {
      e.preventDefault();
      onSelectSection(commandResults[commandIndex].id);
      setCommandOpen(false);
      setCommandQuery('');
    } else if (e.key === 'Escape') {
      setCommandOpen(false);
    }
  };

  const handleBootstrap = async () => {
    setBootstrapping(true);
    const res = await apiFetch<{ initialized?: boolean; error?: string }>(
      '/api/fortress/bootstrap',
      {
        method: 'POST',
        body: JSON.stringify({ bootstrapSecret: bootstrapSecret.trim() || undefined }),
      }
    );
    setBootstrapping(false);
    if (res.ok && res.data.initialized) {
      toast({
        type: 'success',
        title: 'Fortress Initialized',
        description: 'Super Administrator clearance granted.',
      });
      await onRefreshSession();
      await loadStatus();
    } else {
      toast({
        type: 'error',
        title: 'Bootstrap Denied',
        description: res.data.error || 'Unable to claim initial administrator clearance.',
      });
    }
  };

  if (checking) {
    return (
      <div
        data-fortress-shell="true"
        className="fortress-editorial-shell relative min-h-screen bg-[#08090B] flex items-center justify-center p-6 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 pb-fine-grid opacity-50 [mask-image:radial-gradient(ellipse_60%_55%_at_50%_50%,#000_20%,transparent_80%)]"
        />
        <div className="relative bg-[#0D0E10] border border-[#24262B] px-6 py-5 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.16em] text-[#F2F1ED]">
          <ShieldCheck className="w-4 h-4 text-[#B51F32]" />
          <span>Verifying Fortress clearance...</span>
        </div>
      </div>
    );
  }

  // Strict server-enforced access gate for non-admins or unauthenticated visitors
  if (!status?.authenticated || !status.isAdmin) {
    return (
      <div
        data-fortress-shell="true"
        className="fortress-editorial-shell relative min-h-screen bg-[#08090B] flex items-center justify-center px-4 py-12 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 pb-fine-grid opacity-60 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_50%,#000_20%,transparent_80%)]"
        />

        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
          className="relative w-full max-w-md bg-[#0D0E10] border border-[#24262B] p-7 space-y-5 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)]"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-[#B51F32]"
          />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShatterLogo size="sm" interactive={false} />
              <span className="font-poster text-base uppercase tracking-[0.14em] text-[#F2F1ED]">
                Naero Fortress
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#666A73]">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Restricted</span>
            </span>
          </div>

          {statusError && (
            <div className="rounded-xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 p-3.5 flex items-center justify-between gap-3 text-xs text-[#92949A]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#92949A] shrink-0" />
                <span>{statusError}</span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => void loadStatus()}>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {!status?.authenticated ? (
            <>
              <div>
                <h1 className="font-display text-xl font-semibold text-white">
                  Administrator Sign-In Required
                </h1>
                <p className="mt-2 text-xs text-[#D8D8D5] leading-relaxed">
                  Fortress routes require an authenticated session with verified administrator
                  clearance.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Button variant="premium" size="md" className="flex-1" onClick={onOpenAuth}>
                  Sign In to Continue
                </Button>
                <Button variant="secondary" size="md" onClick={onExitFortress}>
                  Return Home
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 p-4 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-[#B51F32] shrink-0 mt-0.5" />
                <div className="text-xs">
                  <p className="font-semibold text-[#B51F32]">403 — Administrator Clearance Required</p>
                  <p className="text-[#B51F32]/75 mt-1 leading-relaxed">
                    Signed in as{' '}
                    <strong className="text-white">
                      {user?.discord?.displayName || user?.username}
                    </strong>
                    , which does not hold a Fortress administrator role.
                  </p>
                </div>
              </div>

              {status.canCurrentUserBootstrap && (
                <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
                  <p className="text-xs font-medium text-white">
                    Initial Fortress Ownership Setup
                  </p>
                  <p className="text-[11px] text-[#666A73] leading-relaxed">
                    No Fortress administrators have been initialized yet. Claim the initial
                    one-time Super Admin role on this verified account.
                  </p>
                  <Input
                    label="Bootstrap Secret (only if configured on server)"
                    type="password"
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    placeholder="Optional FORTRESS_BOOTSTRAP_SECRET"
                  />
                  <Button
                    variant="premium"
                    size="sm"
                    loading={bootstrapping}
                    onClick={() => void handleBootstrap()}
                    className="w-full"
                  >
                    Initialize Super Admin
                  </Button>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <Button variant="secondary" size="sm" onClick={onExitFortress}>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Return to Naero</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void onLogout()}>
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </Button>
              </div>
            </>
          )}
        </motion.div>
      </div>
    );
  }

  const currentNavItem = SIDEBAR_ITEMS.find((i) => i.id === section) ?? SIDEBAR_ITEMS[0];

  const renderSection = () => {
    switch (section) {
      case 'overview':
        return (
          <div className="space-y-6">
            <FortressAnalyticsPanel
              mode="overview"
              onQuickNavigate={(target) => onSelectSection(target)}
            />
            <FortressCoreServicesCard />
          </div>
        );
      case 'analytics':
        return <FortressAnalyticsPanel mode="analytics" />;
      case 'keys':
        return <FortressKeysManagementPanel />;
      case 'key-generator':
        return <FortressKeyGeneratorPanel />;
      case 'key-validator':
        return <FortressKeyValidatorPanel />;
      case 'get-key':
        return <FortressGetKeyPanel />;
      case 'users':
        return <FortressUsersPanel />;
      case 'verification':
        return <FortressVerificationMonitorPanel />;
      case 'checkpoints':
        return <FortressCheckpointsPanel />;
      case 'lootlabs':
        return <FortressLootlabsAndSettingsPanel mode="lootlabs" />;
      case 'linkvertise':
        return <FortressProviderConfigPanel provider="linkvertise" />;
      case 'workink':
        return <FortressProviderConfigPanel provider="workink" />;
      case 'loader':
        return (
          <FortressLoaderPanel
            mode="overview"
            onOpenEditor={() => onSelectSection('loader-editor')}
          />
        );
      case 'loader-editor':
        return (
          <FortressLoaderPanel
            mode="editor"
            onOpenEditor={() => onSelectSection('loader-editor')}
          />
        );
      case 'game-loaders':
        return <FortressGameLoadersPanel />;
      case 'hosting':
        return <FortressHostingPanel />;
      case 'pastebin':
        return <PastebinView user={user} onOpenAuth={onOpenAuth} embedded />;
      case 'obfuscator':
        return (
          <FortressObfuscatorPanel
            onSendToLoaderEditor={() => onSelectSection('loader-editor')}
          />
        );
      case 'media-host':
        return <FortressMediaHostPanel />;
      case 'image-editor':
        return <FortressImageEditorPanel />;
      case 'discord-bot':
        return <FortressBotPanel />;
      case 'invite':
        return <FortressInvitePanel />;
      case 'telegram-bot':
        return <FortressTelegramPanel />;
      case 'support':
        return <FortressSupportPanel />;
      case 'dc-support':
        return <FortressDcSupportPanel />;
      case 'notifications':
        return <FortressNotificationsPanel />;
      case 'component-lab':
        return <ComponentLabView embedded />;
      case 'number-lab':
        return <FortressNumberLab />;
      case 'settings':
        return <FortressSettingsPanel onNavigateSection={(target) => onSelectSection(target)} />;
      case 'logs':
        return <FortressLogsPanel />;
      case 'rbx-bridge':
        return <FortressRbxBridgePanel mode="overview" onNavigateSection={onSelectSection} />;
      case 'mcp-studio':
        return <FortressRbxBridgePanel mode="mcp-studio" onNavigateSection={onSelectSection} />;
      case 'rbx-bridge-editor':
        return <FortressRbxBridgePanel mode="editor" onNavigateSection={onSelectSection} />;
      case 'rbx-bridge-sessions':
        return <FortressRbxBridgePanel mode="sessions" onNavigateSection={onSelectSection} />;
      case 'rbx-bridge-logs':
        return <FortressRbxBridgePanel mode="logs" onNavigateSection={onSelectSection} />;
      case 'rbx-bridge-config':
        return <FortressRbxBridgePanel mode="config" onNavigateSection={onSelectSection} />;
    }
  };

  return (
    <div
      data-fortress-shell="true"
      className="fortress-editorial-shell min-h-screen bg-[#08090B] text-[#F2F1ED] flex relative"
    >
      {/* Subtle Ambient Architectural Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 pb-fine-grid opacity-45 [mask-image:radial-gradient(ellipse_90%_75%_at_50%_0%,#000_12%,transparent_88%)]"
      />

      {/* Desktop Collapsible Editorial Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col border-r border-[#24262B] bg-[#0D0E10] transition-[width] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 sticky top-0 h-screen z-50',
          sidebarCollapsed ? 'w-[70px]' : 'w-64'
        )}
      >
        {/* Edge-anchored Collapse / Expand Toggle */}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
          className="absolute -right-3 top-[19px] z-50 w-6 h-6 border border-[#383B42] bg-[#08090B] text-[#92949A] hover:text-[#F2F1ED] hover:border-[#B51F32] flex items-center justify-center cursor-pointer transition-colors duration-180"
        >
          {sidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>

        {/* Sidebar Brand Header */}
        <div
          className={cn(
            'h-16 border-b border-[#24262B] flex items-center shrink-0 overflow-hidden',
            sidebarCollapsed ? 'justify-center px-0' : 'justify-start px-5'
          )}
        >
          <button
            type="button"
            onClick={() => onSelectSection('overview')}
            title={sidebarCollapsed ? 'Fortress Overview' : undefined}
            className={cn(
              'group flex items-center min-w-0 cursor-pointer',
              sidebarCollapsed ? 'justify-center' : 'gap-3'
            )}
          >
            <span className="w-7 h-7 bg-[#08090B] border border-[#24262B] group-hover:border-[#B51F32] flex items-center justify-center transition-colors shrink-0">
              <ShatterLogo size="xs" interactive={false} />
            </span>
            {!sidebarCollapsed && (
              <div className="text-left min-w-0">
                <span className="font-poster text-sm font-medium uppercase tracking-[0.18em] text-[#F2F1ED] block leading-none whitespace-nowrap">
                  Fortress
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73] block mt-1 whitespace-nowrap">
                  Control / 001
                </span>
              </div>
            )}
          </button>
        </div>

        <nav
          className={cn(
            'flex-1 overflow-y-auto overflow-x-hidden py-4 naero-ui-scroll',
            sidebarCollapsed ? 'px-2 space-y-3' : 'px-3 space-y-5'
          )}
          aria-label="Fortress navigation"
        >
          {NAV_GROUPS.map((groupName, groupIdx) => {
            const items = filteredNav.filter((item) => item.group === groupName);
            if (items.length === 0) return null;
            return (
              <div key={groupName} className="space-y-0.5">
                {sidebarCollapsed ? (
                  groupIdx > 0 && (
                    <div
                      aria-hidden="true"
                      className="mx-auto mb-2 w-6 border-t border-[#24262B]"
                    />
                  )
                ) : (
                  <p className="px-2.5 pb-1.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.2em] text-[#666A73] whitespace-nowrap">
                    0{groupIdx + 1} / {groupName}
                  </p>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectSection(item.id)}
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-label={item.label}
                      className={cn(
                        'group relative flex items-center text-[12px] tracking-[0.02em] transition-colors duration-180 cursor-pointer whitespace-nowrap',
                        sidebarCollapsed
                          ? 'w-10 h-9 mx-auto justify-center px-0'
                          : 'w-full gap-2.5 px-2.5 py-2',
                        active
                          ? 'text-[#F2F1ED] font-medium'
                          : 'text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#141518]'
                      )}
                    >
                      {active && (
                        <>
                          <motion.span
                            layoutId={shouldReduce ? undefined : 'fortress-sidebar-active'}
                            transition={NAERO_TOKENS.spring.snappy}
                            className="absolute inset-0 bg-[#1B1D21] border border-[#24262B]"
                          />
                          <motion.span
                            layoutId={shouldReduce ? undefined : 'fortress-sidebar-rail'}
                            transition={NAERO_TOKENS.spring.snappy}
                            className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-[#B51F32]"
                          />
                        </>
                      )}
                      {item.iconUrl ? (
                        <img
                          src={item.iconUrl}
                          alt=""
                          aria-hidden="true"
                          className="relative z-10 w-4 h-4 object-contain shrink-0 select-none grayscale-[30%] group-hover:grayscale-0 transition-all"
                          draggable={false}
                        />
                      ) : (
                        <Icon
                          className={cn(
                            'relative z-10 w-3.5 h-3.5 shrink-0 transition-colors duration-180',
                            active ? 'text-[#B51F32]' : 'text-[#666A73] group-hover:text-[#F2F1ED]'
                          )}
                          aria-hidden="true"
                        />
                      )}
                      {!sidebarCollapsed && <span className="relative z-10 truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {filteredNav.length === 0 && !sidebarCollapsed && (
            <p className="px-3 py-4 font-mono text-[11px] text-[#666A73]">No sections match "{quickSearch}"</p>
          )}
        </nav>

        <div className="p-3 border-t border-[#24262B] shrink-0 overflow-hidden">
          <button
            type="button"
            onClick={onExitFortress}
            title={sidebarCollapsed ? 'Public Hub' : undefined}
            aria-label="Return to Public Hub"
            className={cn(
              'group flex items-center font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#141518] border border-transparent hover:border-[#24262B] transition-all duration-180 cursor-pointer whitespace-nowrap',
              sidebarCollapsed ? 'w-10 h-9 mx-auto justify-center px-0' : 'w-full gap-2.5 px-3 py-2'
            )}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0 transition-transform duration-180 group-hover:-translate-x-0.5" aria-hidden="true" />
            {!sidebarCollapsed && <span>Public Hub</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Fortress Top Header */}
        <header className="sticky top-0 z-40 h-16 border-b border-[#24262B] bg-[#08090B]/92 backdrop-blur-xl px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open Fortress menu"
              className="lg:hidden shrink-0 w-9 h-9 border border-[#24262B] bg-[#0D0E10] flex items-center justify-center text-[#F2F1ED] cursor-pointer hover:border-[#B51F32] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#666A73]">
                <span className="hidden sm:inline">Fortress</span>
                <span className="hidden sm:inline text-[#383B42]" aria-hidden="true">/</span>
                <span className="hidden sm:inline text-[#92949A]">{currentNavItem.group}</span>
              </div>
              <motion.h1
                key={currentNavItem.id}
                initial={shouldReduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
                className="font-poster text-sm sm:text-base uppercase tracking-[0.06em] text-[#F2F1ED] truncate"
              >
                {currentNavItem.label}
              </motion.h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCommandOpen(true);
                setCommandQuery('');
                setCommandIndex(0);
              }}
              aria-label="Quick jump to section"
              className="group hidden md:flex items-center justify-between gap-4 h-9 w-56 border border-[#24262B] bg-[#0D0E10] px-3 text-xs text-[#666A73] hover:border-[#666A73] hover:text-[#D8D8D5] transition-colors duration-180 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 truncate font-mono text-[10.5px] uppercase tracking-[0.12em]">
                <Search className="w-3.5 h-3.5 shrink-0 text-[#666A73] group-hover:text-[#F2F1ED] transition-colors" aria-hidden="true" />
                <span>Jump...</span>
              </span>
              <kbd className="font-mono text-[9.5px] text-[#92949A] px-1.5 py-0.5 bg-[#141518] border border-[#24262B] shrink-0">
                Ctrl K
              </kbd>
            </button>
            <div ref={searchInputWrapRef} onKeyDown={handleSearchKeyDown} className="hidden">
              <SearchBar
                value={quickSearch}
                onChange={setQuickSearch}
                placeholder="Jump to section ( / )"
                compact
              />
            </div>

            {/* Persistent Notification Center Popover */}
            <NotificationCenter
              manageHref="/fortress/notifications"
              onNavigate={(path) => {
                if (path.startsWith('/fortress/notifications')) onSelectSection('notifications');
                else if (path.startsWith('/fortress/keys')) onSelectSection('keys');
                else if (path.startsWith('/fortress/users')) onSelectSection('users');
                else if (path.startsWith('/fortress/logs')) onSelectSection('logs');
                else if (path.startsWith('/fortress/settings')) onSelectSection('settings');
                else if (path.startsWith('/fortress/analytics')) onSelectSection('analytics');
                else window.location.href = path;
              }}
            />

            {/* Clean Admin Identity (shows Discord avatar & name when signed in with Discord) */}
            <div className="hidden sm:flex items-center gap-2 px-2.5 h-9 rounded-xl bg-[#0D0E10]/85 border border-[#24262B]/90 text-xs whitespace-nowrap">
              {user?.discord?.avatarUrl && !avatarFailed ? (
                <img
                  src={user.discord.avatarUrl}
                  alt={user.discord.displayName}
                  onError={() => setAvatarFailed(true)}
                  className="w-5 h-5 rounded-full object-cover border border-[#24262B] shrink-0"
                />
              ) : user?.lastAuthProvider === 'discord' ? (
                <span className="w-5 h-5 rounded-full bg-[#5865F2]/25 border border-[#5865F2]/40 flex items-center justify-center shrink-0">
                  <span className="text-[10px] font-semibold text-[#A8ABB2]">
                    {(user?.discord?.displayName || user?.username || 'D').charAt(0).toUpperCase()}
                  </span>
                </span>
              ) : null}
              <span className="font-medium text-white max-w-[132px] truncate">
                {user?.discord?.displayName || user?.username}
              </span>
              {user?.discord?.highestRole && (
                <>
                  <span className="text-[#383B42]" aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#E2E6ED] max-w-[110px]">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: user.discord.highestRole.colorHex }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{user.discord.highestRole.name}</span>
                  </span>
                </>
              )}
              <span className="text-[#383B42]" aria-hidden="true">·</span>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-[#92949A]">
                {status.role}
              </span>
            </div>

            <Button variant="ghost" size="sm" onClick={() => void onLogout()} aria-label="Sign out">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </header>

        {/* Active Fortress Section Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={shouldReduce ? false : { opacity: 0, y: 10, scale: 0.994 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.996 }}
              transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
            >
              {renderSection()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-[70] lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-[#08090B]/75 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
              className="relative z-10 w-[min(17rem,85vw)] max-h-[100dvh] overflow-y-auto bg-[#08090B] border-r border-[#24262B] p-4 flex flex-col"
            >
              <div className="flex items-center justify-between pb-4 border-b border-[#24262B] mb-3">
                <div className="flex items-center gap-2">
                  <ShatterLogo size="sm" interactive={false} />
                  <span className="font-display text-sm font-bold text-white">Fortress</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close Fortress menu"
                  className="text-[#D8D8D5] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-4">
                {NAV_GROUPS.map((groupName) => {
                  const items = SIDEBAR_ITEMS.filter((item) => item.group === groupName);
                  return (
                    <div key={groupName} className="space-y-1">
                      <p className="px-3 pb-1 text-[11px] font-medium text-[#666A73]">{groupName}</p>
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active = section === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setMobileMenuOpen(false);
                              onSelectSection(item.id);
                            }}
                            className={cn(
                              'w-full flex items-center gap-3 px-3 py-2 text-xs font-medium cursor-pointer border-l-2 transition-colors',
                              active
                                ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED]'
                                : 'border-transparent text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#141518]'
                            )}
                          >
                            {item.iconUrl ? (
                              <img
                                src={item.iconUrl}
                                alt=""
                                aria-hidden="true"
                                className="w-4 h-4 object-contain shrink-0 select-none"
                                draggable={false}
                              />
                            ) : (
                              <Icon className="w-4 h-4 shrink-0" />
                            )}
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              <Button variant="secondary" size="sm" onClick={onExitFortress} className="mt-3">
                Return to Public Site
              </Button>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
      {/* Ctrl+K Quick Jump Command Palette */}
      <AnimatePresence>
        {commandOpen && (
          <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[14vh]">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setCommandOpen(false)}
              className="fixed inset-0 bg-[#08090B]/75 backdrop-blur-sm"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Quick jump to Fortress section"
              initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
              className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl border border-[#24262B] bg-[#18191E]/98 shadow-[0_32px_90px_rgba(0,0,0,0.8)] backdrop-blur-xl"
            >
              <div className="flex items-center gap-3 border-b border-[#24262B] px-4 py-3">
                <Search className="h-4 w-4 text-[#666A73] shrink-0" aria-hidden="true" />
                <input
                  ref={commandInputRef}
                  type="text"
                  value={commandQuery}
                  onChange={(e) => {
                    setCommandQuery(e.target.value);
                    setCommandIndex(0);
                  }}
                  onKeyDown={handleCommandKeyDown}
                  placeholder="Jump to Keys, Users, Media Host, Bot, Settings..."
                  className="w-full bg-transparent text-sm text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setCommandOpen(false)}
                  className="font-mono text-[10px] text-[#666A73] hover:text-[#F2F1ED] cursor-pointer whitespace-nowrap"
                >
                  Esc
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
                {commandResults.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#666A73]">
                    No sections match &ldquo;{commandQuery}&rdquo;
                  </p>
                ) : (
                  commandResults.map((item, idx) => {
                    const Icon = item.icon;
                    const highlighted = idx === commandIndex;
                    const current = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setCommandIndex(idx)}
                        onClick={() => {
                          onSelectSection(item.id);
                          setCommandOpen(false);
                          setCommandQuery('');
                        }}
                        className={cn(
                          'w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition-colors cursor-pointer border-l-2',
                          highlighted
                            ? 'bg-[#1B1D21] border-[#B51F32] text-[#F2F1ED]'
                            : 'border-transparent text-[#92949A] hover:bg-[#141518] hover:text-[#F2F1ED]'
                        )}
                      >
                        <span className="inline-flex items-center gap-3 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="font-medium truncate">{item.label}</span>
                          {current && (
                            <span className="text-[10px] text-[#F2F1ED] shrink-0">Current</span>
                          )}
                        </span>
                        <span className="text-[11px] text-[#666A73] shrink-0">{item.group}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
