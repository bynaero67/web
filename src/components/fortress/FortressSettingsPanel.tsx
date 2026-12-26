import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Lock,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import {
  TOGGLE_STYLE_OPTIONS,
  type GlobalToggleStyle,
} from '../../lib/toggleStyles';
import type { FortressSection, LoaderSettingsDto, LoaderVersionDto, LootlabsSettingsDto } from '../../types/naero';
import { NaeroDropdown } from '../dropdowns';
import { ConfirmationModal, WarningModal } from '../modals';
import { useToggleStyle } from '../toggles/ToggleStyleContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

type SettingsSubTab =
  | 'general'
  | 'supabase'
  | 'authentication'
  | 'lootlabs'
  | 'discord'
  | 'telegram'
  | 'loader'
  | 'secrets'
  | 'backup';

interface AppSettingsDto {
  appName: string;
  websiteUrl: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowRegistrations: boolean;
  requireEmailVerification: boolean;
  sessionTtlHours: number;
  apiRateLimitPerMin: number;
  loaderDefaultEndpoint: string;
  updatedAt: string;
}

interface AuthDiagnosticsDto {
  authSecretPersistent: boolean;
  authSecretSource: string;
  encryptionKeyPersistent: boolean;
  encryptionKeySource: string;
  postgresConfigured: boolean;
  postgresActive: boolean;
  databaseConnected: boolean;
  databaseError: string | null;
  databaseProvider?: string;
  databaseSourceEnvVar?: string | null;
  databasePoolerMode?: string;
  supabaseProjectRef?: string | null;
  supabaseConfigured?: boolean;
  supabaseUrlConfigured?: boolean;
  supabaseServiceKeyConfigured?: boolean;
  missingEnvVars: string[];
}

interface SupabaseSettingsDto {
  configured: boolean;
  hasUrl: boolean;
  supabaseUrl: string;
  supabaseUrlSource: 'env' | 'vault' | null;
  projectRef: string | null;
  hasServiceRoleKey: boolean;
  serviceKeyPreview: string | null;
  serviceKeySource: 'env' | 'vault' | null;
  hasAnonKey: boolean;
  anonKeyPreview: string | null;
  hasDatabaseUrl: boolean;
  databaseProvider: string;
  databaseUrlPreview: string | null;
  databaseSourceEnvVar: string | null;
  databasePoolerMode: string;
  edgeLoaderUrl: string;
  bucketName: string;
}

interface SupabaseCheckItem {
  name: string;
  target: string;
  ok: boolean;
  status: number | null;
  detail: string;
  latencyMs: number;
}

interface IntegrationStatusDto {
  provider?: string;
  integration?: string;
  configured: boolean;
  connected: boolean;
  statusMessage: string | null;
  latencyMs: number | null;
  details: Record<string, unknown>;
  lastCheckedAt: string | null;
  updatedAt: string;
}

interface DiscordSettingsDto {
  hasEnv: boolean;
  hasToken: boolean;
  tokenPreview: string | null;
  clientId: string;
  guildId: string;
  ownerId: string;
  roleIdsJson: string;
  channelIdsJson: string;
  verificationConfigJson: string;
  extraVarKeys: string[];
  autoStart: boolean;
  updatedAt: string;
}

interface TelegramSettingsDto {
  hasEnv: boolean;
  hasToken: boolean;
  tokenPreview: string | null;
  ownerId: string;
  channelId: string;
  chatIdsJson: string;
  extraVarKeys: string[];
  autoStart: boolean;
  config: {
    brandName: string;
    welcomeText: string;
    footerText: string;
    supportEnabled: boolean;
    verifyEnabled: boolean;
    keyClaimEnabled: boolean;
    loaderMenuEnabled: boolean;
    alwaysOnline: boolean;
    autoRestartOnCrash: boolean;
  };
  updatedAt: string;
}

interface VaultSecretSummaryDto {
  id: string;
  integration: string;
  keyName: string;
  label: string;
  category: string;
  maskedPreview: string | null;
  isSecret: boolean;
  configured: boolean;
  updatedAt: string;
}

interface ActiveSessionDto {
  id: string;
  userId: string;
  username: string;
  email: string;
  role: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  createdAt: string;
}

interface SettingsOverviewResponse {
  appSettings: AppSettingsDto;
  authDiagnostics: AuthDiagnosticsDto;
  supabaseSettings?: SupabaseSettingsDto;
  integrationStatuses: IntegrationStatusDto[];
  lootlabsSummary: Omit<LootlabsSettingsDto, 'checkpointLinks'>;
  discordSettings: DiscordSettingsDto;
  telegramSettings: TelegramSettingsDto;
  loaderSummary: {
    published: LoaderVersionDto | null;
    settings: LoaderSettingsDto;
  };
  secrets: VaultSecretSummaryDto[];
  activeSessions: ActiveSessionDto[];
  currentSessionId: string | null;
}

const SUBTABS: Array<{ id: SettingsSubTab; label: string; icon: typeof Settings }> = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'supabase', label: 'Supabase', icon: Cloud },
  { id: 'authentication', label: 'Authentication', icon: Lock },
  { id: 'lootlabs', label: 'LootLabs', icon: Link2 },
  { id: 'discord', label: 'Discord', icon: Bot },
  { id: 'telegram', label: 'Telegram', icon: Send },
  { id: 'loader', label: 'Loader', icon: Terminal },
  { id: 'secrets', label: 'Secrets Vault', icon: KeyRound },
  { id: 'backup', label: 'Backup & Recovery', icon: Archive },
];

interface FortressSettingsPanelProps {
  onNavigateSection?: (section: FortressSection) => void;
}

export function FortressSettingsPanel({ onNavigateSection }: FortressSettingsPanelProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('general');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<SettingsOverviewResponse | null>(null);
  const { toast } = useToast();
  const { toggleStyle, setToggleStyle } = useToggleStyle();

  // General + Auth TTL state
  const [appForm, setAppForm] = useState<AppSettingsDto | null>(null);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingToggleStyle, setSavingToggleStyle] = useState<GlobalToggleStyle | null>(null);
  const [togglePreviewStates, setTogglePreviewStates] = useState<Record<GlobalToggleStyle, boolean>>({
    minimal: true,
    glass: true,
    neon_crimson: true,
    mechanical: true,
    magnetic: true,
  });

  const handleSelectToggleStyle = async (nextStyle: GlobalToggleStyle) => {
    const previous = toggleStyle;
    setSavingToggleStyle(nextStyle);
    setToggleStyle(nextStyle);
    const res = await apiFetch<{ toggleStyle?: GlobalToggleStyle; error?: string }>(
      '/api/fortress/settings/toggle-style',
      {
        method: 'PUT',
        body: JSON.stringify({ toggleStyle: nextStyle }),
      }
    );
    setSavingToggleStyle(null);
    if (!res.ok) {
      setToggleStyle(previous);
      toast({
        type: 'error',
        title: 'Unable to Save Toggle Style',
        description: res.data.error || 'Could not persist toggle appearance.',
      });
      return;
    }
    const label = TOGGLE_STYLE_OPTIONS.find((o) => o.id === nextStyle)?.name ?? nextStyle;
    toast({
      type: 'success',
      title: 'Toggle Appearance Updated',
      description: `${label} style is now active across the entire site.`,
    });
  };

  // Session revocation state
  const [revokeSessionTarget, setRevokeSessionTarget] = useState<ActiveSessionDto | null>(null);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [revokingBusy, setRevokingBusy] = useState(false);

  // LootLabs state
  const [llEnabled, setLlEnabled] = useState(false);
  const [llAntiBypassEnabled, setLlAntiBypassEnabled] = useState(true);
  const [llDynamicEnabled, setLlDynamicEnabled] = useState(false);
  const [llTierId, setLlTierId] = useState(1);
  const [llTaskCount, setLlTaskCount] = useState(3);
  const [llTheme, setLlTheme] = useState(1);
  const [llThumbnail, setLlThumbnail] = useState('');
  const [llApiTokenInput, setLlApiTokenInput] = useState('');
  const [llAntiBypassInput, setLlAntiBypassInput] = useState('');
  const [llReturnUrl, setLlReturnUrl] = useState('');
  const [llPostbackUrl, setLlPostbackUrl] = useState('');
  const [llClaimUrl, setLlClaimUrl] = useState('');
  const [llTtlMinutes, setLlTtlMinutes] = useState(45);
  const [copiedAbRedirect, setCopiedAbRedirect] = useState(false);
  const [savingLootlabs, setSavingLootlabs] = useState(false);
  const [testingLootlabs, setTestingLootlabs] = useState(false);

  // Discord structured state
  const [dcTokenInput, setDcTokenInput] = useState('');
  const [dcClientId, setDcClientId] = useState('');
  const [dcGuildId, setDcGuildId] = useState('');
  const [dcOwnerId, setDcOwnerId] = useState('');
  const [dcRoleIdsJson, setDcRoleIdsJson] = useState('');
  const [dcChannelIdsJson, setDcChannelIdsJson] = useState('');
  const [dcVerificationJson, setDcVerificationJson] = useState('');
  const [dcAutoStart, setDcAutoStart] = useState(true);
  const [savingDiscord, setSavingDiscord] = useState(false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [discordTestMsg, setDiscordTestMsg] = useState<string | null>(null);

  // Telegram structured state
  const [tgTokenInput, setTgTokenInput] = useState('');
  const [tgOwnerId, setTgOwnerId] = useState('');
  const [tgChannelId, setTgChannelId] = useState('');
  const [tgChatIdsJson, setTgChatIdsJson] = useState('');
  const [tgAutoStart, setTgAutoStart] = useState(true);
  const [tgSupportEnabled, setTgSupportEnabled] = useState(true);
  const [tgVerifyEnabled, setTgVerifyEnabled] = useState(true);
  const [tgKeyClaimEnabled, setTgKeyClaimEnabled] = useState(true);
  const [tgLoaderMenuEnabled, setTgLoaderMenuEnabled] = useState(true);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramTestMsg, setTelegramTestMsg] = useState<string | null>(null);

  // Loader settings state
  const [ldrPublicEndpoint, setLdrPublicEndpoint] = useState('');
  const [ldrRequireKey, setLdrRequireKey] = useState(false);
  const [ldrAutoObfuscate, setLdrAutoObfuscate] = useState(true);
  const [ldrMinVersion, setLdrMinVersion] = useState('1.0.0');
  const [savingLoader, setSavingLoader] = useState(false);
  const [testingLoader, setTestingLoader] = useState(false);

  // Secrets vault add/edit/delete
  const [secIntegration, setSecIntegration] = useState('custom');
  const [secKeyName, setSecKeyName] = useState('');
  const [secLabel, setSecLabel] = useState('');
  const [secCategory, setSecCategory] = useState('credential');
  const [secValue, setSecValue] = useState('');
  const [secIsSecret, setSecIsSecret] = useState(true);
  const [savingSecret, setSavingSecret] = useState(false);
  const [deleteSecretTarget, setDeleteSecretTarget] = useState<VaultSecretSummaryDto | null>(null);

  // Backup & recovery
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);

  // Supabase integration state
  const [supaUrl, setSupaUrl] = useState('');
  const [supaServiceKeyInput, setSupaServiceKeyInput] = useState('');
  const [supaAnonKeyInput, setSupaAnonKeyInput] = useState('');
  const [supaDbUrlInput, setSupaDbUrlInput] = useState('');
  const [supaEdgeUrl, setSupaEdgeUrl] = useState('');
  const [supaBucketName, setSupaBucketName] = useState('naero-media');
  const [savingSupabase, setSavingSupabase] = useState(false);
  const [testingSupabase, setTestingSupabase] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [supabaseChecks, setSupabaseChecks] = useState<SupabaseCheckItem[]>([]);
  const [supabaseSchemaSql, setSupabaseSchemaSql] = useState<string | null>(null);
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [schemaCopied, setSchemaCopied] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<SettingsOverviewResponse & { error?: string }>(
      '/api/fortress/settings/overview'
    );
    if (res.ok && res.data.appSettings) {
      const payload = res.data;
      setData(payload);
      setAppForm(payload.appSettings);

      setLlEnabled(payload.lootlabsSummary.enabled);
      setLlAntiBypassEnabled(payload.lootlabsSummary.antiBypassEnabled);
      setLlDynamicEnabled(payload.lootlabsSummary.dynamicLinkEnabled);
      setLlTierId(payload.lootlabsSummary.dynamicTierId ?? 1);
      setLlTaskCount(payload.lootlabsSummary.dynamicTaskCount ?? 3);
      setLlTheme(payload.lootlabsSummary.dynamicTheme ?? 1);
      setLlThumbnail(payload.lootlabsSummary.dynamicThumbnail || '');
      setLlReturnUrl(payload.lootlabsSummary.returnUrl);
      setLlPostbackUrl(payload.lootlabsSummary.postbackUrl);
      setLlClaimUrl(payload.lootlabsSummary.claimUrl);
      setLlTtlMinutes(payload.lootlabsSummary.sessionTtlMinutes);

      setDcClientId(payload.discordSettings.clientId);
      setDcGuildId(payload.discordSettings.guildId);
      setDcOwnerId(payload.discordSettings.ownerId);
      setDcRoleIdsJson(payload.discordSettings.roleIdsJson);
      setDcChannelIdsJson(payload.discordSettings.channelIdsJson);
      setDcVerificationJson(payload.discordSettings.verificationConfigJson);
      setDcAutoStart(payload.discordSettings.autoStart);

      setTgOwnerId(payload.telegramSettings.ownerId);
      setTgChannelId(payload.telegramSettings.channelId);
      setTgChatIdsJson(payload.telegramSettings.chatIdsJson);
      setTgAutoStart(payload.telegramSettings.autoStart);
      setTgSupportEnabled(payload.telegramSettings.config.supportEnabled);
      setTgVerifyEnabled(payload.telegramSettings.config.verifyEnabled);
      setTgKeyClaimEnabled(payload.telegramSettings.config.keyClaimEnabled);
      setTgLoaderMenuEnabled(payload.telegramSettings.config.loaderMenuEnabled);

      setLdrPublicEndpoint(payload.loaderSummary.settings.publicEndpoint);
      setLdrRequireKey(payload.loaderSummary.settings.requireValidKey);
      setLdrAutoObfuscate(payload.loaderSummary.settings.autoObfuscate !== false);
      setLdrMinVersion(payload.loaderSummary.settings.minLoaderVersion);

      if (payload.supabaseSettings) {
        setSupaUrl(payload.supabaseSettings.supabaseUrl || '');
        setSupaEdgeUrl(payload.supabaseSettings.edgeLoaderUrl || '');
        setSupaBucketName(payload.supabaseSettings.bucketName || 'naero-media');
      }
    } else {
      toast({
        type: 'error',
        title: 'Failed to Load Settings',
        description: res.data?.error || 'Could not inspect Fortress settings vault.',
      });
    }
    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const statusFor = (provider: string): IntegrationStatusDto | undefined =>
    data?.integrationStatuses.find((s) => (s.provider || s.integration) === provider);

  const handleSaveGeneral = async () => {
    if (!appForm) return;
    setSavingGeneral(true);
    const res = await apiFetch<{ saved?: boolean; appSettings?: AppSettingsDto; error?: string }>(
      '/api/fortress/settings/general',
      {
        method: 'PUT',
        body: JSON.stringify(appForm),
      }
    );
    setSavingGeneral(false);
    if (res.ok && res.data.saved) {
      toast({
        type: 'success',
        title: 'Settings Saved Permanently',
        description: 'Application & session configuration updated in persistent storage.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Unable to save general settings.',
      });
    }
  };

  const handleRevokeSession = async () => {
    if (!revokeSessionTarget) return;
    setRevokingBusy(true);
    const res = await apiFetch<{ revoked?: boolean; error?: string }>(
      `/api/fortress/auth/sessions/${encodeURIComponent(revokeSessionTarget.id)}`,
      { method: 'DELETE' }
    );
    setRevokingBusy(false);
    if (res.ok && res.data.revoked) {
      toast({ type: 'success', title: 'Session Revoked', description: 'Token invalidated cleanly.' });
      await loadOverview();
    } else {
      toast({ type: 'error', title: 'Revoke Failed', description: res.data?.error || 'Unable to revoke session.' });
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingBusy(true);
    const res = await apiFetch<{ ok?: boolean; revokedCount?: number; error?: string }>(
      '/api/fortress/auth/revoke-other-sessions',
      { method: 'POST', body: JSON.stringify({}) }
    );
    setRevokingBusy(false);
    if (res.ok && res.data.ok) {
      toast({
        type: 'success',
        title: 'Other Sessions Revoked',
        description: `${res.data.revokedCount ?? 0} other session(s) signed out.`,
      });
      await loadOverview();
    } else {
      toast({ type: 'error', title: 'Revoke Failed', description: res.data?.error || 'Failed to revoke sessions.' });
    }
  };

  const handleSaveLootlabs = async () => {
    setSavingLootlabs(true);
    const res = await apiFetch<{ settings?: LootlabsSettingsDto; error?: string }>(
      '/api/fortress/lootlabs',
      {
        method: 'PUT',
        body: JSON.stringify({
          enabled: llEnabled,
          antiBypassEnabled: llAntiBypassEnabled,
          dynamicLinkEnabled: llDynamicEnabled,
          dynamicTierId: llTierId,
          dynamicTaskCount: llTaskCount,
          dynamicTheme: llTheme,
          dynamicThumbnail: llThumbnail.trim(),
          returnUrl: llReturnUrl,
          postbackUrl: llPostbackUrl,
          claimUrl: llClaimUrl,
          sessionTtlMinutes: llTtlMinutes,
          ...(llApiTokenInput.trim() ? { apiToken: llApiTokenInput.trim() } : {}),
          ...(llAntiBypassInput.trim() ? { antiBypassToken: llAntiBypassInput.trim() } : {}),
        }),
      }
    );
    setSavingLootlabs(false);
    if (res.ok && res.data.settings) {
      setLlApiTokenInput('');
      setLlAntiBypassInput('');
      toast({
        type: 'success',
        title: 'LootLabs Configuration Saved',
        description: 'Existing secrets preserved whenever token inputs were left blank.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Unable to update LootLabs settings.',
      });
    }
  };

  const handleTestLootlabs = async () => {
    setTestingLootlabs(true);
    const res = await apiFetch<{
      ok?: boolean;
      antiBypassVerified?: boolean;
      generatedLootUrl?: string | null;
      apiError?: string | null;
      error?: string;
    }>('/api/fortress/lootlabs/generate-link', {
      method: 'POST',
      body: JSON.stringify({
        tierId: llTierId,
        numberOfTasks: llTaskCount,
        theme: llTheme,
        thumbnail: llThumbnail.trim() || undefined,
      }),
    });
    setTestingLootlabs(false);
    if (res.ok && res.data.ok) {
      toast({
        type: res.data.apiError ? 'info' : 'success',
        title: res.data.generatedLootUrl ? 'LootLabs Connection Verified' : 'LootLabs Signing Ready',
        description:
          res.data.apiError ||
          (res.data.generatedLootUrl ? 'Live dynamic link created successfully.' : 'Anti-bypass signature verified.'),
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'LootLabs Test Failed',
        description: res.data?.error || 'Unable to test LootLabs integration.',
      });
    }
  };

  const handleSaveDiscord = async () => {
    setSavingDiscord(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/settings/discord', {
      method: 'PUT',
      body: JSON.stringify({
        ...(dcTokenInput.trim() ? { botToken: dcTokenInput.trim() } : {}),
        clientId: dcClientId,
        guildId: dcGuildId,
        ownerId: dcOwnerId,
        roleIdsJson: dcRoleIdsJson,
        channelIdsJson: dcChannelIdsJson,
        verificationConfigJson: dcVerificationJson,
        autoStart: dcAutoStart,
      }),
    });
    setSavingDiscord(false);
    if (res.ok && res.data.saved) {
      setDcTokenInput('');
      toast({
        type: 'success',
        title: 'Discord Settings Saved',
        description: 'Encrypted credentials & IDs persisted to database.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Discord Save Failed',
        description: res.data?.error || 'Check snowflake ID formatting.',
      });
    }
  };

  const handleTestDiscord = async () => {
    setTestingDiscord(true);
    setDiscordTestMsg(null);
    const res = await apiFetch<{
      configured: boolean;
      connected: boolean;
      botTag: string | null;
      guildName: string | null;
      latencyMs: number;
      error: string | null;
    }>('/api/fortress/settings/discord/test', { method: 'POST', body: JSON.stringify({}) });
    setTestingDiscord(false);
    if (res.ok && res.data.connected) {
      const msg = `Connected as ${res.data.botTag}${res.data.guildName ? ` in ${res.data.guildName}` : ''} (${res.data.latencyMs}ms)`;
      setDiscordTestMsg(msg);
      toast({ type: 'success', title: 'Discord Connected', description: msg });
    } else {
      const msg = res.data?.error || 'Discord REST verification failed.';
      setDiscordTestMsg(msg);
      toast({ type: 'error', title: 'Discord Check Failed', description: msg });
    }
    await loadOverview();
  };

  const handleSaveTelegram = async () => {
    setSavingTelegram(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/settings/telegram', {
      method: 'PUT',
      body: JSON.stringify({
        ...(tgTokenInput.trim() ? { botToken: tgTokenInput.trim() } : {}),
        ownerId: tgOwnerId,
        channelId: tgChannelId,
        chatIdsJson: tgChatIdsJson,
        autoStart: tgAutoStart,
        config: {
          supportEnabled: tgSupportEnabled,
          verifyEnabled: tgVerifyEnabled,
          keyClaimEnabled: tgKeyClaimEnabled,
          loaderMenuEnabled: tgLoaderMenuEnabled,
        },
      }),
    });
    setSavingTelegram(false);
    if (res.ok && res.data.saved) {
      setTgTokenInput('');
      toast({
        type: 'success',
        title: 'Telegram Settings Saved',
        description: 'Encrypted token & integration rules persisted.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Telegram Save Failed',
        description: res.data?.error || 'Unable to save Telegram settings.',
      });
    }
  };

  const handleTestTelegram = async () => {
    setTestingTelegram(true);
    setTelegramTestMsg(null);
    const res = await apiFetch<{
      configured: boolean;
      connected: boolean;
      botTag?: string | null;
      botUsername?: string | null;
      latencyMs: number;
      error: string | null;
    }>('/api/fortress/settings/telegram/test', { method: 'POST', body: JSON.stringify({}) });
    setTestingTelegram(false);
    if (res.ok && res.data.connected) {
      const botLabel =
        res.data.botTag || (res.data.botUsername ? `@${res.data.botUsername}` : 'Telegram Bot');
      const msg = `Connected as ${botLabel} (${res.data.latencyMs}ms)`;
      setTelegramTestMsg(msg);
      toast({ type: 'success', title: 'Telegram Connected', description: msg });
    } else {
      const msg = res.data?.error || 'Telegram getMe check failed.';
      setTelegramTestMsg(msg);
      toast({ type: 'error', title: 'Telegram Check Failed', description: msg });
    }
    await loadOverview();
  };

  const handleSaveLoaderSettings = async () => {
    setSavingLoader(true);
    const res = await apiFetch<{ settings?: LoaderSettingsDto; error?: string }>(
      '/api/fortress/loader/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          publicEndpoint: ldrPublicEndpoint.trim() || undefined,
          requireValidKey: ldrRequireKey,
          autoObfuscate: ldrAutoObfuscate,
          minLoaderVersion: ldrMinVersion.trim() || undefined,
        }),
      }
    );
    setSavingLoader(false);
    if (res.ok && res.data.settings) {
      toast({ type: 'success', title: 'Loader Settings Saved', description: 'Synced cleanly.' });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Loader Save Failed',
        description: res.data?.error || 'Could not update loader settings.',
      });
    }
  };

  const handleTestLoader = async () => {
    setTestingLoader(true);
    const res = await apiFetch<{ ok?: boolean; checks?: Array<{ ok: boolean; name: string }>; error?: string }>(
      '/api/fortress/loader/test',
      { method: 'POST', body: JSON.stringify({}) }
    );
    setTestingLoader(false);
    if (res.ok && res.data.checks) {
      const passed = res.data.checks.filter((c) => c.ok).length;
      toast({
        type: passed > 0 ? 'success' : 'error',
        title: `Loader Diagnostics: ${passed}/${res.data.checks.length} Passed`,
      });
    } else {
      toast({ type: 'error', title: 'Diagnostics Failed', description: res.data?.error || 'Failed' });
    }
  };

  const handleUpsertVaultSecret = async () => {
    if (!secKeyName.trim() || !secValue.trim()) {
      toast({ type: 'error', title: 'Missing Fields', description: 'Key name and value are required.' });
      return;
    }
    setSavingSecret(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/secrets', {
      method: 'PUT',
      body: JSON.stringify({
        integration: secIntegration,
        keyName: secKeyName.trim(),
        label: secLabel.trim() || secKeyName.trim(),
        category: secCategory,
        value: secValue.trim(),
        isSecret: secIsSecret,
      }),
    });
    setSavingSecret(false);
    if (res.ok && res.data.saved) {
      setSecKeyName('');
      setSecLabel('');
      setSecValue('');
      toast({
        type: 'success',
        title: 'Vault Credential Saved',
        description: 'Encrypted at rest with AES-256-GCM.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Vault Save Rejected',
        description: res.data?.error || 'Unable to store secret.',
      });
    }
  };

  const handleDeleteVaultSecret = async () => {
    if (!deleteSecretTarget) return;
    const res = await apiFetch<{ deleted?: boolean; error?: string }>(
      `/api/fortress/secrets/${encodeURIComponent(deleteSecretTarget.id)}`,
      { method: 'DELETE' }
    );
    if (res.ok && res.data.deleted) {
      toast({ type: 'success', title: 'Vault Entry Deleted' });
      await loadOverview();
    } else {
      toast({ type: 'error', title: 'Delete Failed', description: res.data?.error || 'Failed.' });
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    const res = await apiFetch<{ snapshot?: Record<string, unknown>; error?: string }>(
      '/api/fortress/settings/backup/export',
      { method: 'POST', body: JSON.stringify({}) }
    );
    setExportingBackup(false);
    if (res.ok && res.data.snapshot) {
      const jsonText = JSON.stringify(res.data.snapshot, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `naero-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({
        type: 'success',
        title: 'Configuration Snapshot Exported',
        description: 'Downloaded non-secret configuration & loader version history backup.',
      });
    } else {
      toast({ type: 'error', title: 'Export Failed', description: res.data?.error || 'Failed.' });
    }
  };

  const handleBackupFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRestoreJsonText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleRestoreBackup = async () => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(restoreJsonText) as Record<string, unknown>;
    } catch {
      toast({ type: 'error', title: 'Invalid JSON', description: 'Paste or upload a valid backup JSON file.' });
      return;
    }
    setRestoringBackup(true);
    const res = await apiFetch<{ ok?: boolean; summary?: { restoredSections: string[] }; error?: string }>(
      '/api/fortress/settings/backup/restore',
      {
        method: 'POST',
        body: JSON.stringify({ snapshot: parsed }),
      }
    );
    setRestoringBackup(false);
    if (res.ok && res.data.ok) {
      toast({
        type: 'success',
        title: 'Backup Restored',
        description: `Restored: ${res.data.summary?.restoredSections.join(', ') || 'settings'}`,
      });
      setRestoreJsonText('');
      await loadOverview();
    } else {
      toast({ type: 'error', title: 'Restore Failed', description: res.data?.error || 'Unable to restore backup.' });
    }
  };

  const handleSaveSupabase = async () => {
    setSavingSupabase(true);
    const res = await apiFetch<{
      saved?: boolean;
      connectionTest?: { connected: boolean; checks: SupabaseCheckItem[]; error: string | null };
      error?: string;
    }>('/api/fortress/settings/supabase', {
      method: 'PUT',
      body: JSON.stringify({
        supabaseUrl: supaUrl.trim() || undefined,
        ...(supaServiceKeyInput.trim() ? { serviceRoleKey: supaServiceKeyInput.trim() } : {}),
        ...(supaAnonKeyInput.trim() ? { anonKey: supaAnonKeyInput.trim() } : {}),
        ...(supaDbUrlInput.trim() ? { databaseUrl: supaDbUrlInput.trim() } : {}),
        edgeLoaderUrl: supaEdgeUrl.trim() || undefined,
        bucketName: supaBucketName.trim() || undefined,
      }),
    });
    setSavingSupabase(false);
    if (res.ok && res.data.saved) {
      setSupaServiceKeyInput('');
      setSupaAnonKeyInput('');
      setSupaDbUrlInput('');
      if (res.data.connectionTest?.checks) {
        setSupabaseChecks(res.data.connectionTest.checks);
      }
      toast({
        type: 'success',
        title: 'Supabase Configuration Saved',
        description: res.data.connectionTest?.connected
          ? 'Credentials encrypted in vault and verified against Supabase.'
          : 'Saved in vault. Check diagnostics below to complete setup.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Supabase Save Failed',
        description: res.data?.error || 'Could not update Supabase configuration.',
      });
    }
  };

  const handleTestSupabase = async () => {
    setTestingSupabase(true);
    const res = await apiFetch<{
      configured: boolean;
      connected: boolean;
      checks: SupabaseCheckItem[];
      error: string | null;
      latencyMs?: number;
    }>('/api/fortress/settings/supabase/test', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setTestingSupabase(false);
    if (res.ok) {
      setSupabaseChecks(res.data.checks || []);
      toast({
        type: res.data.connected ? 'success' : 'error',
        title: res.data.connected ? 'Supabase Connected' : 'Supabase Check Needs Attention',
        description: res.data.connected
          ? `Verified in ${res.data.latencyMs ?? 0}ms.`
          : res.data.error || 'One or more Supabase checks failed.',
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Supabase Test Failed',
        description: res.data?.error || 'Unable to reach Supabase diagnostics endpoint.',
      });
    }
  };

  const handleSyncToSupabase = async () => {
    setSyncingSupabase(true);
    const res = await apiFetch<{
      ok?: boolean;
      loaderSync?: { synced: boolean; error?: string };
      settingsSync?: { synced: boolean; error?: string };
      mediaSync?: { total: number; synced: number; failed: number };
      error?: string;
    }>('/api/fortress/settings/supabase/sync', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setSyncingSupabase(false);
    if (res.ok && res.data.ok) {
      toast({
        type: 'success',
        title: 'Synced to Supabase',
        description: `Loader: ${res.data.loaderSync?.synced ? 'OK' : 'Skipped'} · Media: ${res.data.mediaSync?.synced ?? 0}/${res.data.mediaSync?.total ?? 0} uploaded`,
      });
      await loadOverview();
    } else {
      toast({
        type: 'error',
        title: 'Sync Failed',
        description: res.data?.error || 'Unable to sync loader & media assets to Supabase.',
      });
    }
  };

  const handleLoadSupabaseSchema = async () => {
    setLoadingSchema(true);
    const res = await apiFetch<{ sql?: string; error?: string }>('/api/fortress/settings/supabase/schema');
    setLoadingSchema(false);
    if (res.ok && res.data.sql) {
      setSupabaseSchemaSql(res.data.sql);
    } else {
      toast({
        type: 'error',
        title: 'Unable to Load Schema',
        description: res.data?.error || 'Could not read supabase/schema.sql.',
      });
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-8 flex items-center gap-3 text-xs text-[#D8D8D5]">
        <RefreshCw className="w-4 h-4 animate-spin text-white" />
        <span>Loading persistent configuration vault...</span>
      </div>
    );
  }

  const diag = data?.authDiagnostics;
  const supaSummary = data?.supabaseSettings;
  const dbStatus = statusFor('database');
  const supaStatus = statusFor('supabase');
  const llStatus = statusFor('lootlabs');
  const dcStatus = statusFor('discord');
  const tgStatus = statusFor('telegram');

  return (
    <div className="space-y-6">
      {/* Persistent Storage & Security Banner */}
      {diag && diag.missingEnvVars.length > 0 && (
        <div className="rounded-2xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-xs">
            <AlertTriangle className="w-4 h-4 text-[#92949A] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#92949A]">
                Supabase & Persistent Deployment Setup Required
              </p>
              <p className="text-[#92949A]/80 mt-0.5 leading-relaxed">
                Set these variables in Railway (or configure Supabase below) so database records, hosted media, loader scripts, and sessions persist across every redeploy:{' '}
                <code className="text-white font-mono">{diag.missingEnvVars.join(', ')}</code>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="primary" size="sm" onClick={() => setSubTab('supabase')}>
              <Cloud className="w-3.5 h-3.5" />
              <span>Configure Supabase</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void loadOverview()}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-check</span>
            </Button>
          </div>
        </div>
      )}

      {/* Integration Connection Status Matrix */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
        <StatusTile
          icon={Database}
          title={diag?.databaseProvider === 'supabase' ? 'Supabase DB' : 'PostgreSQL'}
          ok={Boolean(diag?.postgresActive && diag?.databaseConnected)}
          detail={
            diag?.databaseConnected
              ? `${diag.databaseProvider === 'supabase' ? 'Supabase' : 'SQL'} connected${diag.databasePoolerMode && diag.databasePoolerMode !== 'unknown' ? ` (${diag.databasePoolerMode})` : ''}`
              : diag?.databaseError || dbStatus?.statusMessage || 'Local fallback store'
          }
        />
        <StatusTile
          icon={Cloud}
          title="Supabase API"
          ok={Boolean(supaSummary?.configured && supaStatus?.connected !== false)}
          detail={
            supaStatus?.statusMessage ||
            (supaSummary?.configured
              ? `Project ${supaSummary.projectRef || 'ready'} · Bucket ${supaSummary.bucketName}`
              : 'Set SUPABASE_URL & Service Role Key')
          }
        />
        <StatusTile
          icon={Link2}
          title="LootLabs"
          ok={Boolean(data?.lootlabsSummary.hasApiToken && data?.lootlabsSummary.enabled)}
          detail={
            llStatus?.statusMessage ||
            (data?.lootlabsSummary.hasApiToken ? 'API token stored in vault' : 'Token not set')
          }
        />
        <StatusTile
          icon={Bot}
          title="Discord Bot"
          ok={Boolean(dcStatus?.connected || data?.discordSettings.hasToken)}
          detail={
            dcStatus?.statusMessage ||
            (data?.discordSettings.hasToken
              ? `Token ${data.discordSettings.tokenPreview}`
              : 'Token not configured')
          }
        />
        <StatusTile
          icon={Send}
          title="Telegram Bot"
          ok={Boolean(tgStatus?.connected || data?.telegramSettings.hasToken)}
          detail={
            tgStatus?.statusMessage ||
            (data?.telegramSettings.hasToken
              ? `Token ${data.telegramSettings.tokenPreview}`
              : 'Token not configured')
          }
        />
      </div>

      {/* Sub-navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#141518] border border-[#24262B]">
          {SUBTABS.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                  active ? 'bg-[#D8D8D5] text-[#08090B]' : 'text-[#D8D8D5] hover:text-white hover:bg-[#24262B]'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <Button variant="ghost" size="sm" onClick={() => void loadOverview()}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          <span>Refresh All</span>
        </Button>
      </div>

      {/* Tab Content */}
      {subTab === 'general' && appForm && (
        <>
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-4 sm:p-6 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-white">General Application Settings</h3>
            <p className="text-xs text-[#666A73] mt-0.5">
              Stored permanently in <code className="text-[#F2F1ED]">app_settings</code> and enforced across restarts.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Application Name"
              value={appForm.appName}
              onChange={(e) => setAppForm({ ...appForm, appName: e.target.value })}
            />
            <Input
              label="Primary Website URL"
              value={appForm.websiteUrl}
              onChange={(e) => setAppForm({ ...appForm, websiteUrl: e.target.value })}
              placeholder="https://naero.up.railway.app"
              className="font-mono text-xs"
            />
            <Input
              label="Default Loader Endpoint"
              value={appForm.loaderDefaultEndpoint}
              onChange={(e) => setAppForm({ ...appForm, loaderDefaultEndpoint: e.target.value })}
              className="font-mono text-xs"
            />
            <Input
              label="Default Rate Limit (req / min)"
              type="number"
              min={5}
              max={1000}
              value={String(appForm.apiRateLimitPerMin)}
              onChange={(e) =>
                setAppForm({ ...appForm, apiRateLimitPerMin: Number(e.target.value) || 60 })
              }
            />
            <div className="md:col-span-2">
              <Input
                label="Maintenance Banner Message"
                value={appForm.maintenanceMessage}
                onChange={(e) => setAppForm({ ...appForm, maintenanceMessage: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Allow New Registrations</p>
                <p className="text-[11px] text-[#666A73] mt-0.5">Public account sign-ups</p>
              </div>
              <Switch
                checked={appForm.allowRegistrations}
                onCheckedChange={(v) => setAppForm({ ...appForm, allowRegistrations: v })}
              />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Require Email OTP</p>
                <p className="text-[11px] text-[#666A73] mt-0.5">Verify emails on registration</p>
              </div>
              <Switch
                checked={appForm.requireEmailVerification}
                onCheckedChange={(v) => setAppForm({ ...appForm, requireEmailVerification: v })}
              />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Maintenance Mode</p>
                <p className="text-[11px] text-[#666A73] mt-0.5">Expose maintenance flag</p>
              </div>
              <Switch
                checked={appForm.maintenanceMode}
                onCheckedChange={(v) => setAppForm({ ...appForm, maintenanceMode: v })}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" loading={savingGeneral} onClick={() => void handleSaveGeneral()}>
              <Save className="w-4 h-4" />
              <span>Save General Settings</span>
            </Button>
          </div>
        </div>

        {/* Global Toggle Appearance Selector */}
        <div className="mt-5 rounded-2xl bg-[#141518]/85 border border-[#24262B] p-4 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Toggle Appearance
              </h3>
              <p className="text-xs text-[#92949A] mt-0.5">
                Choose one global toggle style applied immediately across the entire NAERO website and Fortress console.
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#B51F32] border border-[#B51F32]/40 bg-[#B51F32]/10 px-2.5 py-1 shrink-0">
              Active: {TOGGLE_STYLE_OPTIONS.find((o) => o.id === toggleStyle)?.name ?? toggleStyle}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {TOGGLE_STYLE_OPTIONS.map((opt) => {
              const isSelected = toggleStyle === opt.id;
              const isSaving = savingToggleStyle === opt.id;
              const previewChecked = togglePreviewStates[opt.id];
              return (
                <div
                  key={opt.id}
                  onClick={() => {
                    if (!savingToggleStyle && !isSelected) {
                      void handleSelectToggleStyle(opt.id);
                    }
                  }}
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!savingToggleStyle && !isSelected) {
                        void handleSelectToggleStyle(opt.id);
                      }
                    }
                  }}
                  className={cn(
                    'group relative flex flex-col justify-between gap-4 border p-4 cursor-pointer transition-colors duration-200',
                    'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
                    isSelected
                      ? 'border-[#B51F32] bg-[#1B1D21]'
                      : 'border-[#24262B] bg-[#0D0E10] hover:border-[#383B42] hover:bg-[#141518]'
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F2F1ED] truncate">{opt.name}</p>
                        <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#666A73] mt-0.5 truncate">
                          {opt.tagline}
                        </p>
                      </div>
                      {isSelected && (
                        <span className="inline-flex h-5 w-5 items-center justify-center bg-[#B51F32] text-[#F2F1ED] shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center justify-between gap-3 border border-[#24262B] bg-[#08090B] px-3 py-2.5"
                    >
                      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#92949A]">
                        {previewChecked ? 'ON' : 'OFF'}
                      </span>
                      <Switch
                        styleOverride={opt.id}
                        checked={previewChecked}
                        aria-label={`Preview ${opt.name} toggle`}
                        onCheckedChange={(v) =>
                          setTogglePreviewStates((prev) => ({ ...prev, [opt.id]: v }))
                        }
                      />
                    </div>

                    <p className="text-[11px] text-[#92949A] leading-relaxed">
                      {opt.description}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant={isSelected ? 'primary' : 'secondary'}
                    size="sm"
                    loading={isSaving}
                    disabled={isSelected || Boolean(savingToggleStyle)}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSelectToggleStyle(opt.id);
                    }}
                    className="w-full"
                  >
                    <span>{isSelected ? 'Active Style' : 'Apply Style'}</span>
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
        </>
      )}

      {subTab === 'supabase' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Supabase Database, Storage & Edge Integration
                </h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Uses Supabase PostgreSQL (Transaction Pooler :6543 or Direct :5432), Supabase Storage (
                  <code className="text-[#F2F1ED]">{supaSummary?.bucketName || 'naero-media'}</code>), and Supabase Edge Loader sync. Leave secret inputs blank to preserve existing values.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" loading={syncingSupabase} onClick={() => void handleSyncToSupabase()}>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Sync Loader & Media</span>
                </Button>
                <Button variant="secondary" size="sm" loading={testingSupabase} onClick={() => void handleTestSupabase()}>
                  <Activity className="w-3.5 h-3.5" />
                  <span>Test Supabase Connection</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5">
                <span className="text-[#666A73] block">DB Provider / Source</span>
                <span className="font-mono text-white font-medium mt-1 block truncate">
                  {supaSummary?.databaseProvider || 'none'} ({supaSummary?.databaseSourceEnvVar || 'not set'})
                </span>
              </div>
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5">
                <span className="text-[#666A73] block">Supabase Project Ref</span>
                <span className="font-mono text-white font-medium mt-1 block">
                  {supaSummary?.projectRef || 'Not detected'}
                </span>
              </div>
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5">
                <span className="text-[#666A73] block">Pooler Mode</span>
                <span className="font-mono text-white font-medium mt-1 block">
                  {supaSummary?.databasePoolerMode || 'unknown'}
                </span>
              </div>
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5">
                <span className="text-[#666A73] block">DB Endpoint Preview</span>
                <span className="font-mono text-[#F2F1ED] mt-1 block truncate" title={supaSummary?.databaseUrlPreview || ''}>
                  {supaSummary?.databaseUrlPreview || 'No DB URL set'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Supabase Project URL (SUPABASE_URL)"
                value={supaUrl}
                onChange={(e) => setSupaUrl(e.target.value)}
                placeholder="https://your-project-ref.supabase.co"
                className="font-mono text-xs"
              />
              <Input
                label={
                  supaSummary?.hasServiceRoleKey
                    ? `Service Role Key (${supaSummary.serviceKeyPreview} — blank keeps saved)`
                    : 'Supabase Service Role Key (SUPABASE_SERVICE_ROLE_KEY)'
                }
                type="password"
                value={supaServiceKeyInput}
                onChange={(e) => setSupaServiceKeyInput(e.target.value)}
                placeholder="Paste Supabase service_role / secret key..."
                className="font-mono text-xs"
              />
              <Input
                label={
                  supaSummary?.hasDatabaseUrl
                    ? `Supabase PostgreSQL URI (${supaSummary.databaseUrlPreview} — blank keeps saved)`
                    : 'Supabase PostgreSQL URI (SUPABASE_DATABASE_URL / DATABASE_URL)'
                }
                type="password"
                value={supaDbUrlInput}
                onChange={(e) => setSupaDbUrlInput(e.target.value)}
                placeholder="postgresql://postgres.<ref>:<password>@aws-0-...pooler.supabase.com:6543/postgres"
                className="font-mono text-xs"
              />
              <Input
                label={
                  supaSummary?.hasAnonKey
                    ? `Supabase Anon Key (${supaSummary.anonKeyPreview} — blank keeps saved)`
                    : 'Supabase Anon / Publishable Key (Optional)'
                }
                type="password"
                value={supaAnonKeyInput}
                onChange={(e) => setSupaAnonKeyInput(e.target.value)}
                placeholder="Optional eyJ... or sb_publishable_... key"
                className="font-mono text-xs"
              />
              <Input
                label="Supabase Edge Loader URL (Optional)"
                value={supaEdgeUrl}
                onChange={(e) => setSupaEdgeUrl(e.target.value)}
                placeholder="https://your-project-ref.supabase.co/functions/v1/loader"
                className="font-mono text-xs"
              />
              <Input
                label="Supabase Media Storage Bucket"
                value={supaBucketName}
                onChange={(e) => setSupaBucketName(e.target.value)}
                placeholder="naero-media"
                className="font-mono text-xs"
              />
            </div>

            {supabaseChecks.length > 0 && (
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] divide-y divide-[#24262B]/70">
                {supabaseChecks.map((chk) => (
                  <div key={chk.name} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full shrink-0',
                            chk.ok ? 'bg-[#F2F1ED]' : 'bg-[#92949A]'
                          )}
                        />
                        <span className="font-medium text-white">{chk.name}</span>
                        {chk.latencyMs > 0 && (
                          <span className="font-mono text-[11px] text-[#666A73]">{chk.latencyMs}ms</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#D8D8D5] mt-0.5 truncate" title={chk.detail}>
                        {chk.detail}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'font-mono text-[11px] shrink-0',
                        chk.ok ? 'text-[#F2F1ED]' : 'text-[#92949A]'
                      )}
                    >
                      {chk.ok ? 'PASS' : chk.status ? `HTTP ${chk.status}` : 'CHECK'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="primary" size="md" loading={savingSupabase} onClick={() => void handleSaveSupabase()}>
                <Save className="w-4 h-4" />
                <span>Save Supabase Configuration</span>
              </Button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Supabase SQL Schema (supabase/schema.sql)</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Automatically applied when <code className="text-[#F2F1ED]">SUPABASE_DATABASE_URL</code> is connected, or paste manually in Supabase SQL Editor.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" loading={loadingSchema} onClick={() => void handleLoadSupabaseSchema()}>
                  <Database className="w-3.5 h-3.5" />
                  <span>{supabaseSchemaSql ? 'Reload Schema SQL' : 'Inspect Schema SQL'}</span>
                </Button>
                {supabaseSchemaSql && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(supabaseSchemaSql);
                      setSchemaCopied(true);
                      toast({ type: 'success', title: 'Copied supabase/schema.sql' });
                      setTimeout(() => setSchemaCopied(false), 1800);
                    }}
                  >
                    {schemaCopied ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{schemaCopied ? 'Copied' : 'Copy SQL'}</span>
                  </Button>
                )}
              </div>
            </div>

            {supabaseSchemaSql && (
              <textarea
                readOnly
                rows={10}
                value={supabaseSchemaSql}
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-[11px] text-[#F2F1ED] focus:outline-none"
              />
            )}
          </div>
        </div>
      )}

      {subTab === 'authentication' && appForm && diag && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Persistent Sessions & Encryption Health
                </h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Cookie-only <code className="text-[#F2F1ED]">HttpOnly</code> sessions with automatic sliding refresh. Zero auth tokens are ever stored in browser localStorage.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setConfirmRevokeOthers(true)}>
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Sign Out All Other Sessions</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4">
                <span className="text-[#666A73] block">Signing Secret (AUTH_SECRET)</span>
                <span className={cn('font-mono font-medium mt-1 block', diag.authSecretPersistent ? 'text-[#F2F1ED]' : 'text-[#92949A]')}>
                  {diag.authSecretPersistent ? `Persistent (${diag.authSecretSource})` : 'Ephemeral fallback — set AUTH_SECRET'}
                </span>
              </div>
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4">
                <span className="text-[#666A73] block">Vault Key (FORTRESS_ENCRYPTION_KEY)</span>
                <span className={cn('font-mono font-medium mt-1 block', diag.encryptionKeyPersistent ? 'text-[#F2F1ED]' : 'text-[#92949A]')}>
                  {diag.encryptionKeyPersistent ? `Persistent (${diag.encryptionKeySource})` : 'Ephemeral fallback — set FORTRESS_ENCRYPTION_KEY'}
                </span>
              </div>
              <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4">
                <Input
                  label="Session TTL (Hours, 1–4320)"
                  type="number"
                  min={1}
                  max={4320}
                  value={String(appForm.sessionTtlHours)}
                  onChange={(e) =>
                    setAppForm({ ...appForm, sessionTtlHours: Number(e.target.value) || 168 })
                  }
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button variant="primary" size="sm" loading={savingGeneral} onClick={() => void handleSaveGeneral()}>
                <Save className="w-3.5 h-3.5" />
                <span>Save Session TTL</span>
              </Button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#24262B] flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Active Sessions</h3>
              <span className="text-[11px] font-mono text-[#666A73]">
                {data?.activeSessions.length || 0} active
              </span>
            </div>
            <div className="divide-y divide-[#24262B]/70 max-h-[380px] overflow-y-auto">
              {(data?.activeSessions || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-[#666A73]">No active sessions recorded.</div>
              ) : (
                data?.activeSessions.map((sess) => {
                  const isCurrent = sess.id === data.currentSessionId;
                  return (
                    <div
                      key={sess.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-white">{sess.username}</span>
                          <span className="font-mono text-[11px] text-[#666A73]">{sess.role}</span>
                          {isCurrent && (
                            <span className="px-2 py-0.5 rounded bg-[#F2F1ED]/10 border border-[#B51F32]/30 text-[#F2F1ED] text-[10px]">
                              Current Session
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#D8D8D5] mt-0.5 truncate">
                          {sess.ipAddress || 'unknown IP'} · Expires {new Date(sess.expiresAt).toLocaleString()}
                          {sess.userAgent ? ` · ${sess.userAgent}` : ''}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRevokeSessionTarget(sess)}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#B51F32]" />
                        <span>Revoke</span>
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'lootlabs' && (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">LootLabs Credentials & Security</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Blank token inputs never overwrite saved credentials.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateSection && (
                <Button variant="ghost" size="sm" onClick={() => onNavigateSection('lootlabs')}>
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Full LootLabs & Checkpoints</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" loading={testingLootlabs} onClick={() => void handleTestLootlabs()}>
                <Activity className="w-3.5 h-3.5" />
                <span>Test Connection</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label={
                data?.lootlabsSummary.hasApiToken
                  ? 'LootLabs API Token (Configured — leave blank to keep)'
                  : 'LootLabs API Token'
              }
              type="password"
              value={llApiTokenInput}
              onChange={(e) => setLlApiTokenInput(e.target.value)}
              placeholder="Paste new LOOTLABS_API_TOKEN..."
              className="font-mono text-xs"
            />
            <Input
              label={
                data?.lootlabsSummary.hasAntiBypassToken
                  ? `Anti-Bypass Token (${data.lootlabsSummary.antiBypassTokenPreview} — blank keeps existing)`
                  : 'Anti-Bypass Token'
              }
              type="password"
              value={llAntiBypassInput}
              onChange={(e) => setLlAntiBypassInput(e.target.value)}
              placeholder="Paste new Anti-Bypass token..."
              className="font-mono text-xs"
            />
            <Input
              label="Return URL"
              value={llReturnUrl}
              onChange={(e) => setLlReturnUrl(e.target.value)}
              className="font-mono text-xs"
            />
            <Input
              label="Postback URL"
              value={llPostbackUrl}
              onChange={(e) => setLlPostbackUrl(e.target.value)}
              className="font-mono text-xs"
            />
            <Input
              label="Claim URL"
              value={llClaimUrl}
              onChange={(e) => setLlClaimUrl(e.target.value)}
              className="font-mono text-xs"
            />
            <Input
              label="Session TTL (Minutes)"
              type="number"
              min={5}
              max={240}
              value={String(llTtlMinutes)}
              onChange={(e) => setLlTtlMinutes(Number(e.target.value) || 45)}
            />
          </div>

          <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[#F2F1ED] font-semibold block">
                Anti-Bypass Redirect Endpoint (Server 302)
              </span>
              <code className="font-mono text-xs text-white break-all select-all">
                {data?.lootlabsSummary.antiBypassRedirectEndpoint ||
                  `${typeof window !== 'undefined' ? window.location.origin : 'https://naero.cyou'}/api/access/lootlabs/redirect`}
              </code>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                const targetUrl =
                  data?.lootlabsSummary.antiBypassRedirectEndpoint ||
                  `${typeof window !== 'undefined' ? window.location.origin : 'https://naero.cyou'}/api/access/lootlabs/redirect`;
                await navigator.clipboard.writeText(targetUrl);
                setCopiedAbRedirect(true);
                setTimeout(() => setCopiedAbRedirect(false), 1500);
              }}
            >
              {copiedAbRedirect ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAbRedirect ? 'Copied' : 'Copy Redirect'}</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <NaeroDropdown
              label="Ad Category (Tier)"
              value={String(llTierId)}
              onChange={(v) => setLlTierId(Number(v) || 1)}
              options={[
                { value: '1', label: '1 · Trending & Recommended' },
                { value: '2', label: '2 · Gaming Offers' },
                { value: '3', label: '3 · Profit Maximization' },
                { value: '4', label: '4 · Max Profit & Software' },
              ]}
            />
            <NaeroDropdown
              label="Number of Tasks (1–5)"
              value={String(llTaskCount)}
              onChange={(v) => setLlTaskCount(Number(v) || 3)}
              options={[1, 2, 3, 4, 5].map((n) => ({
                value: String(n),
                label: `${n} ${n === 1 ? 'Task' : 'Tasks'}`,
              }))}
            />
            <NaeroDropdown
              label="Locker Theme"
              value={String(llTheme)}
              onChange={(v) => setLlTheme(Number(v) || 1)}
              options={[
                { value: '1', label: '1 · Classic' },
                { value: '2', label: '2 · Sims' },
                { value: '3', label: '3 · Minecraft' },
                { value: '4', label: '4 · GTA' },
                { value: '5', label: '5 · Space' },
              ]}
            />
          </div>

          <Input
            label="Locker Thumbnail URL (Optional HTTPS)"
            value={llThumbnail}
            onChange={(e) => setLlThumbnail(e.target.value)}
            placeholder="https://example.com/naero-thumb.png"
            className="font-mono text-xs"
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Enable LootLabs Flow</span>
              <Switch checked={llEnabled} onCheckedChange={setLlEnabled} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Enforce Anti-Bypass</span>
              <Switch checked={llAntiBypassEnabled} onCheckedChange={setLlAntiBypassEnabled} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Dynamic Fresh Links</span>
              <Switch checked={llDynamicEnabled} onCheckedChange={setLlDynamicEnabled} />
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" loading={savingLootlabs} onClick={() => void handleSaveLootlabs()}>
              <Save className="w-4 h-4" />
              <span>Save LootLabs Settings</span>
            </Button>
          </div>
        </div>
      )}

      {subTab === 'discord' && (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Discord Bot Permanent Configuration</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Stored AES-256-GCM encrypted in PostgreSQL and mirrored to <code className="text-[#F2F1ED]">integration_secrets</code>.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateSection && (
                <Button variant="ghost" size="sm" onClick={() => onNavigateSection('discord-bot')}>
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Bot Host Console</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" loading={testingDiscord} onClick={() => void handleTestDiscord()}>
                <Activity className="w-3.5 h-3.5" />
                <span>Test Discord Connection</span>
              </Button>
            </div>
          </div>

          {discordTestMsg && (
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-2.5 text-xs text-[#F2F1ED]">
              {discordTestMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label={
                data?.discordSettings.hasToken
                  ? `Discord Bot Token (${data.discordSettings.tokenPreview} — blank keeps saved)`
                  : 'Discord Bot Token'
              }
              type="password"
              value={dcTokenInput}
              onChange={(e) => setDcTokenInput(e.target.value)}
              placeholder="Paste new DISCORD_TOKEN..."
              className="font-mono text-xs"
            />
            <Input
              label="Application / Client ID"
              value={dcClientId}
              onChange={(e) => setDcClientId(e.target.value)}
              placeholder="17-22 digit Snowflake ID"
              className="font-mono text-xs"
            />
            <Input
              label="Server / Guild ID"
              value={dcGuildId}
              onChange={(e) => setDcGuildId(e.target.value)}
              placeholder="17-22 digit Snowflake ID"
              className="font-mono text-xs"
            />
            <Input
              label="Owner ID"
              value={dcOwnerId}
              onChange={(e) => setDcOwnerId(e.target.value)}
              placeholder="17-22 digit Snowflake ID"
              className="font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#F2F1ED] block">Role IDs Map (JSON / CSV)</span>
              <textarea
                rows={3}
                value={dcRoleIdsJson}
                onChange={(e) => setDcRoleIdsJson(e.target.value)}
                placeholder='{"verified":"...","admin":"..."}'
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-xs text-white focus:outline-none focus:border-[#666A73]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#F2F1ED] block">Channel IDs Map (JSON / CSV)</span>
              <textarea
                rows={3}
                value={dcChannelIdsJson}
                onChange={(e) => setDcChannelIdsJson(e.target.value)}
                placeholder='{"verify":"...","logs":"..."}'
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-xs text-white focus:outline-none focus:border-[#666A73]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#F2F1ED] block">Verification Settings</span>
              <textarea
                rows={3}
                value={dcVerificationJson}
                onChange={(e) => setDcVerificationJson(e.target.value)}
                placeholder='{"codeTtlMinutes":5,"maxAttempts":5}'
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-xs text-white focus:outline-none focus:border-[#666A73]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] p-4">
            <div>
              <p className="text-xs font-medium text-white">Auto-start Discord Bot on Backend Boot</p>
              <p className="text-[11px] text-[#666A73]">Automatically reconnects after Railway restarts/deploys.</p>
            </div>
            <Switch checked={dcAutoStart} onCheckedChange={setDcAutoStart} />
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" loading={savingDiscord} onClick={() => void handleSaveDiscord()}>
              <Save className="w-4 h-4" />
              <span>Save Discord Settings</span>
            </Button>
          </div>
        </div>
      )}

      {subTab === 'telegram' && (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Telegram Bot Permanent Configuration</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Bot token, chat IDs, and persistent runtime snapshots are synced to PostgreSQL.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateSection && (
                <Button variant="ghost" size="sm" onClick={() => onNavigateSection('telegram-bot')}>
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Telegram Console</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" loading={testingTelegram} onClick={() => void handleTestTelegram()}>
                <Activity className="w-3.5 h-3.5" />
                <span>Test Telegram Connection</span>
              </Button>
            </div>
          </div>

          {telegramTestMsg && (
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-2.5 text-xs text-[#F2F1ED]">
              {telegramTestMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label={
                data?.telegramSettings.hasToken
                  ? `Telegram Bot Token (${data.telegramSettings.tokenPreview} — blank keeps saved)`
                  : 'Telegram Bot Token'
              }
              type="password"
              value={tgTokenInput}
              onChange={(e) => setTgTokenInput(e.target.value)}
              placeholder="Paste new TELEGRAM_BOT_TOKEN..."
              className="font-mono text-xs"
            />
            <Input
              label="Owner Telegram User ID"
              value={tgOwnerId}
              onChange={(e) => setTgOwnerId(e.target.value)}
              placeholder="Numeric Telegram ID"
              className="font-mono text-xs"
            />
            <Input
              label="Primary Channel / Group Chat ID"
              value={tgChannelId}
              onChange={(e) => setTgChannelId(e.target.value)}
              placeholder="-100... or @channel"
              className="font-mono text-xs"
            />
            <Input
              label="Allowed / Extra Chat IDs (JSON or CSV)"
              value={tgChatIdsJson}
              onChange={(e) => setTgChatIdsJson(e.target.value)}
              placeholder="-100123456789, 987654321"
              className="font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Auto-start</span>
              <Switch checked={tgAutoStart} onCheckedChange={setTgAutoStart} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Support Desk</span>
              <Switch checked={tgSupportEnabled} onCheckedChange={setTgSupportEnabled} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Verify Menu</span>
              <Switch checked={tgVerifyEnabled} onCheckedChange={setTgVerifyEnabled} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Key Claim</span>
              <Switch checked={tgKeyClaimEnabled} onCheckedChange={setTgKeyClaimEnabled} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 flex items-center justify-between gap-2">
              <span className="text-xs text-white">Loader Menu</span>
              <Switch checked={tgLoaderMenuEnabled} onCheckedChange={setTgLoaderMenuEnabled} />
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" loading={savingTelegram} onClick={() => void handleSaveTelegram()}>
              <Save className="w-4 h-4" />
              <span>Save Telegram Settings</span>
            </Button>
          </div>
        </div>
      )}

      {subTab === 'loader' && (
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Loader Persistence & Delivery Policy</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Live published version: <code className="text-[#F2F1ED]">v{data?.loaderSummary.published?.version || '1.0.0'}</code> · Checksum{' '}
                <code className="text-[#F2F1ED]">{data?.loaderSummary.published?.checksum || '—'}</code>. Existing DB versions are never overwritten on redeploy.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateSection && (
                <Button variant="ghost" size="sm" onClick={() => onNavigateSection('loader-editor')}>
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Loader Code Editor</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" loading={testingLoader} onClick={() => void handleTestLoader()}>
                <Activity className="w-3.5 h-3.5" />
                <span>Test Loader Delivery</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Public / Edge Loader Endpoint"
              value={ldrPublicEndpoint}
              onChange={(e) => setLdrPublicEndpoint(e.target.value)}
              className="font-mono text-xs"
            />
            <Input
              label="Minimum Loader Version"
              value={ldrMinVersion}
              onChange={(e) => setLdrMinVersion(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Require Valid License Key</p>
                <p className="text-[11px] text-[#666A73]">Enforce ?key= or X-Naero-Key header on /api/loader</p>
              </div>
              <Switch checked={ldrRequireKey} onCheckedChange={setLdrRequireKey} />
            </div>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Auto-Obfuscate Delivery with Cipher</p>
                <p className="text-[11px] text-[#666A73]">Apply Cipher Extreme protection when serving executors</p>
              </div>
              <Switch checked={ldrAutoObfuscate} onCheckedChange={setLdrAutoObfuscate} />
            </div>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" loading={savingLoader} onClick={() => void handleSaveLoaderSettings()}>
              <Save className="w-4 h-4" />
              <span>Save Loader Settings</span>
            </Button>
          </div>
        </div>
      )}

      {subTab === 'secrets' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">Add or Update Encrypted Secret</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Centralized AES-256-GCM secrets manager for Resend, Supabase, webhooks, custom API tokens, and integrations. Complete secret values are never returned to the browser.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <NaeroDropdown
                label="Integration"
                value={secIntegration}
                onChange={(val) => setSecIntegration(val)}
                options={[
                  { value: 'custom', label: 'Custom / Webhook' },
                  { value: 'lootlabs', label: 'LootLabs' },
                  { value: 'discord', label: 'Discord' },
                  { value: 'telegram', label: 'Telegram' },
                  { value: 'resend', label: 'Resend Email' },
                  { value: 'supabase', label: 'Supabase' },
                  { value: 'database', label: 'Database' },
                ]}
              />
              <Input
                label="Key Name"
                value={secKeyName}
                onChange={(e) => setSecKeyName(e.target.value.toUpperCase())}
                placeholder="WEBHOOK_URL or API_KEY"
                className="font-mono text-xs"
              />
              <Input
                label="Display Label"
                value={secLabel}
                onChange={(e) => setSecLabel(e.target.value)}
                placeholder="Primary Webhook Secret"
              />
              <NaeroDropdown
                label="Category"
                value={secCategory}
                onChange={(val) => setSecCategory(val)}
                options={[
                  { value: 'credential', label: 'Credential / API Key' },
                  { value: 'token', label: 'Bot / Service Token' },
                  { value: 'webhook', label: 'Webhook URL' },
                  { value: 'config', label: 'Config Value' },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-3">
                <Input
                  label="Secret Value"
                  type={secIsSecret ? 'password' : 'text'}
                  value={secValue}
                  onChange={(e) => setSecValue(e.target.value)}
                  placeholder="Enter full credential or webhook URL..."
                  className="font-mono text-xs"
                />
              </div>
              <div className="flex items-center justify-between gap-3 h-10 px-3 rounded-xl bg-[#08090B] border border-[#24262B]">
                <span className="text-xs text-white">Mask Preview</span>
                <Switch checked={secIsSecret} onCheckedChange={setSecIsSecret} />
              </div>
            </div>

            <div className="flex justify-end">
              <Button variant="primary" size="md" loading={savingSecret} onClick={() => void handleUpsertVaultSecret()}>
                <KeyRound className="w-4 h-4" />
                <span>Encrypt & Save to Vault</span>
              </Button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#24262B] flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Encrypted Vault Inventory</h3>
              <span className="text-[11px] font-mono text-[#666A73]">{data?.secrets.length || 0} entries</span>
            </div>
            <div className="divide-y divide-[#24262B]/70 max-h-[420px] overflow-y-auto">
              {(data?.secrets || []).length === 0 ? (
                <div className="p-8 text-center text-xs text-[#666A73]">
                  No encrypted credentials saved in vault yet.
                </div>
              ) : (
                data?.secrets.map((sec) => (
                  <div
                    key={sec.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded bg-[#141518] border border-[#24262B] text-[10px] uppercase font-mono text-[#F2F1ED]">
                          {sec.integration}
                        </span>
                        <span className="font-mono font-semibold text-white">{sec.keyName}</span>
                        <span className="text-[#666A73]">{sec.label}</span>
                      </div>
                      <p className="font-mono text-[11px] text-[#D8D8D5] mt-1">
                        Preview: {sec.maskedPreview || '••••'} · Updated {new Date(sec.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteSecretTarget(sec)}>
                      <Trash2 className="w-3.5 h-3.5 text-[#B51F32]" />
                      <span>Delete</span>
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Download className="w-4 h-4 text-white mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-semibold text-white">Export Configuration Snapshot</h3>
                <p className="text-xs text-[#666A73] mt-1 leading-relaxed">
                  Exports general settings, LootLabs URLs & rules, loader settings & version history, Discord/Telegram bot configs, and a masked inventory list. Complete encrypted secret values are never included in downloads.
                </p>
              </div>
            </div>
            <Button variant="premium" size="md" loading={exportingBackup} onClick={() => void handleExportBackup()}>
              <Download className="w-4 h-4" />
              <span>Download JSON Snapshot</span>
            </Button>
          </div>

          <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Upload className="w-4 h-4 text-white mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-base font-semibold text-white">Restore Configuration Backup</h3>
                <p className="text-xs text-[#666A73] mt-1 leading-relaxed">
                  Safely restores settings, LootLabs routing, and missing loader versions without erasing existing secrets or admin accounts.
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#24262B] bg-[#141518] text-xs text-[#F2F1ED] hover:text-white cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Choose Backup JSON File</span>
              <input type="file" accept="application/json,.json" className="hidden" onChange={handleBackupFileSelected} />
            </label>

            <textarea
              rows={5}
              value={restoreJsonText}
              onChange={(e) => setRestoreJsonText(e.target.value)}
              placeholder='Paste exported Naero configuration JSON here...'
              className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 font-mono text-xs text-white focus:outline-none focus:border-[#666A73]"
            />

            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="md"
                disabled={!restoreJsonText.trim()}
                loading={restoringBackup}
                onClick={() => setConfirmRestoreOpen(true)}
              >
                <span>Restore Snapshot</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmations */}
      <WarningModal
        open={Boolean(revokeSessionTarget)}
        onClose={() => setRevokeSessionTarget(null)}
        title="Revoke Authentication Session?"
        description={`Sign out ${revokeSessionTarget?.username || 'this session'} (${revokeSessionTarget?.ipAddress || 'unknown IP'}) immediately.`}
        confirmLabel="Revoke Session"
        loading={revokingBusy}
        onConfirm={() => void handleRevokeSession()}
      />

      <WarningModal
        open={confirmRevokeOthers}
        onClose={() => setConfirmRevokeOthers(false)}
        title="Revoke All Other Sessions?"
        description="All other browser sessions for your administrator account will be signed out immediately."
        confirmLabel="Revoke Others"
        loading={revokingBusy}
        onConfirm={() => void handleRevokeOtherSessions()}
      />

      <WarningModal
        open={Boolean(deleteSecretTarget)}
        onClose={() => setDeleteSecretTarget(null)}
        title="Delete Vault Entry?"
        description={`Remove ${deleteSecretTarget?.keyName || 'this secret'} from integration_secrets permanently.`}
        confirmLabel="Delete Secret"
        onConfirm={() => void handleDeleteVaultSecret()}
      />

      <ConfirmationModal
        open={confirmRestoreOpen}
        onClose={() => setConfirmRestoreOpen(false)}
        title="Restore Configuration Snapshot?"
        description="Applies non-secret settings and any loader versions from the backup JSON without wiping saved credentials."
        confirmLabel="Restore Now"
        loading={restoringBackup}
        onConfirm={() => void handleRestoreBackup()}
      />
    </div>
  );
}

function StatusTile({
  icon: Icon,
  title,
  ok,
  detail,
}: {
  icon: typeof Database;
  title: string;
  ok: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-4 flex items-start gap-3">
      <div className="w-8 h-8 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4 text-[#F2F1ED]" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">{title}</span>
          {ok ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#F2F1ED]">
              <CheckCircle2 className="w-3 h-3" />
              <span>Ready</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#92949A]">
              <ShieldCheck className="w-3 h-3" />
              <span>Check</span>
            </span>
          )}
        </div>
        <p className="text-[11px] text-[#666A73] mt-1 truncate" title={detail}>
          {detail}
        </p>
      </div>
    </div>
  );
}
