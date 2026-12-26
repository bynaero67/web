import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderTree,
  KeyRound,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiFetch, getAuthHeaders } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { NaeroDropdown } from '../dropdowns';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';

type TelegramSubTab = 'host' | 'env' | 'config' | 'message' | 'files';

interface TelegramFileEntry {
  path: string;
  sizeBytes: number;
}

interface TelegramInfoResponse {
  ready: boolean;
  archiveName: string;
  fileCount: number;
  totalBytes: number;
  savedEnvReady?: boolean;
  savedEnvHasToken?: boolean;
  savedEnvKeyCount?: number;
  savedEnvMissingKeys?: string[];
  files: TelegramFileEntry[];
}

interface TelegramLogEntry {
  id: number;
  ts: string;
  stream: 'stdout' | 'stderr' | 'host';
  line: string;
}

interface TelegramEnvKeySummary {
  name: string;
  configured: boolean;
  maskedValue: string;
  rawValue?: string;
  isSecret: boolean;
}

interface TelegramHostConfig {
  brandName: string;
  welcomeText: string;
  footerText: string;
  supportEnabled: boolean;
  verifyEnabled: boolean;
  keyClaimEnabled: boolean;
  loaderMenuEnabled: boolean;
  alwaysOnline: boolean;
  autoRestartOnCrash: boolean;
}

interface TelegramHostSnapshot {
  status: 'stopped' | 'starting' | 'online' | 'restarting' | 'error';
  activeEngine?: 'none' | 'python' | 'node';
  pid: number | null;
  startedAt: string | null;
  uptimeSeconds: number;
  lastError: string | null;
  lastHeartbeatAt: string | null;
  crashCount: number;
  restartAttempt: number;
  nextRestartAt: string | null;
  autoStart: boolean;
  alwaysOnline: boolean;
  autoRestartOnCrash: boolean;
  pythonRuntime: {
    pythonPath: string;
    available: boolean;
    pythonAvailable?: boolean;
    engine?: 'python' | 'node';
    version: string | null;
    detail: string;
  };
  botIdentity: {
    id: string;
    username: string;
    tag: string;
  } | null;
  env: {
    hasEnv: boolean;
    valid: boolean;
    validationError: string | null;
    keyCount: number;
    hasToken: boolean;
    tokenPreview: string | null;
    ownerId: string | null;
    channelId: string | null;
    keys: TelegramEnvKeySummary[];
    editableRawEnv: string;
  };
  config: TelegramHostConfig;
  logs: TelegramLogEntry[];
  updatedAt: string;
}

interface TelegramChatItem {
  chat_id: string;
  title: string;
  chat_type: string;
}

const RAW_TG_ENV_TEMPLATE = `TELEGRAM_BOT_TOKEN=PASTE_YOUR_BOTFATHER_TOKEN
# Optional: Add your numeric Telegram ID to run /keygen or /announce inside Telegram
# OWNER_ID=
# Optional: Default group or @channel for broadcasts
# TELEGRAM_CHANNEL_ID=`;

const SUB_TABS: Array<{ id: TelegramSubTab; label: string; icon: typeof Terminal }> = [
  { id: 'host', label: 'Host & Logs', icon: Terminal },
  { id: 'env', label: 'Token & .env', icon: KeyRound },
  { id: 'config', label: 'Menu & Features', icon: SlidersHorizontal },
  { id: 'message', label: 'Send Message', icon: MessageSquare },
  { id: 'files', label: 'Python Files & ZIP', icon: FileCode2 },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(seconds: number): string {
  if (seconds <= 0) return '00:00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function FortressTelegramPanel() {
  const [subTab, setSubTab] = useState<TelegramSubTab>('host');
  const [snapshot, setSnapshot] = useState<TelegramHostSnapshot | null>(null);
  const [loadingHost, setLoadingHost] = useState(true);
  const [lifecycleBusy, setLifecycleBusy] = useState<string | null>(null);

  // Bot Token & Raw .env state (persisted visibly)
  const [tokenDraft, setTokenDraft] = useState('');
  const [rawEnvDraft, setRawEnvDraft] = useState('');
  const [envDirty, setEnvDirty] = useState(false);
  const [autoStartDraft, setAutoStartDraft] = useState(true);
  const [savingEnv, setSavingEnv] = useState(false);

  // Config & menu state
  const [configDraft, setConfigDraft] = useState<TelegramHostConfig>({
    brandName: 'Naero',
    welcomeText:
      'Welcome to Naero Automation Hub. Verify your account, claim your access key, copy the PC or Mobile loader, or open a support ticket with staff.',
    footerText: 'Naero · Telegram Automation Platform',
    supportEnabled: true,
    verifyEnabled: true,
    keyClaimEnabled: true,
    loaderMenuEnabled: true,
    alwaysOnline: true,
    autoRestartOnCrash: true,
  });
  const [savingConfig, setSavingConfig] = useState(false);

  // Message state
  const [chats, setChats] = useState<TelegramChatItem[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [targetChatId, setTargetChatId] = useState('');
  const [msgTitle, setMsgTitle] = useState('');
  const [msgContent, setMsgContent] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Python source explorer
  const [info, setInfo] = useState<TelegramInfoResponse | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadingEnv, setDownloadingEnv] = useState(false);
  const [includeEnvInZip, setIncludeEnvInZip] = useState(true);
  const [fileQuery, setFileQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [originalContent, setOriginalContent] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [savingFile, setSavingFile] = useState(false);

  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const applySnapshot = useCallback(
    (data: TelegramHostSnapshot, syncDrafts = true) => {
      setSnapshot(data);
      setAutoStartDraft(data.autoStart);
      if (syncDrafts) {
        setConfigDraft(data.config);
        if (!envDirty && data.env.editableRawEnv) {
          setRawEnvDraft(data.env.editableRawEnv);
        }
      }
      if (!targetChatId && data.env.channelId) {
        setTargetChatId(data.env.channelId);
      } else if (!targetChatId && data.env.ownerId) {
        setTargetChatId(data.env.ownerId);
      }
    },
    [envDirty, targetChatId]
  );

  const loadHost = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingHost(true);
      const res = await apiFetch<TelegramHostSnapshot & { error?: string }>('/api/fortress/telegram/host');
      if (res.ok && res.data) {
        applySnapshot(res.data, !silent);
      } else if (!silent) {
        toast({
          type: 'error',
          title: 'Telegram Host Unavailable',
          description: res.data?.error || 'Could not query hosted Telegram bot runtime.',
        });
      }
      if (!silent) setLoadingHost(false);
    },
    [applySnapshot, toast]
  );

  useEffect(() => {
    void loadHost(false);
  }, [loadHost]);

  useEffect(() => {
    if (
      !snapshot ||
      (snapshot.status !== 'starting' && snapshot.status !== 'online' && snapshot.status !== 'restarting')
    ) {
      return;
    }
    const interval = setInterval(() => {
      void loadHost(true);
    }, 3000);
    return () => clearInterval(interval);
  }, [snapshot?.status, loadHost]);

  useEffect(() => {
    if (subTab === 'host' && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [snapshot?.logs.length, subTab]);

  const handleLifecycle = async (action: 'start' | 'stop' | 'restart') => {
    setLifecycleBusy(action);
    const res = await apiFetch<TelegramHostSnapshot & { error?: string }>(
      `/api/fortress/telegram/${action}`,
      { method: 'POST' }
    );
    if (res.ok && res.data) {
      applySnapshot(res.data);
      toast({
        type: 'success',
        title:
          action === 'start'
            ? 'Telegram Bot Starting'
            : action === 'stop'
              ? 'Telegram Bot Stopped'
              : 'Telegram Bot Restarting',
        description:
          action === 'stop'
            ? 'Telegram bot polling disconnected.'
            : 'Telegram bot engine is running with Always-Online watchdog.',
      });
    } else {
      toast({
        type: 'error',
        title: `Failed to ${action} Telegram bot`,
        description: res.data?.error || 'Save a valid TELEGRAM_BOT_TOKEN first.',
      });
    }
    setLifecycleBusy(null);
  };

  const handleToggleSupervisor = async (
    field: 'autoStart' | 'alwaysOnline' | 'autoRestartOnCrash',
    next: boolean
  ) => {
    const res = await apiFetch<TelegramHostSnapshot & { error?: string }>('/api/fortress/telegram/env', {
      method: 'PUT',
      body: JSON.stringify({ [field]: next }),
    });
    if (res.ok && res.data) {
      applySnapshot(res.data, true);
      toast({
        type: 'success',
        title:
          field === 'autoStart'
            ? next
              ? 'Auto-Start Enabled'
              : 'Auto-Start Disabled'
            : field === 'alwaysOnline'
              ? next
                ? 'Always-Online Watchdog Enabled'
                : 'Always-Online Watchdog Disabled'
              : next
                ? 'Auto-Restart Enabled'
                : 'Auto-Restart Disabled',
      });
    } else {
      toast({ type: 'error', title: 'Update Failed', description: res.data?.error || 'Try again.' });
    }
  };

  const handleSaveTokenOnly = async (andStart = false) => {
    const trimmed = tokenDraft.trim();
    if (!trimmed) {
      toast({
        type: 'warning',
        title: 'Missing Bot Token',
        description: 'Paste your Telegram Bot Token from @BotFather first.',
      });
      return;
    }
    setSavingEnv(true);
    const res = await apiFetch<TelegramHostSnapshot & { saved?: boolean; error?: string }>(
      '/api/fortress/telegram/env',
      {
        method: 'PUT',
        body: JSON.stringify({
          botToken: trimmed,
          autoStart: autoStartDraft,
          alwaysOnline: configDraft.alwaysOnline,
          autoRestartOnCrash: configDraft.autoRestartOnCrash,
        }),
      }
    );
    if (res.ok && res.data.saved) {
      setTokenDraft('');
      setEnvDirty(false);
      applySnapshot(res.data, true);
      if (res.data.env.editableRawEnv) {
        setRawEnvDraft(res.data.env.editableRawEnv);
      }
      toast({
        type: 'success',
        title: 'Telegram Bot Token Saved',
        description: 'Token sealed with AES-256-GCM. Ready to run anywhere.',
      });
      if (andStart) {
        await handleLifecycle(snapshot?.status === 'online' ? 'restart' : 'start');
      }
    } else {
      toast({
        type: 'error',
        title: 'Invalid Telegram Bot Token',
        description: res.data?.error || 'Token should match @BotFather format (123456789:ABC...).',
      });
    }
    setSavingEnv(false);
  };

  const handleSaveEnv = async (andStart = false) => {
    if (!rawEnvDraft.trim()) {
      toast({
        type: 'warning',
        title: 'Empty Configuration',
        description: 'Paste your @BotFather token or TELEGRAM_BOT_TOKEN= first.',
      });
      return;
    }
    setSavingEnv(true);
    const res = await apiFetch<TelegramHostSnapshot & { saved?: boolean; error?: string }>(
      '/api/fortress/telegram/env',
      {
        method: 'PUT',
        body: JSON.stringify({
          rawEnv: rawEnvDraft,
          autoStart: autoStartDraft,
          alwaysOnline: configDraft.alwaysOnline,
          autoRestartOnCrash: configDraft.autoRestartOnCrash,
        }),
      }
    );
    if (res.ok && res.data.saved) {
      setEnvDirty(false);
      applySnapshot(res.data, true);
      if (res.data.env.editableRawEnv) {
        setRawEnvDraft(res.data.env.editableRawEnv);
      }
      toast({
        type: 'success',
        title: 'Telegram Vault Saved',
        description: 'Token & variables sealed with AES-256-GCM.',
      });
      if (andStart) {
        await handleLifecycle(snapshot?.status === 'online' ? 'restart' : 'start');
      }
    } else {
      toast({
        type: 'error',
        title: 'Invalid Telegram Configuration',
        description: res.data?.error || 'Check TELEGRAM_BOT_TOKEN format (OWNER_ID is optional).',
      });
    }
    setSavingEnv(false);
  };

  const handleClearEnv = async () => {
    setSavingEnv(true);
    const res = await apiFetch<TelegramHostSnapshot & { saved?: boolean }>('/api/fortress/telegram/env', {
      method: 'PUT',
      body: JSON.stringify({ clearEnv: true }),
    });
    if (res.ok && res.data) {
      setEnvDirty(false);
      setTokenDraft('');
      setRawEnvDraft('');
      applySnapshot(res.data, true);
      toast({ type: 'info', title: 'Telegram Token & .env Cleared' });
    }
    setSavingEnv(false);
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    const res = await apiFetch<{
      saved?: boolean;
      config?: TelegramHostConfig;
      error?: string;
    }>('/api/fortress/telegram/config', {
      method: 'PUT',
      body: JSON.stringify({
        ...configDraft,
        autoStart: autoStartDraft,
      }),
    });
    if (res.ok && res.data.config) {
      setConfigDraft(res.data.config);
      toast({
        type: 'success',
        title: 'Telegram Menu Saved',
        description: 'Menu layout, welcome message, and supervisor flags updated live.',
      });
      await loadHost(true);
    } else {
      toast({ type: 'error', title: 'Save Failed', description: res.data?.error || 'Could not save config.' });
    }
    setSavingConfig(false);
  };

  const loadChats = useCallback(async () => {
    setLoadingChats(true);
    const res = await apiFetch<{ chats?: TelegramChatItem[]; error?: string }>('/api/fortress/telegram/chats');
    if (res.ok && res.data.chats) {
      setChats(res.data.chats);
      if (!targetChatId && res.data.chats.length > 0) {
        setTargetChatId(res.data.chats[0].chat_id);
      }
    }
    setLoadingChats(false);
  }, [targetChatId]);

  const handleSendMessage = async () => {
    if (!targetChatId.trim()) {
      toast({ type: 'warning', title: 'Missing Chat ID', description: 'Pick a known chat or enter a Telegram Chat / @channel ID.' });
      return;
    }
    if (!msgContent.trim() && !msgTitle.trim()) {
      toast({ type: 'warning', title: 'Empty Message', description: 'Enter text or a title first.' });
      return;
    }
    setSendingMsg(true);
    const res = await apiFetch<{ ok?: boolean; sent?: { messageId: number; chatId: string }; error?: string }>(
      '/api/fortress/telegram/message',
      {
        method: 'POST',
        body: JSON.stringify({
          chatId: targetChatId.trim(),
          title: msgTitle,
          content: msgContent,
        }),
      }
    );
    if (res.ok && res.data.sent) {
      setMsgContent('');
      setMsgTitle('');
      toast({
        type: 'success',
        title: 'Telegram Message Sent',
        description: `Delivered message #${res.data.sent.messageId} to chat ${res.data.sent.chatId}.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Send Failed',
        description: res.data?.error || 'Check chat ID and bot permissions.',
      });
    }
    setSendingMsg(false);
  };

  const openBotFile = useCallback(
    async (filePath: string) => {
      setSelectedPath(filePath);
      setLoadingFile(true);
      const res = await apiFetch<{ path?: string; content?: string; error?: string }>(
        `/api/fortress/telegram/file?path=${encodeURIComponent(filePath)}`
      );
      if (res.ok && typeof res.data.content === 'string') {
        setOriginalContent(res.data.content);
        setEditorContent(res.data.content);
      } else {
        toast({
          type: 'error',
          title: 'File Load Failed',
          description: res.data?.error || `Could not open ${filePath}.`,
        });
      }
      setLoadingFile(false);
    },
    [toast]
  );

  const loadFilesInfo = useCallback(
    async (preserveSelection = true) => {
      setLoadingFiles(true);
      const res = await apiFetch<TelegramInfoResponse & { error?: string }>('/api/fortress/telegram/info');
      if (res.ok && res.data.ready) {
        setInfo(res.data);
        if (!preserveSelection || !selectedPath) {
          const preferred =
            res.data.files.find((f) => f.path === 'naero-telegram-bot/src/bot.py') ||
            res.data.files[0];
          if (preferred) void openBotFile(preferred.path);
        }
      }
      setLoadingFiles(false);
    },
    [openBotFile, selectedPath]
  );

  useEffect(() => {
    if (subTab === 'message' && snapshot?.env.valid && chats.length === 0 && !loadingChats) {
      void loadChats();
    }
    if (subTab === 'files' && !info && !loadingFiles) {
      void loadFilesInfo(false);
    }
  }, [subTab, snapshot?.env.valid, chats.length, loadingChats, loadChats, info, loadingFiles, loadFilesInfo]);

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return (info?.files ?? []).filter((f) => !q || f.path.toLowerCase().includes(q));
  }, [fileQuery, info]);

  const isFileDirty = Boolean(selectedPath) && editorContent !== originalContent;

  const handleSaveFile = async () => {
    if (!selectedPath || savingFile) return;
    setSavingFile(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/telegram/file', {
      method: 'PUT',
      body: JSON.stringify({ path: selectedPath, content: editorContent }),
    });
    if (res.ok && res.data.saved) {
      setOriginalContent(editorContent);
      toast({ type: 'success', title: 'Python File Saved', description: `Updated ${selectedPath}.` });
      await loadFilesInfo(true);
    } else {
      toast({ type: 'error', title: 'Save Failed', description: res.data?.error || 'Could not save file.' });
    }
    setSavingFile(false);
  };

  const handleDownloadEnv = async () => {
    setDownloadingEnv(true);
    try {
      const response = await fetch('/api/fortress/telegram/env/download', {
        method: 'GET',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Unable to export .env file.');
      }
      const keyCount = response.headers.get('X-Naero-Env-Keys');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = 'naero-telegram-bot.env';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      toast({
        type: 'success',
        title: 'Saved .env Downloaded',
        description: keyCount
          ? `Exported naero-telegram-bot.env (${keyCount} variables). Rename to .env inside naero-telegram-bot/.`
          : 'Exported naero-telegram-bot.env. Rename to .env inside naero-telegram-bot/.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Export Failed',
        description: err instanceof Error ? err.message : 'Unable to download .env.',
      });
    } finally {
      setDownloadingEnv(false);
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const url = `/api/fortress/telegram/download?includeEnv=${includeEnvInZip ? '1' : '0'}`;
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Download request rejected.');
      }
      const envIncluded = response.headers.get('X-Naero-Env-Included') === 'true';
      const envKeyCount = response.headers.get('X-Naero-Env-Keys') || '0';
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = info?.archiveName || 'naero-telegram-bot.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      toast({
        type: envIncluded || !includeEnvInZip ? 'success' : 'warning',
        title: envIncluded ? 'Bot Ready to Run' : 'Archive Downloaded',
        description: envIncluded
          ? `naero-telegram-bot.zip includes your saved .env (${envKeyCount} keys) inside naero-telegram-bot/.env.`
          : includeEnvInZip
            ? 'naero-telegram-bot.zip downloaded without .env because no environment is saved yet.'
            : 'Clean naero-telegram-bot.zip downloaded without secrets.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Download Failed',
        description: err instanceof Error ? err.message : 'Unable to download ZIP.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const runtimeState = snapshot?.status || 'stopped';
  const isRunning = runtimeState === 'online' || runtimeState === 'starting';

  return (
    <div className="space-y-5">
      {/* Unified Telegram Host Control Header */}
      <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 text-[#A8ABB2]" />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-semibold text-white tracking-tight truncate">
                  {snapshot?.botIdentity?.tag || `${configDraft.brandName || 'Naero'} Telegram Bot`}
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'w-2 h-2 rounded-full',
                      runtimeState === 'online'
                        ? 'bg-[#F2F1ED]'
                        : runtimeState === 'starting' || runtimeState === 'restarting'
                          ? 'bg-[#92949A] animate-pulse'
                          : runtimeState === 'error'
                            ? 'bg-[#B51F32]'
                            : 'bg-[#383B42]'
                    )}
                  />
                  <span
                    className={
                      runtimeState === 'online'
                        ? 'text-[#F2F1ED]'
                        : runtimeState === 'starting' || runtimeState === 'restarting'
                          ? 'text-[#92949A]'
                          : runtimeState === 'error'
                            ? 'text-[#B51F32]'
                            : 'text-[#D8D8D5]'
                    }
                  >
                    {runtimeState === 'online'
                      ? 'Online'
                      : runtimeState === 'restarting'
                        ? 'Auto-Restarting...'
                        : runtimeState === 'starting'
                          ? 'Starting...'
                          : runtimeState === 'error'
                            ? 'Error'
                            : 'Stopped'}
                  </span>
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#D8D8D5] tabular-nums">
                <span>
                  {snapshot?.activeEngine === 'node'
                    ? 'Built-in Node Telegram Engine (Active)'
                    : snapshot?.activeEngine === 'python'
                      ? snapshot.pythonRuntime.detail
                      : snapshot?.pythonRuntime.detail || 'Built-in Node Telegram Engine (Ready)'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Uptime {formatUptime(snapshot?.uptimeSeconds ?? 0)}</span>
                {snapshot?.pid && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">PID {snapshot.pid}</span>
                  </>
                )}
                {typeof snapshot?.crashCount === 'number' && snapshot.crashCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#92949A]">Crashes {snapshot.crashCount}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 pr-2 mr-1 border-r border-[#24262B]">
              <span className="text-xs text-[#D8D8D5] whitespace-nowrap">Auto-start</span>
              <Switch
                checked={autoStartDraft}
                onCheckedChange={(v) => void handleToggleSupervisor('autoStart', v)}
                aria-label="Auto-start hosted Telegram bot"
              />
            </div>

            {!isRunning ? (
              <Button
                variant="premium"
                size="md"
                loading={lifecycleBusy === 'start'}
                loadingText="Starting..."
                disabled={!snapshot?.env.valid || Boolean(lifecycleBusy)}
                onClick={() => void handleLifecycle('start')}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Telegram Bot</span>
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  loading={lifecycleBusy === 'restart'}
                  loadingText="Restarting..."
                  disabled={Boolean(lifecycleBusy)}
                  onClick={() => void handleLifecycle('restart')}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restart</span>
                </Button>
                <Button
                  variant="danger"
                  size="md"
                  loading={lifecycleBusy === 'stop'}
                  loadingText="Stopping..."
                  disabled={Boolean(lifecycleBusy)}
                  onClick={() => void handleLifecycle('stop')}
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Bot</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {snapshot?.lastError && (
          <div className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-4 py-2.5 text-xs text-[#B51F32]">
            {snapshot.lastError}
          </div>
        )}

        {!loadingHost && !snapshot?.env.valid && (
          <div className="rounded-xl bg-[#141518] border border-[#24262B] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#F2F1ED]">
              {snapshot?.env.validationError ||
                'Paste your @BotFather Telegram Bot Token to launch the hosted Telegram bot immediately.'}
            </p>
            <Button variant="secondary" size="sm" onClick={() => setSubTab('env')}>
              Add Bot Token
            </Button>
          </div>
        )}

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#08090B] border border-[#24262B] overflow-x-auto">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={cn(
                  'relative flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
                  active ? 'text-[#08090B]' : 'text-[#D8D8D5] hover:text-white'
                )}
              >
                {active && (
                  <motion.span
                    layoutId={shouldReduce ? undefined : 'fortress-tg-subtab'}
                    transition={NAERO_TOKENS.spring.snappy}
                    className="absolute inset-0 rounded-lg bg-[#D8D8D5]"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5" aria-hidden="true" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Host & Logs */}
      {subTab === 'host' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Runtime &amp; Watchdog</h3>
              <Button variant="ghost" size="sm" onClick={() => void loadHost(false)} disabled={loadingHost}>
                <RefreshCw className={cn('w-3.5 h-3.5', loadingHost && 'animate-spin')} />
                <span>Refresh</span>
              </Button>
            </div>

            <div className="divide-y divide-[#24262B]/70 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Bot Token</span>
                <span className="font-mono text-white">
                  {snapshot?.env.hasToken ? snapshot.env.tokenPreview : 'Not configured'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Owner ID</span>
                <span className="font-mono text-white tabular-nums">{snapshot?.env.ownerId || 'Optional'}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Channel ID</span>
                <span className="font-mono text-white tabular-nums">{snapshot?.env.channelId || 'Optional'}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Last Heartbeat</span>
                <span className="font-mono text-white tabular-nums">
                  {snapshot?.lastHeartbeatAt
                    ? new Date(snapshot.lastHeartbeatAt).toLocaleTimeString()
                    : '—'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Crashes Recovered</span>
                <span className="font-mono text-white tabular-nums">{snapshot?.crashCount ?? 0}</span>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#24262B]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-white">Always Online (24/7 Watchdog)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Monitors Telegram polling heartbeat and revives unresponsive workers.
                  </p>
                </div>
                <Switch
                  checked={snapshot?.alwaysOnline ?? true}
                  onCheckedChange={(v) => void handleToggleSupervisor('alwaysOnline', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-white">Auto-Restart on Crash</p>
                  <p className="text-[11px] text-[#666A73]">
                    Exponential backoff recovery if the Telegram engine stops unexpectedly.
                  </p>
                </div>
                <Switch
                  checked={snapshot?.autoRestartOnCrash ?? true}
                  onCheckedChange={(v) => void handleToggleSupervisor('autoRestartOnCrash', v)}
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Hosted Telegram Bot Console</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Live runtime stream from the Built-in Node Engine or Python worker (<code className="text-[#D8D8D5]">naero-telegram-bot</code>).
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#666A73] tabular-nums">
                {snapshot?.logs.length ?? 0} lines
              </span>
            </div>

            <div className="flex-1 min-h-[300px] max-h-[400px] overflow-y-auto rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 font-mono text-[11px] leading-relaxed space-y-1">
              {!snapshot?.logs.length ? (
                <p className="text-[#666A73] py-10 text-center">
                  No logs yet. Paste your Bot Token in Token &amp; .env and click Start Telegram Bot.
                </p>
              ) : (
                snapshot.logs.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-2.5 break-all">
                    <span className="text-[#666A73] shrink-0 tabular-nums">
                      {new Date(entry.ts).toLocaleTimeString()}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 uppercase text-[10px] pt-0.5',
                        entry.stream === 'stderr'
                          ? 'text-[#B51F32]'
                          : entry.stream === 'host'
                            ? 'text-[#A8ABB2]'
                            : 'text-[#D8D8D5]'
                      )}
                    >
                      [{entry.stream}]
                    </span>
                    <span className="text-[#F2F1ED]">{entry.line}</span>
                  </div>
                ))
              )}
              <div ref={logsEndRef} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Token & Raw .env Vault */}
      {subTab === 'env' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-5">
            {/* Quick 1-Field Token Connect */}
            <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-3.5">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Quick Connect · Telegram Bot Token</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Only your <code className="text-[#F2F1ED]">@BotFather</code> token is required to host the Telegram bot.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1">
                  <Input
                    type="password"
                    value={tokenDraft}
                    onChange={(e) => setTokenDraft(e.target.value)}
                    placeholder={
                      snapshot?.env.hasToken
                        ? `Saved (${snapshot.env.tokenPreview}) — paste new token to replace`
                        : '123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
                    }
                    aria-label="Telegram BotFather token"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  loading={savingEnv}
                  loadingText="Saving..."
                  onClick={() => void handleSaveTokenOnly(false)}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Token</span>
                </Button>
                <Button
                  variant="premium"
                  size="md"
                  loading={savingEnv}
                  loadingText="Starting..."
                  onClick={() => void handleSaveTokenOnly(true)}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Save &amp; {isRunning ? 'Restart' : 'Start'}</span>
                </Button>
              </div>
            </div>

            {/* Optional Advanced Raw .env */}
            <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">Advanced Raw .env (Optional Variables)</h3>
                  <p className="text-xs text-[#666A73] mt-0.5">
                    Add optional <code className="text-[#F2F1ED]">OWNER_ID</code> or <code className="text-[#F2F1ED]">TELEGRAM_CHANNEL_ID</code>. Saved tokens show as <code className="text-[#F2F1ED]">__KEEP_SAVED_SECRET__</code> so editing never erases them.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={downloadingEnv}
                    loadingText="Exporting..."
                    onClick={() => void handleDownloadEnv()}
                    disabled={!snapshot?.env.hasEnv}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .env</span>
                  </Button>
                  <Button
                    variant="premium"
                    size="sm"
                    loading={downloading}
                    loadingText="Packaging..."
                    onClick={() => void handleDownloadZip()}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Bot + .env</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEnvDirty(true);
                      setRawEnvDraft(RAW_TG_ENV_TEMPLATE);
                    }}
                  >
                    Load Template
                  </Button>
                </div>
              </div>

              <textarea
                value={rawEnvDraft}
                onChange={(e) => {
                  setEnvDirty(true);
                  setRawEnvDraft(e.target.value);
                }}
                spellCheck={false}
                placeholder={RAW_TG_ENV_TEMPLATE}
                aria-label="Raw Telegram .env configuration"
                className="w-full h-48 rounded-xl bg-[#08090B] border border-[#24262B] p-4 font-mono text-xs leading-relaxed text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                {snapshot?.env.hasEnv ? (
                  <Button variant="danger" size="sm" disabled={savingEnv} onClick={() => void handleClearEnv()}>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Stored .env</span>
                  </Button>
                ) : (
                  <span className="text-xs text-[#666A73]">Required: TELEGRAM_BOT_TOKEN (OWNER_ID is optional)</span>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="md"
                    loading={savingEnv}
                    loadingText="Saving..."
                    onClick={() => void handleSaveEnv(false)}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Encrypted .env</span>
                  </Button>
                  <Button
                    variant="premium"
                    size="md"
                    loading={savingEnv}
                    loadingText="Saving & Starting..."
                    onClick={() => void handleSaveEnv(true)}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Save &amp; {isRunning ? 'Restart' : 'Start'} Bot</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#F2F1ED]" />
              <h3 className="font-display text-sm font-semibold text-white">Saved Variables</h3>
            </div>
            {snapshot?.env.keys.length ? (
              <div className="divide-y divide-[#24262B]/70 text-xs">
                {snapshot.env.keys.map((k) => (
                  <div key={k.name} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="font-mono text-[#F2F1ED] truncate">{k.name}</span>
                    <span className="font-mono text-[11px] text-[#D8D8D5] truncate max-w-[160px]">
                      {k.maskedValue || 'empty'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#666A73] leading-relaxed">
                Paste your @BotFather token on the left to start your Telegram bot — no Discord or extra IDs required.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Menu & Features */}
      {subTab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">Interactive Menu &amp; Features</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Customize the Telegram <code className="text-[#F2F1ED]">/start</code> and{' '}
                <code className="text-[#F2F1ED]">/menu</code> keyboard layout and connected features.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Brand Title"
                value={configDraft.brandName}
                onChange={(e) => setConfigDraft((p) => ({ ...p, brandName: e.target.value }))}
                placeholder="Naero"
              />
              <Input
                label="Footer Caption"
                value={configDraft.footerText}
                onChange={(e) => setConfigDraft((p) => ({ ...p, footerText: e.target.value }))}
                placeholder="Naero · Telegram Automation Platform"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
                Menu Welcome Description
              </label>
              <textarea
                value={configDraft.welcomeText}
                onChange={(e) => setConfigDraft((p) => ({ ...p, welcomeText: e.target.value }))}
                rows={4}
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-white focus:outline-none focus:border-[#666A73] resize-y"
              />
            </div>

            <div className="divide-y divide-[#24262B]/70 rounded-xl bg-[#08090B] border border-[#24262B] px-4">
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Account Verification Button</p>
                  <p className="text-[11px] text-[#666A73]">6-digit DM code verification gate inside Telegram.</p>
                </div>
                <Switch
                  checked={configDraft.verifyEnabled}
                  onCheckedChange={(v) => setConfigDraft((p) => ({ ...p, verifyEnabled: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Key Claim &amp; My Keys</p>
                  <p className="text-[11px] text-[#666A73]">Lets verified users claim one unique license key.</p>
                </div>
                <Switch
                  checked={configDraft.keyClaimEnabled}
                  onCheckedChange={(v) => setConfigDraft((p) => ({ ...p, keyClaimEnabled: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">PC &amp; Mobile Loader Scripts</p>
                  <p className="text-[11px] text-[#666A73]">Serves exact code blocks for desktop &amp; mobile executors.</p>
                </div>
                <Switch
                  checked={configDraft.loaderMenuEnabled}
                  onCheckedChange={(v) => setConfigDraft((p) => ({ ...p, loaderMenuEnabled: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Support &amp; Game Requests (Synced to Website)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Routes Telegram support tickets straight into the Website Support Inbox with replies sent back to Telegram.
                  </p>
                </div>
                <Switch
                  checked={configDraft.supportEnabled}
                  onCheckedChange={(v) => setConfigDraft((p) => ({ ...p, supportEnabled: v }))}
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                variant="premium"
                size="md"
                loading={savingConfig}
                loadingText="Saving..."
                onClick={() => void handleSaveConfig()}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Telegram Menu Config</span>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-white">Telegram Inline Menu Preview</h3>
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-white text-sm">
                  ⚡ {configDraft.brandName || 'Naero'} — Control Hub
                </p>
                <p className="text-[#F2F1ED] whitespace-pre-wrap leading-relaxed">
                  {configDraft.welcomeText}
                </p>
                <p className="text-[11px] text-[#666A73]">{configDraft.footerText}</p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-2 text-[11px] font-medium">
                {configDraft.verifyEnabled && (
                  <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                    🛡 Verify Account
                  </div>
                )}
                {configDraft.keyClaimEnabled && (
                  <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                    🔑 Claim Access Key
                  </div>
                )}
                {configDraft.loaderMenuEnabled && (
                  <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                    💻 Loader Scripts
                  </div>
                )}
                {configDraft.keyClaimEnabled && (
                  <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                    🗂 My Claimed Key
                  </div>
                )}
                {configDraft.supportEnabled && (
                  <>
                    <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                      🎮 Request Game
                    </div>
                    <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2 text-center text-[#F2F1ED]">
                      💬 Open Support
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-[11px] text-[#D8D8D5] space-y-1">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#F2F1ED]" />
                <span>Included Owner Commands (When Optional OWNER_ID is Set)</span>
              </p>
              <p className="font-mono text-[11px] text-[#D8D8D5] leading-relaxed">
                /keygen /keylist /keycount /keyinfo /keyrevoke /keydelete /setscript /getscript /announce /maintenance /botinfo /backup /help_naero
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Post Message to Telegram */}
      {subTab === 'message' && (
        <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5 max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">Send Telegram Message</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Send formatted HTML broadcasts or direct messages to any known user, group, or @channel.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={loadingChats}
              disabled={!snapshot?.env.valid}
              onClick={() => void loadChats()}
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loadingChats && 'animate-spin')} />
              <span>Reload Known Chats</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NaeroDropdown
              label="Known Chats (Optional Quick Pick)"
              searchable
              disabled={chats.length === 0}
              value={targetChatId}
              onChange={setTargetChatId}
              placeholder="Select a discovered chat or enter ID on right"
              options={chats.map((c) => ({
                value: c.chat_id,
                label: `${c.title} (${c.chat_id})`,
                description: c.chat_type,
              }))}
            />

            <Input
              label="Or Enter Target Chat / @Channel ID"
              value={targetChatId}
              onChange={(e) => setTargetChatId(e.target.value)}
              placeholder="@naero_updates or -1001234567890"
            />
          </div>

          <Input
            label="Bold Title (Optional)"
            value={msgTitle}
            onChange={(e) => setMsgTitle(e.target.value)}
            placeholder="Naero Loader Update v1.0.0"
          />

          <div>
            <label htmlFor="tg-msg-body" className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
              Message Body
            </label>
            <textarea
              id="tg-msg-body"
              value={msgContent}
              onChange={(e) => setMsgContent(e.target.value)}
              rows={5}
              placeholder="Write your announcement or direct message for Telegram..."
              className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
            />
          </div>

          <div className="flex justify-end">
            <Button
              variant="premium"
              size="md"
              loading={sendingMsg}
              loadingText="Sending..."
              disabled={!snapshot?.env.valid}
              onClick={() => void handleSendMessage()}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Telegram Message</span>
            </Button>
          </div>
        </div>
      )}

      {/* TAB 5: Python Source Explorer & ZIP */}
      {subTab === 'files' && (
        <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Python Bot Files ({info?.fileCount ?? 0}) · {formatBytes(info?.totalBytes ?? 0)}
              </h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Stored inside <code className="text-[#D8D8D5]">naero-telegram-bot/</code>. Edit Python modules inline or download ZIP.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button variant="secondary" size="sm" onClick={() => void loadFilesInfo(true)} disabled={loadingFiles}>
                <RefreshCw className={cn('w-3.5 h-3.5', loadingFiles && 'animate-spin')} />
                <span>Refresh</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={downloadingEnv}
                loadingText="Exporting..."
                onClick={() => void handleDownloadEnv()}
                disabled={!info?.savedEnvReady && !snapshot?.env.hasEnv}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .env</span>
              </Button>
              <Button
                variant="premium"
                size="sm"
                loading={downloading}
                loadingText="Packaging..."
                onClick={() => void handleDownloadZip()}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{includeEnvInZip ? 'Download ZIP + .env' : 'Download naero-telegram-bot.zip'}</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 text-xs min-w-0">
              <span
                className={cn(
                  'w-2 h-2 rounded-full shrink-0',
                  (info?.savedEnvReady || snapshot?.env.hasEnv) && (info?.savedEnvHasToken || snapshot?.env.hasToken)
                    ? 'bg-[#F2F1ED]'
                    : 'bg-[#92949A]'
                )}
              />
              <span className="text-[#D8D8D5]">
                {(info?.savedEnvReady || snapshot?.env.hasEnv)
                  ? `Saved .env ready (${info?.savedEnvKeyCount ?? snapshot?.env.keyCount ?? 0} keys) — will be bundled into naero-telegram-bot/.env so it runs out of the box.`
                  : 'No saved .env found yet. Save your bot token in the Token & .env tab to include it in downloads.'}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#F2F1ED] cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={includeEnvInZip}
                onChange={(e) => setIncludeEnvInZip(e.target.checked)}
                className="accent-[#D8D8D5] rounded"
              />
              <span>Include saved .env</span>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 flex flex-col rounded-xl bg-[#08090B] border border-[#24262B] overflow-hidden">
              <div className="p-2.5 border-b border-[#24262B] flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-[#666A73] shrink-0" />
                <input
                  type="text"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="Filter Python files..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-[#666A73] focus:outline-none"
                />
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-[#24262B]/70">
                {filteredFiles.map((file) => {
                  const isSelected = selectedPath === file.path;
                  const displayPath = file.path.replace(/^naero-telegram-bot\//, '');
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => void openBotFile(file.path)}
                      className={cn(
                        'w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer',
                        isSelected
                          ? 'bg-[#24262B]/50 text-white'
                          : 'text-[#D8D8D5] hover:bg-[#24262B]/40 hover:text-white'
                      )}
                    >
                      <span className="font-mono truncate">{displayPath}</span>
                      <span className="font-mono text-[10px] text-[#666A73] tabular-nums shrink-0">
                        {formatBytes(file.sizeBytes)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8 flex flex-col rounded-xl bg-[#08090B] border border-[#24262B] overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderTree className="w-3.5 h-3.5 text-[#666A73] shrink-0" />
                  <span className="font-mono text-xs text-white truncate">
                    {selectedPath || 'Select a file to edit'}
                  </span>
                  {isFileDirty && (
                    <span className="text-[11px] font-medium text-[#92949A] shrink-0">· Unsaved</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!selectedPath || loadingFile}
                    onClick={() => {
                      void navigator.clipboard.writeText(editorContent).then(() => {
                        toast({ type: 'success', title: 'Copied', description: 'Source copied to clipboard.' });
                      });
                    }}
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!isFileDirty || savingFile}
                    onClick={() => setEditorContent(originalContent)}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Revert</span>
                  </Button>
                  <Button
                    variant="premium"
                    size="sm"
                    loading={savingFile}
                    loadingText="Saving..."
                    disabled={!selectedPath || !isFileDirty || loadingFile}
                    onClick={() => void handleSaveFile()}
                  >
                    <Save className="w-3 h-3" />
                    <span>Save File</span>
                  </Button>
                </div>
              </div>

              <textarea
                value={loadingFile ? 'Loading file contents...' : editorContent}
                onChange={(e) => setEditorContent(e.target.value)}
                disabled={!selectedPath || loadingFile}
                spellCheck={false}
                aria-label="Telegram bot file source editor"
                className="w-full h-[420px] p-4 bg-transparent font-mono text-xs leading-relaxed text-[#F2F1ED] resize-none focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
