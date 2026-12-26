import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderTree,
  Hammer,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { apiFetch, getAuthHeaders } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { NaeroDropdown } from '../dropdowns';
import { WarningModal } from '../modals';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { FortressBotPromptPanel } from './FortressBotPromptPanel';

type BotSubTab = 'host' | 'env' | 'rebuilder' | 'prompt' | 'requests' | 'message' | 'profile' | 'files';

interface BotFileEntry {
  path: string;
  sizeBytes: number;
}

interface BotInfoResponse {
  ready: boolean;
  archiveName: string;
  fileCount: number;
  totalBytes: number;
  savedEnvReady?: boolean;
  savedEnvHasToken?: boolean;
  savedEnvKeyCount?: number;
  savedEnvMissingKeys?: string[];
  files: BotFileEntry[];
}

interface BotLogEntry {
  id: number;
  ts: string;
  stream: 'stdout' | 'stderr' | 'host';
  line: string;
}

interface BotParsedKeySummary {
  name: string;
  configured: boolean;
  maskedValue: string;
  rawValue?: string;
  isSecret: boolean;
}

interface BotNameStyleConfig {
  fontId: number;
  effectId: number;
  colors: string[];
  syncRoleColor: boolean;
  applyUnicodeFont: boolean;
}

interface BotOnboardingRoleOption {
  id: string;
  label: string;
  roleName: string;
  description: string;
  emoji: string;
  colorHex: string;
}

interface BotOnboardingConfig {
  enabled: boolean;
  title: string;
  description: string;
  footerNote: string;
  mode: 'select' | 'buttons';
  requireVerified: boolean;
  roles: BotOnboardingRoleOption[];
}

interface BotRebuilderConfig {
  brandName: string;
  footerText: string;
  accentColorHex: string;
  wipeBeforeRebuild: boolean;
  addMissingOnly?: boolean;
  includeStatsChannels?: boolean;
  includeVoiceChannels?: boolean;
  includeSupportCategory?: boolean;
  includeCreationsCategory?: boolean;
  includeYoutubeCategory?: boolean;
  youtubeEnabled?: boolean;
  youtubeChannelUrl?: string;
  youtubeChannelId?: string;
  youtubePingEveryone?: boolean;
  syncAppearance: boolean;
  publishPanels: boolean;
  rebuildPanels: boolean;
  presenceStatus: 'online' | 'idle' | 'dnd' | 'invisible';
  presenceText: string;
  presenceLogoUrl?: string;
  autoRestartOnCrash?: boolean;
  alwaysOnline?: boolean;
  savedUsername?: string;
  savedBio?: string;
  savedAvatarUrl?: string;
  savedBannerUrl?: string;
  ownerRoleName?: string;
  ownerUsername?: string;
  panelBannerUrl?: string;
  nameStyle?: BotNameStyleConfig;
  onboarding?: BotOnboardingConfig;
}

interface BotHostSnapshot {
  status: 'stopped' | 'starting' | 'online' | 'restarting' | 'error';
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
  botIdentity: {
    id: string;
    tag: string;
    username: string;
    avatarUrl: string | null;
  } | null;
  guildSummary: {
    id: string;
    name: string;
    memberCount?: number;
  } | null;
  env: {
    hasEnv: boolean;
    valid: boolean;
    unsealFailed?: boolean;
    validationError: string | null;
    keyCount: number;
    hasToken: boolean;
    tokenPreview: string | null;
    clientId: string | null;
    guildId: string | null;
    ownerId: string | null;
    keys: BotParsedKeySummary[];
    editableRawEnv: string;
  };
  rebuilderConfig: BotRebuilderConfig;
  logs: BotLogEntry[];
  updatedAt: string;
}

interface GuildChannelItem {
  id: string;
  name: string;
  parentName: string | null;
  position: number;
  type: number;
}

interface DiscordProfileData {
  id: string;
  username: string;
  discriminator: string;
  tag: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  botPublic: boolean;
  displayNameStyles?: {
    font_id?: number;
    effect_id?: number;
    colors?: number[];
  } | null;
}

interface SupportRequestMessageItem {
  id: string;
  senderType: 'user' | 'admin' | 'system';
  senderName: string;
  senderId?: string | null;
  content: string;
  deliveredVia: string;
  deliveryError?: string | null;
  createdAt: string;
}

interface SupportRequestRecord {
  id: string;
  ticketCode: string;
  category: string;
  status: 'open' | 'reviewing' | 'approved' | 'resolved' | 'closed';
  discordUserId: string;
  discordUsername: string;
  discordTag: string;
  discordAvatarUrl: string | null;
  guildId: string;
  channelId: string;
  channelName: string | null;
  subject: string;
  details: string;
  extraMeta: Record<string, string>;
  messages: SupportRequestMessageItem[];
  createdAt: string;
  updatedAt: string;
}

interface RebuilderRunResult {
  guildName?: string;
  wiped?: boolean;
  addMissingOnly?: boolean;
  includeStatsChannels?: boolean;
  ownerRoleName?: string;
  ownerUsername?: string;
  ownerAssigned?: Array<{
    id: string;
    username?: string;
    tag: string;
    roleName?: string;
    reason?: string;
  }>;
  deletedChannels?: number;
  deletedRoles?: string[];
  skippedChannels?: string[];
  skippedRoles?: string[];
  createdRoles?: string[];
  syncedRoles?: string[];
  createdItems?: string[];
  upgradedItems?: string[];
  syncedItems?: string[];
  publishedPanels?: string[];
  hierarchyWarnings?: string[];
  inviteUrl?: string | null;
  inviteDmSent?: boolean;
}

const RAW_ENV_TEMPLATE = `DISCORD_TOKEN=PASTE_YOUR_DISCORD_BOT_TOKEN
CLIENT_ID=123456789012345678
GUILD_ID=123456789012345678
OWNER_ID=123456789012345678
NODE_ENV=production
DATA_DIR=./data
BACKUP_DIR=./backups`;

const DEFAULT_NAME_STYLE: BotNameStyleConfig = {
  fontId: 1,
  effectId: 2,
  colors: ['#FFFFFF', '#5865F2'],
  syncRoleColor: true,
  applyUnicodeFont: false,
};

const NITRO_FONTS: Array<{ id: number; name: string }> = [
  { id: 1, name: 'gg sans' },
  { id: 2, name: 'Tempo' },
  { id: 3, name: 'Sakura' },
  { id: 4, name: 'Jellybean' },
  { id: 5, name: 'Modern' },
  { id: 6, name: 'Medieval' },
  { id: 7, name: '8Bit' },
  { id: 8, name: 'Varsity' },
];

const NITRO_EFFECTS: Array<{ id: number; name: string }> = [
  { id: 1, name: 'Solid' },
  { id: 2, name: 'Gradient' },
  { id: 3, name: 'Neon' },
  { id: 4, name: 'Toon' },
  { id: 5, name: 'Pop' },
];

const COLOR_PRESETS = ['#FFFFFF', '#5865F2', '#38BDF8', '#22C55E', '#EC4899', '#F59E0B', '#EF4444'];

function safeColorPickerHex(hex: string | undefined, fallback: string): string {
  const clean = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  return fallback;
}

function truncateDiscordNicknamePreview(text: string, maxUnits = 32): string {
  let out = '';
  let units = 0;
  let points = 0;
  for (const ch of text.trim()) {
    if (points + 1 > maxUnits || units + ch.length > maxUnits) break;
    out += ch;
    units += ch.length;
    points += 1;
  }
  return out;
}

function formatUnicodePreviewName(name: string, fontId: number): string {
  const applyMap = (upperStart: number, lowerStart: number, digitStart?: number) =>
    [...name]
      .map((ch) => {
        const code = ch.charCodeAt(0);
        if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
        if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
        if (digitStart !== undefined && code >= 48 && code <= 57) {
          return String.fromCodePoint(digitStart + (code - 48));
        }
        return ch;
      })
      .join('');
  switch (fontId) {
    case 2: // Tempo (Bold Serif)
      return applyMap(0x1d400, 0x1d41a, 0x1d7ce);
    case 3: // Sakura (Bold Script)
      return applyMap(0x1d4d0, 0x1d4ea);
    case 4: // Jellybean (Sans-Serif Bold)
      return applyMap(0x1d5d4, 0x1d5ee, 0x1d7ec);
    case 5: // Modern (Sans Bold Italic)
      return applyMap(0x1d63c, 0x1d656, 0x1d7ec);
    case 6: // Medieval (Bold Fraktur)
      return applyMap(0x1d56c, 0x1d586);
    case 7: // 8Bit (Monospace)
      return applyMap(0x1d670, 0x1d68a, 0x1d7f6);
    case 8: // Varsity (Double-Struck)
      return applyMap(0x1d538, 0x1d552, 0x1d7d8);
    default:
      return name;
  }
}

const DEFAULT_ONBOARDING_CONFIG: BotOnboardingConfig = {
  enabled: true,
  title: 'Customize Your Pings',
  description:
    'Welcome to the server! Choose which notifications you want to receive below. You can update your ping roles anytime.',
  footerNote: 'Select or toggle any role below — updates apply instantly.',
  mode: 'select',
  requireVerified: false,
  roles: [
    {
      id: 'announcements',
      label: 'Announcements',
      roleName: 'Announcements Ping',
      description: 'Major hub updates, milestones, and server news',
      emoji: '📢',
      colorHex: '#6366F1',
    },
    {
      id: 'scripts',
      label: 'Script Updates',
      roleName: 'Script Updates Ping',
      description: 'New loader drops, game patches, and hotfixes',
      emoji: '⚡',
      colorHex: '#22D3EE',
    },
    {
      id: 'giveaways',
      label: 'Giveaways & Keys',
      roleName: 'Giveaways Ping',
      description: 'Free key drops, promos, and community events',
      emoji: '🎁',
      colorHex: '#10B981',
    },
    {
      id: 'status',
      label: 'Service Status',
      roleName: 'Status Ping',
      description: 'Maintenance windows, downtime, and recovery alerts',
      emoji: '🛡️',
      colorHex: '#F59E0B',
    },
    {
      id: 'polls',
      label: 'Polls & Votes',
      roleName: 'Polls Ping',
      description: 'Vote on upcoming games and community features',
      emoji: '🗳️',
      colorHex: '#A78BFA',
    },
  ],
};

const PANEL_BANNER_PREVIEWS: Array<{ key: string; label: string; channel: string; ext: 'png' | 'jpg' }> = [
  { key: 'welcome', label: 'Welcome', channel: '👋┃welcome', ext: 'png' },
  { key: 'goodbye', label: 'Goodbye', channel: '🚪┃goodbye', ext: 'png' },
  { key: 'rules', label: 'Rules', channel: '📜┃rules', ext: 'png' },
  { key: 'faq', label: 'FAQ', channel: '📖┃faq', ext: 'jpg' },
  { key: 'verify', label: 'Verify', channel: '✅┃verify', ext: 'png' },
  { key: 'get-key', label: 'Get Key', channel: '🗝️┃get-key', ext: 'jpg' },
  { key: 'access', label: 'Key Access', channel: '🔑┃claim-a-key', ext: 'png' },
  { key: 'loader', label: 'Loader', channel: '📦┃loader-scripts', ext: 'png' },
  { key: 'youtube', label: 'YouTube', channel: '📺┃youtube-uploads', ext: 'jpg' },
  { key: 'support', label: 'Support', channel: '🎧┃support', ext: 'png' },
];

const SERVER_LAYOUT_BLUEPRINT: Array<{
  category: string;
  access: string;
  channels: Array<{ name: string; tag?: string; isVoice?: boolean }>;
}> = [
  {
    category: '╭・📊・SERVER STATS',
    access: 'Locked Voice',
    channels: [
      { name: '🟢┃Hub: Online', tag: 'Live', isVoice: true },
      { name: '👥┃Members: 0', tag: 'Auto', isVoice: true },
      { name: '🌐┃Online: 0', tag: 'Auto', isVoice: true },
      { name: '💎┃Boosts: 0', tag: 'Auto', isVoice: true },
    ],
  },
  {
    category: '┃・📌・INFO & RULES',
    access: 'Read-Only',
    channels: [
      { name: '👋┃welcome', tag: 'Cards' },
      { name: '📜┃rules', tag: 'Panel' },
      { name: '📢┃announcements', tag: 'Read-Only' },
      { name: '📖┃faq', tag: 'Panel' },
      { name: '🚪┃goodbye', tag: 'Logs' },
    ],
  },
  {
    category: '┃・🛡️・VERIFICATION',
    access: 'Read-Only',
    channels: [{ name: '✅┃verify', tag: 'Panel' }],
  },
  {
    category: '┃・🔑・KEY & LOADER',
    access: 'Read-Only',
    channels: [
      { name: '🗝️┃get-key', tag: 'Panel' },
      { name: '🔑┃claim-a-key', tag: 'Panel' },
      { name: '📦┃loader-scripts', tag: 'Panel' },
      { name: '🕹️┃supported-games', tag: 'Read-Only' },
      { name: '🚀┃updates', tag: 'Read-Only' },
    ],
  },
  {
    category: '┃・💬・COMMUNITY',
    access: 'Chat Enabled',
    channels: [
      { name: '💬┃general' },
      { name: '🏴󠁧󠁢󠁥󠁮󠁧󠁿┃english' },
      { name: '🇪🇸┃spanish' },
      { name: '🇷🇺┃russian' },
      { name: '✨┃showcase' },
    ],
  },
  {
    category: '┃・🎨・CREATIONS',
    access: 'Chat Enabled',
    channels: [
      { name: '🖼️┃media', tag: 'Forum' },
      { name: '💡┃suggestions' },
    ],
  },
  {
    category: '┃・📺・YOUTUBE',
    access: 'Read-Only',
    channels: [
      { name: '📺┃youtube-uploads', tag: 'Auto-Post' },
    ],
  },
  {
    category: '┃・🎧・SUPPORT DESK',
    access: 'Read-Only Panels',
    channels: [
      { name: '🎧┃support', tag: 'Panel' },
      { name: '❓┃key-help', tag: 'Panel' },
      { name: '🛠️┃script-support', tag: 'Panel' },
      { name: '🐛┃bug-reports', tag: 'Panel' },
      { name: '🎮┃game-requests', tag: 'Panel' },
    ],
  },
  {
    category: '┃・🟢・OPEN TICKETS',
    access: 'Staff + Owner',
    channels: [
      { name: '🎫┃open-tickets', tag: 'Queue' },
      { name: '🟢┃ticket-*', tag: 'Dynamic' },
    ],
  },
  {
    category: '┃・🔊・VOICE LOUNGE',
    access: 'Verified Voice',
    channels: [
      { name: '🔊┃General VC', isVoice: true },
      { name: '💻┃Scripting Lounge', isVoice: true },
      { name: '🎮┃Gaming Squad', tag: '10 Max', isVoice: true },
      { name: '🎧┃Support Waiting', tag: '6 Max', isVoice: true },
    ],
  },
  {
    category: '╰・🔒・STAFF HQ & LOGS',
    access: 'Staff / Admin',
    channels: [
      { name: '🛡️┃staff-chat' },
      { name: '🤖┃bot-commands' },
      { name: '🗝️┃key-management', tag: 'Admin' },
      { name: '📋┃verification-logs', tag: 'Audit' },
      { name: '⚖️┃mod-logs', tag: 'Audit' },
      { name: '📄┃ticket-transcripts', tag: 'Audit' },
    ],
  },
];

const SUB_TABS: Array<{ id: BotSubTab; label: string; icon: typeof Terminal }> = [
  { id: 'host', label: 'Host & Logs', icon: Terminal },
  { id: 'env', label: 'Raw .env', icon: KeyRound },
  { id: 'rebuilder', label: 'Rebuilder', icon: Hammer },
  { id: 'prompt', label: 'Prompt', icon: Sparkles },
  { id: 'requests', label: 'Requests', icon: Inbox },
  { id: 'message', label: 'Post Message', icon: MessageSquare },
  { id: 'profile', label: 'Profile, Status & Name', icon: ImageIcon },
  { id: 'files', label: 'Source & ZIP', icon: FileCode2 },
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

export function FortressBotPanel() {
  const [subTab, setSubTab] = useState<BotSubTab>('host');
  const [snapshot, setSnapshot] = useState<BotHostSnapshot | null>(null);
  const [loadingHost, setLoadingHost] = useState(true);
  const [lifecycleBusy, setLifecycleBusy] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);

  // Raw .env Vault state
  const [rawEnvDraft, setRawEnvDraft] = useState('');
  const [envDirty, setEnvDirty] = useState(false);
  const [autoStartDraft, setAutoStartDraft] = useState(false);
  const [savingEnv, setSavingEnv] = useState(false);

  // Rebuilder state
  const [rebuilderDraft, setRebuilderDraft] = useState<BotRebuilderConfig>({
    brandName: 'Naero',
    footerText: 'Naero · Automated Access & Community Platform',
    accentColorHex: '#B51F32',
    wipeBeforeRebuild: true,
    addMissingOnly: false,
    includeStatsChannels: true,
    includeVoiceChannels: true,
    includeSupportCategory: true,
    includeCreationsCategory: true,
    includeYoutubeCategory: true,
    youtubeEnabled: false,
    youtubeChannelUrl: '',
    youtubeChannelId: '',
    youtubePingEveryone: false,
    syncAppearance: true,
    publishPanels: true,
    rebuildPanels: true,
    presenceStatus: 'online',
    presenceText: '',
    presenceLogoUrl: '',
    alwaysOnline: true,
    autoRestartOnCrash: true,
    ownerRoleName: 'The Whale himself',
    ownerUsername: 'Felix',
    panelBannerUrl: '',
    nameStyle: DEFAULT_NAME_STYLE,
  });
  const [savingRebuilder, setSavingRebuilder] = useState(false);
  const [runningRebuilder, setRunningRebuilder] = useState(false);
  const [testingYoutube, setTestingYoutube] = useState(false);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);
  const [confirmWipePanelsOpen, setConfirmWipePanelsOpen] = useState(false);
  const [wipingPanels, setWipingPanels] = useState(false);
  const [postingPanels, setPostingPanels] = useState(false);
  const [lastPanelResetResult, setLastPanelResetResult] = useState<{
    mode?: 'post' | 'wipe';
    guildName?: string;
    deletedMessages: number;
    publishedPanels: string[];
    warnings?: string[];
  } | null>(null);
  const [lastRebuildResult, setLastRebuildResult] = useState<RebuilderRunResult | null>(null);

  // Support & Game Requests state (Discord + Telegram)
  const [requests, setRequests] = useState<SupportRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [reqCategoryFilter, setReqCategoryFilter] = useState('all');
  const [reqStatusFilter, setReqStatusFilter] = useState('all');
  const [reqSearch, setReqSearch] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyNextStatus, setReplyNextStatus] = useState<'reviewing' | 'approved' | 'resolved' | 'closed'>('reviewing');
  const [alsoNotifyChannel, setAlsoNotifyChannel] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Post message state
  const [channels, setChannels] = useState<GuildChannelItem[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [msgMode, setMsgMode] = useState<'embed' | 'plain'>('embed');
  const [msgTitle, setMsgTitle] = useState('');
  const [msgContent, setMsgContent] = useState('');
  const [msgAccent, setMsgAccent] = useState('#5865F2');
  const [msgPingEveryone, setMsgPingEveryone] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [lastSentUrl, setLastSentUrl] = useState<string | null>(null);

  // Profile, Status & Nitro Name Style state
  const [profile, setProfile] = useState<DiscordProfileData | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileBio, setProfileBio] = useState('');
  const [profileUsername, setProfileUsername] = useState('');
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [avatarDataUri, setAvatarDataUri] = useState<string | null>(null);
  const [clearAvatarFlag, setClearAvatarFlag] = useState(false);
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [bannerDataUri, setBannerDataUri] = useState<string | null>(null);
  const [clearBannerFlag, setClearBannerFlag] = useState(false);
  const [presenceStatus, setPresenceStatus] = useState<'online' | 'idle' | 'dnd' | 'invisible'>('online');
  const [presenceText, setPresenceText] = useState('');
  const [presenceLogoUrl, setPresenceLogoUrl] = useState('');
  const [nameStyle, setNameStyle] = useState<BotNameStyleConfig>(DEFAULT_NAME_STYLE);
  const [lastSyncNotes, setLastSyncNotes] = useState<string[]>([]);
  const [lastSyncWarnings, setLastSyncWarnings] = useState<string[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingStyleOnly, setSavingStyleOnly] = useState(false);

  // Source Explorer & ZIP state
  const [info, setInfo] = useState<BotInfoResponse | null>(null);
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
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);
  const envDirtyRef = useRef(false);
  const rebuilderDirtyRef = useRef(false);
  const presenceDirtyRef = useRef(false);
  const nameStyleDirtyRef = useRef(false);
  const profileDirtyRef = useRef(false);
  const profileBioRef = useRef('');
  const profileUsernameRef = useRef('');
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  envDirtyRef.current = envDirty;
  profileBioRef.current = profileBio;
  profileUsernameRef.current = profileUsername;

  const patchRebuilderDraft = useCallback(
    (updater: (prev: BotRebuilderConfig) => BotRebuilderConfig) => {
      rebuilderDirtyRef.current = true;
      setRebuilderDraft(updater);
    },
    []
  );

  const patchNameStyle = useCallback(
    (updater: (prev: BotNameStyleConfig) => BotNameStyleConfig) => {
      nameStyleDirtyRef.current = true;
      setNameStyle(updater);
    },
    []
  );

  const applySnapshot = useCallback((data: BotHostSnapshot, syncDrafts = true) => {
    setSnapshot(data);
    setAutoStartDraft(data.autoStart);
    if (syncDrafts) {
      if (!rebuilderDirtyRef.current) {
        setRebuilderDraft(data.rebuilderConfig);
      }
      if (!presenceDirtyRef.current) {
        setPresenceStatus(data.rebuilderConfig.presenceStatus);
        setPresenceText(data.rebuilderConfig.presenceText || '');
        setPresenceLogoUrl(data.rebuilderConfig.presenceLogoUrl || '');
      }
      if (!nameStyleDirtyRef.current && data.rebuilderConfig.nameStyle) {
        setNameStyle(data.rebuilderConfig.nameStyle);
      }
      if (!profileDirtyRef.current) {
        if (data.rebuilderConfig.savedUsername && !profileUsernameRef.current) {
          setProfileUsername(data.rebuilderConfig.savedUsername);
        }
        if (data.rebuilderConfig.savedBio && !profileBioRef.current) {
          setProfileBio(data.rebuilderConfig.savedBio);
        }
      }
      if (!envDirtyRef.current && data.env.editableRawEnv) {
        setRawEnvDraft(data.env.editableRawEnv);
      }
    }
  }, []);

  const loadHost = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingHost(true);
      const res = await apiFetch<BotHostSnapshot & { error?: string }>('/api/fortress/bot/host');
      if (res.ok && res.data) {
        applySnapshot(res.data, !silent);
      } else if (!silent) {
        toast({
          type: 'error',
          title: 'Bot Host Unavailable',
          description: res.data?.error || 'Could not query hosted bot runtime.',
        });
      }
      if (!silent) setLoadingHost(false);
    },
    [applySnapshot, toast]
  );

  const loadRequests = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingRequests(true);
      const params = new URLSearchParams();
      if (reqCategoryFilter !== 'all') params.set('category', reqCategoryFilter);
      if (reqStatusFilter !== 'all') params.set('status', reqStatusFilter);
      if (reqSearch.trim()) params.set('search', reqSearch.trim());
      const res = await apiFetch<{ requests?: SupportRequestRecord[]; error?: string }>(
        `/api/fortress/bot/requests?${params.toString()}`
      );
      if (res.ok && res.data.requests) {
        const list = res.data.requests;
        setRequests(list);
        setSelectedRequestId((curr) =>
          curr && list.some((r) => r.id === curr) ? curr : list[0]?.id ?? null
        );
      }
      if (!silent) setLoadingRequests(false);
    },
    [reqCategoryFilter, reqStatusFilter, reqSearch]
  );

  useEffect(() => {
    void loadHost(false);
    void loadRequests(true);
  }, [loadHost, loadRequests]);

  // Poll host telemetry & logs while starting, restarting, or online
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

  // Scroll console logs cleanly when new lines arrive
  useEffect(() => {
    if (subTab === 'host' && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [snapshot?.logs.length, subTab]);

  // Bot lifecycle actions
  const handleLifecycle = async (action: 'start' | 'stop' | 'restart') => {
    setLifecycleBusy(action);
    const res = await apiFetch<BotHostSnapshot & { error?: string }>(`/api/fortress/bot/${action}`, {
      method: 'POST',
    });
    if (res.ok && res.data) {
      applySnapshot(res.data, false);
      toast({
        type: 'success',
        title:
          action === 'start'
            ? 'Bot Starting'
            : action === 'stop'
              ? 'Bot Stopped'
              : 'Bot Restarting',
        description:
          action === 'stop'
            ? 'Hosted bot disconnected from Discord Gateway.'
            : 'Hosted bot process spawned inside your website runtime.',
      });
    } else {
      toast({
        type: 'error',
        title: `Failed to ${action} bot`,
        description: res.data?.error || 'Check your .env configuration first.',
      });
      await loadHost(true);
    }
    setLifecycleBusy(null);
  };

  const handleToggleSupervisor = async (
    field: 'autoStart' | 'alwaysOnline' | 'autoRestartOnCrash',
    next: boolean
  ) => {
    if (field === 'autoStart') setAutoStartDraft(next);
    const res = await apiFetch<BotHostSnapshot & { error?: string }>('/api/fortress/bot/env', {
      method: 'PUT',
      body: JSON.stringify({ [field]: next }),
    });
    if (res.ok && res.data) {
      applySnapshot(res.data, false);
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
                ? 'Auto-Restart on Crash Enabled'
                : 'Auto-Restart on Crash Disabled',
      });
    } else {
      if (field === 'autoStart') setAutoStartDraft(!next);
      toast({ type: 'error', title: 'Update Failed', description: res.data?.error || 'Try again.' });
    }
  };

  const handleDeployCommands = async () => {
    setDeploying(true);
    const res = await apiFetch<{
      ok?: boolean;
      deployedCount?: number;
      commandNames?: string[];
      error?: string;
    }>('/api/fortress/bot/deploy-commands', { method: 'POST' });

    if (res.ok && res.data.ok) {
      toast({
        type: 'success',
        title: 'Slash Commands Deployed',
        description: `Registered ${res.data.deployedCount ?? 0} commands cleanly to your Discord server.`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Command Deploy Failed',
        description: res.data?.error || 'Save valid DISCORD_TOKEN, CLIENT_ID, and GUILD_ID in Raw .env first.',
      });
      await loadHost(true);
    }
    setDeploying(false);
  };

  // Raw .env handlers (keep variables visibly saved via editableRawEnv)
  const handleSaveEnv = async (andStart = false) => {
    if (!rawEnvDraft.trim()) {
      toast({ type: 'warning', title: 'Empty .env', description: 'Paste your raw .env key=value config first.' });
      return;
    }
    setSavingEnv(true);
    const res = await apiFetch<BotHostSnapshot & { saved?: boolean; error?: string }>('/api/fortress/bot/env', {
      method: 'PUT',
      body: JSON.stringify({
        rawEnv: rawEnvDraft,
        autoStart: autoStartDraft,
        alwaysOnline: rebuilderDraft.alwaysOnline ?? true,
        autoRestartOnCrash: rebuilderDraft.autoRestartOnCrash ?? true,
      }),
    });
    if (res.ok && res.data.saved) {
      setEnvDirty(false);
      envDirtyRef.current = false;
      applySnapshot(res.data, false);
      if (res.data.env.editableRawEnv) {
        setRawEnvDraft(res.data.env.editableRawEnv);
      }
      toast({
        type: 'success',
        title: 'Encrypted .env Saved',
        description: 'Variables sealed with AES-256-GCM and preserved in your editor.',
      });
      if (andStart) {
        const shouldRestart =
          snapshot?.status === 'online' ||
          snapshot?.status === 'starting' ||
          snapshot?.status === 'restarting';
        setSubTab('host');
        await handleLifecycle(shouldRestart ? 'restart' : 'start');
      }
    } else {
      toast({
        type: 'error',
        title: 'Invalid .env Configuration',
        description: res.data?.error || 'Check KEY=VALUE formatting and Discord IDs.',
      });
    }
    setSavingEnv(false);
  };

  const handleClearEnv = async () => {
    setSavingEnv(true);
    const res = await apiFetch<BotHostSnapshot & { saved?: boolean; error?: string }>('/api/fortress/bot/env', {
      method: 'PUT',
      body: JSON.stringify({ clearEnv: true }),
    });
    if (res.ok && res.data) {
      setEnvDirty(false);
      setRawEnvDraft('');
      applySnapshot(res.data, true);
      toast({ type: 'info', title: 'Stored .env Cleared', description: 'Encrypted bot credentials removed.' });
    }
    setSavingEnv(false);
  };

  // Support & Game Request handlers
  const handleUpdateRequestStatus = async (
    requestId: string,
    status: SupportRequestRecord['status']
  ) => {
    setUpdatingStatus(true);
    const res = await apiFetch<{ ok?: boolean; request?: SupportRequestRecord; error?: string }>(
      `/api/fortress/bot/requests/${encodeURIComponent(requestId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
    if (res.ok && res.data.request) {
      setRequests((prev) => prev.map((r) => (r.id === requestId ? res.data.request! : r)));
      toast({ type: 'success', title: 'Ticket Status Updated', description: `Marked as ${status}.` });
    } else {
      toast({ type: 'error', title: 'Status Update Failed', description: res.data?.error || 'Try again.' });
    }
    setUpdatingStatus(false);
  };

  const handleSendRequestReply = async () => {
    if (!selectedRequestId || !replyText.trim()) {
      toast({ type: 'warning', title: 'Reply Empty', description: 'Write a message to send to the user.' });
      return;
    }
    setSendingReply(true);
    const res = await apiFetch<{
      ok?: boolean;
      request?: SupportRequestRecord;
      delivery?: { dmDelivered?: boolean; dmError?: string | null; channelMessageUrl?: string | null };
      error?: string;
    }>(`/api/fortress/bot/requests/${encodeURIComponent(selectedRequestId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({
        message: replyText.trim(),
        status: replyNextStatus,
        alsoNotifyChannel,
      }),
    });
    if (res.ok && res.data.request) {
      setRequests((prev) => prev.map((r) => (r.id === selectedRequestId ? res.data.request! : r)));
      setReplyText('');
      toast({
        type: res.data.delivery?.dmDelivered ? 'success' : 'info',
        title: res.data.delivery?.dmDelivered ? 'Delivered to User DM' : 'Reply Recorded',
        description: res.data.delivery?.dmDelivered
          ? 'The user received your response directly in chat.'
          : res.data.delivery?.dmError || 'Saved on ticket thread.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Reply Failed',
        description: res.data?.error || 'Could not send message to user.',
      });
    }
    setSendingReply(false);
  };

  // Rebuilder handlers (send only Rebuilder-owned fields so Profile/Status/Name Style edits are never clobbered)
  const buildRebuilderPayload = () => ({
    brandName: rebuilderDraft.brandName,
    footerText: rebuilderDraft.footerText,
    accentColorHex: rebuilderDraft.accentColorHex,
    ownerRoleName: rebuilderDraft.ownerRoleName,
    ownerUsername: rebuilderDraft.ownerUsername,
    panelBannerUrl: rebuilderDraft.panelBannerUrl,
    wipeBeforeRebuild: rebuilderDraft.addMissingOnly ? false : rebuilderDraft.wipeBeforeRebuild,
    addMissingOnly: Boolean(rebuilderDraft.addMissingOnly),
    includeStatsChannels: rebuilderDraft.includeStatsChannels !== false,
    includeVoiceChannels: rebuilderDraft.includeVoiceChannels !== false,
    includeSupportCategory: rebuilderDraft.includeSupportCategory !== false,
    includeCreationsCategory: rebuilderDraft.includeCreationsCategory !== false,
    includeYoutubeCategory: rebuilderDraft.includeYoutubeCategory !== false,
    youtubeEnabled: Boolean(rebuilderDraft.youtubeEnabled),
    youtubeChannelUrl: rebuilderDraft.youtubeChannelUrl ?? '',
    youtubePingEveryone: Boolean(rebuilderDraft.youtubePingEveryone),
    syncAppearance: rebuilderDraft.syncAppearance,
    publishPanels: rebuilderDraft.publishPanels,
    rebuildPanels: rebuilderDraft.rebuildPanels,
  });

  const handleSaveRebuilder = async () => {
    setSavingRebuilder(true);
    const res = await apiFetch<{ saved?: boolean; rebuilderConfig?: BotRebuilderConfig; error?: string }>(
      '/api/fortress/bot/rebuilder',
      {
        method: 'PUT',
        body: JSON.stringify(buildRebuilderPayload()),
      }
    );
    if (res.ok && res.data.rebuilderConfig) {
      rebuilderDirtyRef.current = false;
      setRebuilderDraft(res.data.rebuilderConfig);
      toast({
        type: 'success',
        title: 'Rebuilder Settings Saved',
        description: 'Your changes overwrote the saved config for both panel runs and Discord /setup.',
      });
      await loadHost(true);
    } else {
      toast({ type: 'error', title: 'Save Failed', description: res.data?.error || 'Check accent hex format.' });
    }
    setSavingRebuilder(false);
  };

  const handleRunRebuilder = async (override?: Partial<BotRebuilderConfig>) => {
    setRunningRebuilder(true);
    setLastRebuildResult(null);
    const payload = { ...buildRebuilderPayload(), ...(override || {}) };
    if (payload.addMissingOnly) payload.wipeBeforeRebuild = false;
    const res = await apiFetch<{
      ok?: boolean;
      config?: BotRebuilderConfig;
      result?: RebuilderRunResult;
      error?: string;
    }>('/api/fortress/bot/rebuilder/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok && res.data.ok) {
      rebuilderDirtyRef.current = false;
      if (res.data.config) setRebuilderDraft(res.data.config);
      setLastRebuildResult(res.data.result || null);
      toast({
        type: 'success',
        title: payload.addMissingOnly ? 'Missing Channels Added' : 'Server Rebuilder Complete',
        description: payload.addMissingOnly
          ? `Added ${res.data.result?.createdItems?.length ?? 0} missing item(s) without removing existing channels.`
          : `Synchronized roles, categories, channels, and panels on ${res.data.result?.guildName || 'your guild'}.`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Rebuilder Failed',
        description: res.data?.error || 'Ensure the bot token has Manage Channels and Manage Roles.',
      });
    }
    setRunningRebuilder(false);
  };

  const handleWipeAndRemakePanels = async () => {
    setWipingPanels(true);
    setLastPanelResetResult(null);
    const res = await apiFetch<{
      ok?: boolean;
      result?: { guildName?: string; deletedMessages?: number; publishedPanels?: string[]; warnings?: string[] };
      error?: string;
    }>('/api/fortress/bot/panels/wipe-remake', {
      method: 'POST',
    });
    if (res.ok && res.data.ok) {
      const deletedMessages = res.data.result?.deletedMessages ?? 0;
      const publishedPanels = res.data.result?.publishedPanels ?? [];
      const warnings = res.data.result?.warnings ?? [];
      setLastPanelResetResult({
        mode: 'wipe',
        guildName: res.data.result?.guildName,
        deletedMessages,
        publishedPanels,
        warnings,
      });
      toast({
        type: warnings.length > 0 ? 'info' : 'success',
        title: 'All Panels Wiped & Remade',
        description: `Deleted ${deletedMessages} old message(s) and posted ${publishedPanels.length} fresh panel(s)${warnings.length > 0 ? ` (${warnings.length} warning(s))` : ''}.`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Panel Reset Failed',
        description: res.data?.error || 'Ensure the bot is online and has Manage Messages permission.',
      });
    }
    setWipingPanels(false);
  };

  const handlePostAllPanels = async () => {
    setPostingPanels(true);
    setLastPanelResetResult(null);
    const res = await apiFetch<{
      ok?: boolean;
      result?: { guildName?: string; deletedMessages?: number; publishedPanels?: string[]; warnings?: string[] };
      error?: string;
    }>('/api/fortress/bot/panels/post-all', {
      method: 'POST',
    });
    if (res.ok && res.data.ok) {
      const publishedPanels = res.data.result?.publishedPanels ?? [];
      const warnings = res.data.result?.warnings ?? [];
      setLastPanelResetResult({
        mode: 'post',
        guildName: res.data.result?.guildName,
        deletedMessages: 0,
        publishedPanels,
        warnings,
      });
      toast({
        type: warnings.length > 0 ? 'info' : 'success',
        title: 'All Panels Posted',
        description: `Posted/updated ${publishedPanels.length} panel(s)${warnings.length > 0 ? ` (${warnings.length} warning(s))` : ''}.`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Post All Panels Failed',
        description: res.data?.error || 'Ensure the bot is online and has Send Messages & Attach Files permissions.',
      });
    }
    setPostingPanels(false);
  };

  const handleYoutubePostLatest = async () => {
    setTestingYoutube(true);
    const res = await apiFetch<{
      ok?: boolean;
      config?: BotRebuilderConfig;
      result?: { posted?: boolean; reason?: string; video?: { title?: string }; discordChannelName?: string };
      error?: string;
    }>('/api/fortress/bot/youtube/post-latest', {
      method: 'POST',
      body: JSON.stringify({
        youtubeEnabled: Boolean(rebuilderDraft.youtubeEnabled),
        youtubeChannelUrl: rebuilderDraft.youtubeChannelUrl ?? '',
        youtubePingEveryone: Boolean(rebuilderDraft.youtubePingEveryone),
        forcePost: true,
      }),
    });
    if (res.ok && res.data.ok) {
      if (res.data.config) setRebuilderDraft(res.data.config);
      toast({
        type: res.data.result?.posted ? 'success' : 'info',
        title: res.data.result?.posted ? 'Latest Video Posted' : 'YouTube Check Complete',
        description: res.data.result?.posted
          ? `Posted "${res.data.result.video?.title || 'video'}" to #${res.data.result.discordChannelName || 'youtube-uploads'}.`
          : res.data.result?.reason || 'No new video posted.',
      });
    } else {
      toast({
        type: 'error',
        title: 'YouTube Post Failed',
        description: res.data?.error || 'Could not fetch or post latest YouTube video.',
      });
    }
    setTestingYoutube(false);
  };

  // Post message handlers
  const loadGuildChannels = useCallback(async () => {
    setLoadingChannels(true);
    const res = await apiFetch<{ guildId?: string; channels?: GuildChannelItem[]; error?: string }>(
      '/api/fortress/bot/channels'
    );
    if (res.ok && res.data.channels) {
      setChannels(res.data.channels);
      if (res.data.channels.length > 0) {
        setSelectedChannelId((curr) =>
          res.data.channels!.some((c) => c.id === curr) ? curr : res.data.channels![0].id
        );
      }
    } else {
      toast({
        type: 'error',
        title: 'Channel Fetch Failed',
        description: res.data?.error || 'Configure valid bot .env before fetching channels.',
      });
    }
    setLoadingChannels(false);
  }, [toast]);

  const handleSendMessage = async () => {
    if (!selectedChannelId) {
      toast({ type: 'warning', title: 'Select a Channel', description: 'Load and pick a Discord channel first.' });
      return;
    }
    if (!msgContent.trim() && !msgTitle.trim()) {
      toast({ type: 'warning', title: 'Message Empty', description: 'Write a message or embed title.' });
      return;
    }
    setSendingMsg(true);
    setLastSentUrl(null);
    const res = await apiFetch<{
      ok?: boolean;
      sent?: { messageId: string; channelId: string; channelName: string; url: string };
      error?: string;
    }>('/api/fortress/bot/message', {
      method: 'POST',
      body: JSON.stringify({
        channelId: selectedChannelId,
        mode: msgMode,
        title: msgTitle,
        content: msgContent,
        accentColorHex: msgAccent,
        pingEveryone: msgPingEveryone,
      }),
    });

    if (res.ok && res.data.sent) {
      setLastSentUrl(res.data.sent.url);
      setMsgContent('');
      setMsgTitle('');
      toast({
        type: 'success',
        title: 'Message Posted',
        description: `Sent ${msgMode} message to Discord channel.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Post Failed',
        description: res.data?.error || 'Ensure the bot has Send Messages / Embed Links in that channel.',
      });
    }
    setSendingMsg(false);
  };

  // Profile (Image & Bio) handlers
  const loadDiscordProfile = useCallback(async () => {
    setLoadingProfile(true);
    const res = await apiFetch<{ profile?: DiscordProfileData; error?: string }>(
      '/api/fortress/bot/profile'
    );
    if (res.ok && res.data.profile) {
      setProfile(res.data.profile);
      if (!profileDirtyRef.current) {
        setProfileBio(res.data.profile.bio || '');
        setProfileUsername(res.data.profile.username || '');
      }
    } else {
      toast({
        type: 'error',
        title: 'Profile Fetch Failed',
        description: res.data?.error || 'Configure valid bot credentials in Raw .env first.',
      });
    }
    setLoadingProfile(false);
  }, [toast]);

  const handleAvatarFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({
        type: 'error',
        title: 'Logo Too Large',
        description: 'Choose a PNG, JPG, WEBP, or GIF file smaller than 2 MB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarDataUri(reader.result);
        setAvatarUrlInput('');
        setClearAvatarFlag(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleBannerFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast({
        type: 'error',
        title: 'Banner Too Large',
        description: 'Choose a PNG, JPG, WEBP, or GIF banner smaller than 6 MB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBannerDataUri(reader.result);
        setBannerUrlInput('');
        setClearBannerFlag(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    setLastSyncNotes([]);
    setLastSyncWarnings([]);
    const res = await apiFetch<{
      ok?: boolean;
      profile?: DiscordProfileData;
      syncNotes?: string[];
      syncWarnings?: string[];
      nameStyle?: BotNameStyleConfig;
      error?: string;
    }>('/api/fortress/bot/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        avatar: avatarDataUri || (avatarUrlInput.trim() || undefined),
        clearAvatar: clearAvatarFlag,
        banner: bannerDataUri || (bannerUrlInput.trim() || undefined),
        clearBanner: clearBannerFlag,
        bio: profileBio,
        username: profileUsername !== profile?.username ? profileUsername : undefined,
        presenceStatus,
        presenceText: presenceText.trim(),
        presenceLogoUrl,
        nameStyle,
      }),
    });

    if (res.ok && res.data.profile) {
      const notes = res.data.syncNotes || [];
      const warnings = res.data.syncWarnings || [];
      profileDirtyRef.current = false;
      presenceDirtyRef.current = false;
      nameStyleDirtyRef.current = false;
      setProfile(res.data.profile);
      if (res.data.nameStyle) setNameStyle(res.data.nameStyle);
      setAvatarDataUri(null);
      setAvatarUrlInput('');
      setClearAvatarFlag(false);
      setBannerDataUri(null);
      setBannerUrlInput('');
      setClearBannerFlag(false);
      setLastSyncNotes(notes);
      setLastSyncWarnings(warnings);
      toast({
        type: warnings.length > 0 ? 'warning' : 'success',
        title:
          warnings.length > 0
            ? 'Saved With Discord Warnings'
            : 'Profile, Status & Name Style Updated',
        description:
          warnings.length > 0
            ? warnings[0]
            : presenceText.trim()
              ? `Status: ${presenceStatus} · ${presenceText.trim()}`
              : `Status: ${presenceStatus} (status-only)`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Profile Update Failed',
        description: res.data?.error || 'Could not update bot profile on Discord.',
      });
    }
    setSavingProfile(false);
  };

  const handleApplyNameStyle = async () => {
    setSavingStyleOnly(true);
    setLastSyncNotes([]);
    setLastSyncWarnings([]);
    const res = await apiFetch<{
      ok?: boolean;
      profile?: DiscordProfileData;
      syncNotes?: string[];
      syncWarnings?: string[];
      nameStyle?: BotNameStyleConfig;
      error?: string;
    }>('/api/fortress/bot/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        username:
          profileUsername.trim() && profileUsername.trim() !== profile?.username
            ? profileUsername.trim()
            : undefined,
        nameStyle,
      }),
    });

    if (res.ok) {
      const notes = res.data.syncNotes || [];
      const warnings = res.data.syncWarnings || [];
      nameStyleDirtyRef.current = false;
      if (res.data.profile) setProfile(res.data.profile);
      if (res.data.nameStyle) setNameStyle(res.data.nameStyle);
      setLastSyncNotes(notes);
      setLastSyncWarnings(warnings);
      toast({
        type: warnings.length > 0 ? 'warning' : 'success',
        title: warnings.length > 0 ? 'Name Style Saved (Check Warnings)' : 'Display Name Style Applied',
        description: warnings[0] || notes[0] || 'Synced display name customization with Discord.',
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Name Style Failed',
        description: res.data?.error || 'Could not apply display name style.',
      });
    }
    setSavingStyleOnly(false);
  };

  const handleClearStatusText = async () => {
    setPresenceText('');
    setPresenceLogoUrl('');
    setSavingProfile(true);
    const res = await apiFetch<{
      saved?: boolean;
      rebuilderConfig?: BotRebuilderConfig;
      error?: string;
    }>('/api/fortress/bot/rebuilder', {
      method: 'PUT',
      body: JSON.stringify({
        presenceStatus,
        presenceText: '',
        presenceLogoUrl: '',
      }),
    });

    if (res.ok && res.data.saved) {
      presenceDirtyRef.current = false;
      toast({
        type: 'success',
        title: 'Status Text Cleared',
        description: `Discord activity cleared. Bot shows ${presenceStatus} only.`,
      });
      await loadHost(true);
    } else {
      toast({
        type: 'error',
        title: 'Could Not Clear Status',
        description: res.data?.error || 'Could not clear status text.',
      });
    }
    setSavingProfile(false);
  };

  // Lazy load channels / profile / repo files on sub-tab visit
  const openBotFile = useCallback(
    async (filePath: string) => {
      setSelectedPath(filePath);
      setLoadingFile(true);
      const res = await apiFetch<{ path?: string; content?: string; error?: string }>(
        `/api/fortress/bot/file?path=${encodeURIComponent(filePath)}`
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
      const res = await apiFetch<BotInfoResponse & { error?: string }>('/api/fortress/bot/info');
      if (res.ok && res.data.ready) {
        setInfo(res.data);
        if (!preserveSelection || !selectedPath) {
          const preferred =
            res.data.files.find((f) => f.path === 'naero-bot/src/config/constants.js') ||
            res.data.files.find((f) => !f.path.endsWith('.gitkeep'));
          if (preferred) void openBotFile(preferred.path);
        }
      }
      setLoadingFiles(false);
    },
    [openBotFile, selectedPath]
  );

  useEffect(() => {
    if (subTab === 'message' && snapshot?.env.valid && channels.length === 0 && !loadingChannels) {
      void loadGuildChannels();
    }
    if (subTab === 'profile' && snapshot?.env.valid && !profile && !loadingProfile) {
      void loadDiscordProfile();
    }
    if (subTab === 'requests') {
      void loadRequests(false);
    }
    if (subTab === 'files' && !info && !loadingFiles) {
      void loadFilesInfo(false);
    }
  }, [
    subTab,
    snapshot?.env.valid,
    channels.length,
    loadingChannels,
    loadGuildChannels,
    profile,
    loadingProfile,
    loadDiscordProfile,
    loadRequests,
    info,
    loadingFiles,
    loadFilesInfo,
  ]);

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return (info?.files ?? []).filter((f) => !q || f.path.toLowerCase().includes(q));
  }, [fileQuery, info]);

  const isFileDirty = Boolean(selectedPath) && editorContent !== originalContent;

  const handleSaveFile = async () => {
    if (!selectedPath || savingFile) return;
    setSavingFile(true);
    const res = await apiFetch<{ saved?: boolean; error?: string }>('/api/fortress/bot/file', {
      method: 'PUT',
      body: JSON.stringify({ path: selectedPath, content: editorContent }),
    });
    if (res.ok && res.data.saved) {
      setOriginalContent(editorContent);
      toast({ type: 'success', title: 'Bot File Saved', description: `Updated ${selectedPath}.` });
      await loadFilesInfo(true);
    } else {
      toast({ type: 'error', title: 'Save Failed', description: res.data?.error || 'Could not save file.' });
    }
    setSavingFile(false);
  };

  const handleDownloadEnv = async () => {
    setDownloadingEnv(true);
    try {
      const response = await fetch('/api/fortress/bot/env/download', {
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
      anchor.download = 'naero-bot.env';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      toast({
        type: 'success',
        title: 'Saved .env Downloaded',
        description: keyCount
          ? `Exported naero-bot.env (${keyCount} variables). Rename to .env inside naero-bot/.`
          : 'Exported naero-bot.env. Rename to .env inside naero-bot/.',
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
      const url = `/api/fortress/bot/download?includeEnv=${includeEnvInZip ? '1' : '0'}`;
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
      anchor.download = info?.archiveName || 'naero-bot.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      toast({
        type: envIncluded || !includeEnvInZip ? 'success' : 'warning',
        title: envIncluded ? 'Bot Ready to Run' : 'Bot Archive Downloaded',
        description: envIncluded
          ? `naero-bot.zip includes your saved .env (${envKeyCount} keys) inside naero-bot/.env.`
          : includeEnvInZip
            ? 'naero-bot.zip downloaded without .env because no environment is saved yet.'
            : 'Clean naero-bot.zip downloaded without secrets.',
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
  const openRequestCount = useMemo(
    () => requests.filter((r) => r.status === 'open' || r.status === 'reviewing').length,
    [requests]
  );
  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedRequestId) ?? null,
    [requests, selectedRequestId]
  );

  const statusDisplayLabel =
    presenceStatus === 'online'
      ? 'Online'
      : presenceStatus === 'idle'
        ? 'Idle'
        : presenceStatus === 'dnd'
          ? 'Do Not Disturb'
          : 'Offline / Invisible';

  const statusDotClass =
    presenceStatus === 'online'
      ? 'bg-[#F2F1ED]'
      : presenceStatus === 'idle'
        ? 'bg-[#92949A]'
        : presenceStatus === 'dnd'
          ? 'bg-[#B51F32]'
          : 'bg-[#383B42]';

  const rawStylizedPreviewName = formatUnicodePreviewName(
    profileUsername || profile?.username || 'Naero',
    nameStyle.applyUnicodeFont ? nameStyle.fontId : 1
  );
  const stylizedPreviewName = nameStyle.applyUnicodeFont
    ? truncateDiscordNicknamePreview(rawStylizedPreviewName, 32)
    : rawStylizedPreviewName;
  const previewNameTruncated =
    nameStyle.applyUnicodeFont && rawStylizedPreviewName.length > stylizedPreviewName.length;
  const primaryPreviewHex = safeColorPickerHex(nameStyle.colors[0], '#FFFFFF');
  const secondaryPreviewHex = safeColorPickerHex(nameStyle.colors[1], primaryPreviewHex);

  return (
    <div className="space-y-5">
      {/* Unified Bot Host Control Header */}
      <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative w-12 h-12 rounded-2xl bg-[#141518] border border-[#24262B] overflow-hidden flex items-center justify-center shrink-0">
              {snapshot?.botIdentity?.avatarUrl || profile?.avatarUrl ? (
                <img
                  src={snapshot?.botIdentity?.avatarUrl || profile?.avatarUrl || ''}
                  alt="Discord bot logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Bot className="w-6 h-6 text-[#F2F1ED]" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-semibold text-white tracking-tight truncate">
                  {snapshot?.botIdentity?.tag || profile?.tag || 'Naero Hosted Discord Bot'}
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
                          ? 'Connecting...'
                          : runtimeState === 'error'
                            ? 'Error'
                            : 'Stopped'}
                  </span>
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#D8D8D5] tabular-nums">
                <span>
                  {snapshot?.guildSummary?.name
                    ? `Guild: ${snapshot.guildSummary.name}`
                    : snapshot?.env.guildId
                      ? `Guild ID: ${snapshot.env.guildId}`
                      : 'Configure .env to connect'}
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setSubTab('profile')}
                  className="inline-flex items-center gap-1.5 text-[#F2F1ED] hover:text-white transition-colors cursor-pointer"
                >
                  <span className={cn('w-2 h-2 rounded-full', statusDotClass)} aria-hidden="true" />
                  <span>
                    {presenceText.trim()
                      ? `${statusDisplayLabel} · ${presenceText.trim()}`
                      : statusDisplayLabel}
                  </span>
                </button>
                <span aria-hidden="true">·</span>
                <span>Uptime {formatUptime(snapshot?.uptimeSeconds ?? 0)}</span>
                {snapshot?.pid && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">PID {snapshot.pid}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Primary Lifecycle & Deploy Controls */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 pr-2 mr-1 border-r border-[#24262B]">
              <span className="text-xs text-[#D8D8D5] whitespace-nowrap">Auto-start</span>
              <Switch
                checked={autoStartDraft}
                onCheckedChange={(v) => void handleToggleSupervisor('autoStart', v)}
                aria-label="Auto-start hosted Discord bot"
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
                <span>Start Bot</span>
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

            <Button
              variant="secondary"
              size="md"
              loading={deploying}
              loadingText="Deploying..."
              disabled={!snapshot?.env.valid}
              onClick={() => void handleDeployCommands()}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Deploy Commands</span>
            </Button>
          </div>
        </div>

        {/* Validation or Runtime Notice */}
        {snapshot?.lastError && (
          <div className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-4 py-2.5 text-xs text-[#B51F32]">
            {snapshot.lastError}
          </div>
        )}
        {!loadingHost && !snapshot?.env.valid && (
          <div className="rounded-xl bg-[#141518] border border-[#24262B] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#F2F1ED]">
              {snapshot?.env.validationError ||
                'Paste your Discord bot .env variables inside Raw .env to unlock hosting, command deploy, rebuilder, messaging, and profile customization.'}
            </p>
            <Button variant="secondary" size="sm" onClick={() => setSubTab('env')}>
              Open Raw .env Vault
            </Button>
          </div>
        )}

        {/* Sub-tab Navigation Strip */}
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
                    layoutId={shouldReduce ? undefined : 'fortress-bot-subtab'}
                    transition={NAERO_TOKENS.spring.snappy}
                    className="absolute inset-0 rounded-lg bg-[#D8D8D5]"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5" aria-hidden="true" />
                <span className="relative z-10">{tab.label}</span>
                {tab.id === 'requests' && openRequestCount > 0 && (
                  <span
                    className={cn(
                      'relative z-10 font-mono text-[10px] px-1.5 py-0.5 rounded-full tabular-nums',
                      active ? 'bg-[#08090B] text-white' : 'bg-[#92949A]/20 text-[#92949A]'
                    )}
                  >
                    {openRequestCount}
                  </span>
                )}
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
              <h3 className="font-display text-sm font-semibold text-white">Environment &amp; Watchdog</h3>
              <Button variant="ghost" size="sm" onClick={() => void loadHost(false)} disabled={loadingHost}>
                <RefreshCw className={cn('w-3.5 h-3.5', loadingHost && 'animate-spin')} />
                <span>Refresh</span>
              </Button>
            </div>

            <div className="divide-y divide-[#24262B]/70 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Token Secret</span>
                <span className="font-mono text-white">
                  {snapshot?.env.hasToken ? snapshot.env.tokenPreview : 'Not configured'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Client ID</span>
                <span className="font-mono text-white tabular-nums">
                  {snapshot?.env.clientId || '—'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Guild ID</span>
                <span className="font-mono text-white tabular-nums">
                  {snapshot?.env.guildId || '—'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#D8D8D5]">Owner ID</span>
                <span className="font-mono text-white tabular-nums">
                  {snapshot?.env.ownerId || '—'}
                </span>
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
                <span className="text-[#D8D8D5]">Crash Count</span>
                <span className="font-mono text-white tabular-nums">{snapshot?.crashCount ?? 0}</span>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#24262B]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-white">Always Online (24/7 Watchdog)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Probes gateway heartbeat every 20s and recovers stalled workers.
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
                    Automatically restarts after unexpected exits with exponential backoff.
                  </p>
                </div>
                <Switch
                  checked={snapshot?.autoRestartOnCrash ?? true}
                  onCheckedChange={(v) => void handleToggleSupervisor('autoRestartOnCrash', v)}
                />
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSubTab('rebuilder')} className="w-full">
                <Hammer className="w-3.5 h-3.5" />
                <span>Configure &amp; Run Rebuilder</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setSubTab('requests')} className="w-full">
                <Inbox className="w-3.5 h-3.5" />
                <span>Review Support Requests ({openRequestCount})</span>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Hosted Bot Console</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Live stdout/stderr stream from the hosted child process with automatic token redaction.
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#666A73] tabular-nums">
                {snapshot?.logs.length ?? 0} lines
              </span>
            </div>

            <div className="flex-1 min-h-[300px] max-h-[380px] overflow-y-auto rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 font-mono text-[11px] leading-relaxed space-y-1">
              {!snapshot?.logs.length ? (
                <p className="text-[#666A73] py-10 text-center">
                  No logs yet. Configure your Raw .env and click Start Bot.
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
                            ? 'text-[#F2F1ED]'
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

      {/* TAB 2: Raw .env Vault */}
      {subTab === 'env' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Raw .env Variables</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  IDs and non-secret keys remain visible after saving; secrets keep{' '}
                  <code className="text-[#F2F1ED]">__KEEP_SAVED_SECRET__</code> unless replaced.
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
                    setRawEnvDraft(RAW_ENV_TEMPLATE);
                  }}
                >
                  Load Template
                </Button>
              </div>
            </div>

            {snapshot?.env.unsealFailed && (
              <div className="rounded-xl bg-[#92949A]/10 border border-[#92949A]/35 px-4 py-3 text-xs text-[#92949A] leading-relaxed">
                {snapshot.env.validationError ||
                  'Your previously saved .env could not be unlocked because the server encryption key changed. Set AUTH_SECRET or FORTRESS_ENCRYPTION_KEY in Settings → Secrets, then re-paste DISCORD_TOKEN and save again.'}
              </div>
            )}

            <textarea
              value={rawEnvDraft}
              onChange={(e) => {
                setEnvDirty(true);
                setRawEnvDraft(e.target.value);
              }}
              spellCheck={false}
              placeholder={RAW_ENV_TEMPLATE}
              aria-label="Raw .env configuration"
              className="w-full h-64 rounded-xl bg-[#08090B] border border-[#24262B] p-4 font-mono text-xs leading-relaxed text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              {snapshot?.env.hasEnv ? (
                <Button variant="danger" size="sm" disabled={savingEnv} onClick={() => void handleClearEnv()}>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Stored .env</span>
                </Button>
              ) : (
                <span className="text-xs text-[#666A73]">Required keys: DISCORD_TOKEN, CLIENT_ID, GUILD_ID, OWNER_ID</span>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="md"
                  loading={savingEnv}
                  loadingText="Sealing..."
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
                No variables stored yet. Paste your Discord bot token and server IDs on the left to
                initialize the encrypted vault.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Server Rebuilder */}
      {subTab === 'rebuilder' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">Server Rebuilder Configuration</h3>
                <p className="text-xs text-[#666A73] mt-0.5">
                  Customize branding and rebuild behavior for automated server roles, categories, channels, and panels.
                </p>
              </div>
              <Button
                variant="danger"
                size="md"
                loading={runningRebuilder}
                loadingText="Wiping & Remaking..."
                disabled={!snapshot?.env.valid}
                onClick={() => setConfirmWipeOpen(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Wipe &amp; Remake Server (New Layout)</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Brand Title"
                value={rebuilderDraft.brandName}
                onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, brandName: e.target.value }))}
                placeholder="Naero"
              />

              <div>
                <label className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
                  Embed Accent Color
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(rebuilderDraft.accentColorHex) ? rebuilderDraft.accentColorHex : '#B51F32'}
                    onChange={(e) =>
                      patchRebuilderDraft((prev) => ({ ...prev, accentColorHex: e.target.value.toUpperCase() }))
                    }
                    className="h-10 w-12 rounded-none bg-[#08090B] border border-[#383B42] p-1 cursor-pointer shrink-0"
                    aria-label="Pick embed accent color"
                  />
                  <input
                    type="text"
                    value={rebuilderDraft.accentColorHex}
                    onChange={(e) =>
                      patchRebuilderDraft((prev) => ({ ...prev, accentColorHex: e.target.value }))
                    }
                    placeholder="#B51F32"
                    className="w-full h-10 rounded-none bg-[#08090B] border border-[#383B42] px-3 font-mono text-xs text-[#F2F1ED] focus:outline-none focus:border-[#B51F32]"
                  />
                </div>
              </div>
            </div>

            <Input
              label="Embed Footer Text"
              value={rebuilderDraft.footerText}
              onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, footerText: e.target.value }))}
              placeholder="Naero · Automated Access & Community Platform"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Owner Role Name"
                value={rebuilderDraft.ownerRoleName ?? 'The Whale himself'}
                onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, ownerRoleName: e.target.value }))}
                placeholder="The Whale himself"
              />
              <Input
                label="Auto-Promote Owner Username"
                value={rebuilderDraft.ownerUsername ?? 'Felix'}
                onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, ownerUsername: e.target.value }))}
                placeholder="Felix"
              />
            </div>

            <Input
              label="Custom Panel Banner URL (Optional HTTPS Override)"
              value={rebuilderDraft.panelBannerUrl ?? ''}
              onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, panelBannerUrl: e.target.value }))}
              placeholder="Leave blank to use built-in obsidian Naero banners"
            />

            <div className="divide-y divide-[#24262B]/70 rounded-xl bg-[#08090B] border border-[#24262B] px-4">
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Add Missing Channels Only (Keep Existing)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Non-destructive: only creates missing roles, categories, and channels without editing or deleting anything you already have.
                  </p>
                </div>
                <Switch
                  checked={Boolean(rebuilderDraft.addMissingOnly)}
                  onCheckedChange={(v) =>
                    patchRebuilderDraft((prev) => ({
                      ...prev,
                      addMissingOnly: v,
                      wipeBeforeRebuild: v ? false : prev.wipeBeforeRebuild,
                    }))
                  }
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Top Server Stats Voice Channels</p>
                  <p className="text-[11px] text-[#666A73]">
                    Adds locked top counters (<span className="text-[#F2F1ED]">Hub Status</span>, Members, Online, Boosts) where @everyone can view but cannot connect.
                  </p>
                </div>
                <Switch
                  checked={rebuilderDraft.includeStatsChannels !== false}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, includeStatsChannels: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Dedicated Support Desk &amp; Open Tickets Categories</p>
                  <p className="text-[11px] text-[#666A73]">
                    Creates <span className="font-mono text-[#D8D8D5]">SUPPORT DESK</span> (#support, #key-help, #script-support, #bug-reports, #game-requests) and private <span className="font-mono text-[#D8D8D5]">OPEN TICKETS</span> (#open-tickets queue + 🟢/🔴 ticket-* channels).
                  </p>
                </div>
                <Switch
                  checked={rebuilderDraft.includeSupportCategory !== false}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, includeSupportCategory: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Creations Category</p>
                  <p className="text-[11px] text-[#666A73]">
                    Adds <span className="font-mono text-[#D8D8D5]">CREATIONS</span> with <span className="font-mono text-[#D8D8D5]">#media</span> (Forum) and <span className="font-mono text-[#D8D8D5]">#suggestions</span>.
                  </p>
                </div>
                <Switch
                  checked={rebuilderDraft.includeCreationsCategory !== false}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, includeCreationsCategory: v }))}
                />
              </div>
              <div className="py-3 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-white">YouTube Category &amp; Auto-Post (Read-Only)</p>
                    <p className="text-[11px] text-[#666A73]">
                      Adds locked <span className="font-mono text-[#D8D8D5]">YOUTUBE</span> (<span className="font-mono text-[#D8D8D5]">#youtube-uploads</span>) where members cannot type — the bot auto-posts new uploads every 5 min.
                    </p>
                  </div>
                  <Switch
                    checked={rebuilderDraft.includeYoutubeCategory !== false}
                    onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, includeYoutubeCategory: v }))}
                  />
                </div>
                {rebuilderDraft.includeYoutubeCategory !== false && (
                  <div className="rounded-none bg-[#141518] border border-[#383B42] p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#F2F1ED]">Connect YouTube Channel</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-[#92949A]">Auto-Post</span>
                        <Switch
                          checked={Boolean(rebuilderDraft.youtubeEnabled)}
                          onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, youtubeEnabled: v }))}
                        />
                      </div>
                    </div>
                    <Input
                      label="Channel URL, @handle, or UC... Channel ID"
                      value={rebuilderDraft.youtubeChannelUrl ?? ''}
                      onChange={(e) => patchRebuilderDraft((prev) => ({ ...prev, youtubeChannelUrl: e.target.value }))}
                      placeholder="https://www.youtube.com/@yourchannel"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-[11px] text-[#D8D8D5] cursor-pointer">
                        <Switch
                          checked={Boolean(rebuilderDraft.youtubePingEveryone)}
                          onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, youtubePingEveryone: v }))}
                        />
                        <span>Ping @everyone on new video</span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={savingRebuilder}
                          loadingText="Saving..."
                          onClick={() => void handleSaveRebuilder()}
                        >
                          <span>Save YouTube</span>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={testingYoutube}
                          loadingText="Checking..."
                          disabled={!snapshot?.env.valid || !rebuilderDraft.youtubeChannelUrl?.trim()}
                          onClick={() => void handleYoutubePostLatest()}
                        >
                          <Play className="w-3 h-3" />
                          <span>Post Latest Video</span>
                        </Button>
                      </div>
                    </div>
                    {rebuilderDraft.youtubeChannelId && (
                      <p className="text-[10px] font-mono text-[#92949A]">
                        Resolved Channel ID: <span className="text-[#F2F1ED]">{rebuilderDraft.youtubeChannelId}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Voice Channels Category</p>
                  <p className="text-[11px] text-[#666A73]">
                    Adds <span className="font-mono text-[#D8D8D5]">VOICE CHANNELS</span> (General VC, Scripting Lounge, Gaming Squad, Support Waiting) for verified members.
                  </p>
                </div>
                <Switch
                  checked={rebuilderDraft.includeVoiceChannels !== false}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, includeVoiceChannels: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Remove Everything First (Clean Wipe)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Deletes all existing channels, categories, and deletable roles before creating fresh roles &amp; channel permissions.
                  </p>
                </div>
                <Switch
                  checked={!rebuilderDraft.addMissingOnly && rebuilderDraft.wipeBeforeRebuild}
                  onCheckedChange={(v) =>
                    patchRebuilderDraft((prev) => ({
                      ...prev,
                      wipeBeforeRebuild: v,
                      addMissingOnly: v ? false : prev.addMissingOnly,
                    }))
                  }
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Sync Emoji Names &amp; Channel Topics</p>
                  <p className="text-[11px] text-[#666A73]">Applies styled category/channel labels and slowmodes in place.</p>
                </div>
                <Switch
                  checked={rebuilderDraft.syncAppearance}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, syncAppearance: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Publish Automated Panels</p>
                  <p className="text-[11px] text-[#666A73]">Updates #welcome, #rules, #verify, #claim-a-key, and #loader-scripts.</p>
                </div>
                <Switch
                  checked={rebuilderDraft.publishPanels}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, publishPanels: v }))}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white">Force Fresh Panel Messages</p>
                  <p className="text-[11px] text-[#666A73]">Replaces existing tracked panel messages with fresh embeds.</p>
                </div>
                <Switch
                  checked={rebuilderDraft.rebuildPanels}
                  onCheckedChange={(v) => patchRebuilderDraft((prev) => ({ ...prev, rebuildPanels: v }))}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <Button
                variant="secondary"
                size="md"
                loading={savingRebuilder}
                loadingText="Saving..."
                onClick={() => void handleSaveRebuilder()}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Config</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                loading={postingPanels}
                loadingText="Posting Panels..."
                disabled={!snapshot?.env.valid || wipingPanels}
                onClick={() => void handlePostAllPanels()}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Post All Panels</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                loading={wipingPanels}
                loadingText="Remaking Panels..."
                disabled={!snapshot?.env.valid || postingPanels}
                onClick={() => setConfirmWipePanelsOpen(true)}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Wipe &amp; Remake Panels</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                loading={runningRebuilder}
                loadingText="Adding Missing..."
                disabled={!snapshot?.env.valid}
                onClick={() => void handleRunRebuilder({ addMissingOnly: true, wipeBeforeRebuild: false })}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Add Missing Channels</span>
              </Button>
              <Button
                variant="primary"
                size="md"
                loading={runningRebuilder}
                loadingText={
                  rebuilderDraft.addMissingOnly
                    ? 'Adding Missing...'
                    : 'Rebuilding Server...'
                }
                disabled={!snapshot?.env.valid}
                onClick={() => {
                  if (!rebuilderDraft.addMissingOnly && rebuilderDraft.wipeBeforeRebuild) {
                    setConfirmWipeOpen(true);
                  } else {
                    void handleRunRebuilder();
                  }
                }}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>
                  {rebuilderDraft.addMissingOnly
                    ? 'Run Missing-Only Sync'
                    : 'Run Server Rebuilder'}
                </span>
              </Button>
              <Button
                variant="danger"
                size="md"
                loading={runningRebuilder}
                loadingText="Wiping & Remaking..."
                disabled={!snapshot?.env.valid}
                onClick={() => setConfirmWipeOpen(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Wipe &amp; Remake Server (New Layout)</span>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-white">Execution Output</h3>
            <div className="rounded-none bg-[#08090B] border border-[#24262B] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#F2F1ED]">Server Blueprint</span>
                <span className="text-[10px] font-mono text-[#666A73]">Synced with naero-bot</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                {rebuilderDraft.includeStatsChannels !== false && (
                  <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">╭・📊・SERVER STATS</p>
                    <p className="text-[#92949A] font-mono text-[10px] mt-1">Hub · Members · Online · Boosts</p>
                  </div>
                )}
                <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・📌・INFO &amp; RULES</p>
                  <p className="text-[#92949A] font-mono text-[10px] mt-1">welcome · rules · announcements · faq · goodbye</p>
                </div>
                <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・🛡️・VERIFICATION</p>
                  <p className="text-[#92949A] font-mono text-[10px] mt-1">verify</p>
                </div>
                <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・🔑・KEY &amp; LOADER</p>
                  <p className="text-[#92949A] font-mono text-[10px] mt-1">claim-a-key · loader · games · updates</p>
                </div>
                <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・💬・COMMUNITY</p>
                  <p className="text-[#92949A] font-mono text-[10px] mt-1">general · 🏴󠁧󠁢󠁥󠁮󠁧󠁿 english · spanish · 🇷🇺 russian · showcase</p>
                </div>
                {rebuilderDraft.includeCreationsCategory !== false && (
                  <div className="rounded-none bg-[#141518] border border-[#383B42] p-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・🎨・CREATIONS</p>
                    <p className="text-[#92949A] font-mono text-[10px] mt-1">media (Forum) · suggestions</p>
                  </div>
                )}
                {rebuilderDraft.includeYoutubeCategory !== false && (
                  <div className="rounded-none bg-[#141518] border border-[#B51F32]/70 p-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・📺・YOUTUBE</p>
                    <p className="text-[#92949A] font-mono text-[10px] mt-1">youtube-uploads (auto-post, read-only)</p>
                  </div>
                )}
                {rebuilderDraft.includeSupportCategory !== false && (
                  <>
                    <div className="rounded-none bg-[#141518] border border-[#801C2B] p-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・🎧・SUPPORT DESK</p>
                      <p className="text-[#92949A] font-mono text-[10px] mt-1">support · key-help · script-support · bug-reports · game-requests</p>
                    </div>
                    <div className="rounded-none bg-[#141518] border border-[#22C55E]/40 p-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">┃・🟢・OPEN TICKETS</p>
                      <p className="text-[#92949A] font-mono text-[10px] mt-1">🎫 open-tickets queue · 🟢/🔴 ticket-* channels</p>
                    </div>
                  </>
                )}
                {rebuilderDraft.includeVoiceChannels !== false && (
                  <div className="rounded-none bg-[#141518] border border-[#383B42] p-2.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#D8D8D5]">┃・🔊・VOICE LOUNGE</p>
                    <p className="text-[#92949A] font-mono text-[10px] mt-1">General · Scripting · Gaming · Support Waiting</p>
                  </div>
                )}
                <div className="rounded-none bg-[#141518] border border-[#24262B] p-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#F2F1ED]">╰・🔒・STAFF HQ &amp; LOGS</p>
                  <p className="text-[#92949A] font-mono text-[10px] mt-1">staff · bot-cmds · keys · verify-logs · mod-logs · transcripts</p>
                </div>
              </div>
            </div>

            {!lastRebuildResult ? (
              <div className="py-6 text-center space-y-2">
                <Hammer className="w-6 h-6 text-[#666A73] mx-auto" />
                <p className="text-xs text-[#D8D8D5]">
                  Click <strong>{rebuilderDraft.wipeBeforeRebuild ? 'Wipe & Remake Server (New Layout)' : 'Run Server Rebuilder'}</strong> to apply this structure.
                </p>
                <p className="text-[11px] text-[#666A73] leading-relaxed">
                  {rebuilderDraft.wipeBeforeRebuild
                    ? 'Full clean rebuild removes existing channels, categories, and deletable roles, then builds all 11 categories, fresh roles, stats/voice counters, Creations, YouTube, Support & Tickets, and panels with the new NAERO banners.'
                    : 'Safe sync mode updates existing channels, roles, permissions, and panels without deleting them.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 p-3 flex items-center gap-2 text-[#F2F1ED]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {lastRebuildResult.wiped ? 'Wiped & Rebuilt ' : 'Rebuilt '}
                    <strong>{lastRebuildResult.guildName || 'Discord Server'}</strong>
                  </span>
                </div>
                {lastRebuildResult.wiped && (
                  <div className="grid grid-cols-2 gap-2 text-center tabular-nums">
                    <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/35 p-3">
                      <span className="text-[11px] text-[#D8D8D5]">Removed Channels</span>
                      <p className="font-display text-lg font-semibold text-[#B51F32] mt-0.5">
                        {lastRebuildResult.deletedChannels ?? 0}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/35 p-3">
                      <span className="text-[11px] text-[#D8D8D5]">Removed Roles</span>
                      <p className="font-display text-lg font-semibold text-[#B51F32] mt-0.5">
                        {lastRebuildResult.deletedRoles?.length ?? 0}
                      </p>
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3">
                    <span className="text-[11px] text-[#666A73]">Channels Created</span>
                    <p className="font-display text-lg font-semibold text-white mt-0.5">
                      {lastRebuildResult.createdItems?.length ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3">
                    <span className="text-[11px] text-[#666A73]">Roles Created</span>
                    <p className="font-display text-lg font-semibold text-white mt-0.5">
                      {lastRebuildResult.createdRoles?.length ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3">
                    <span className="text-[11px] text-[#666A73]">Panels Posted</span>
                    <p className="font-display text-lg font-semibold text-white mt-0.5">
                      {lastRebuildResult.publishedPanels?.length ?? 0}
                    </p>
                  </div>
                </div>
                {lastRebuildResult.inviteUrl && (
                  <div className="rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/35 p-3 text-[11px] text-[#F2F1ED] flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold block">
                        Permanent Invite (Unlimited · Never Expires)
                        {lastRebuildResult.inviteDmSent ? ' · Sent to your DMs' : ''}
                      </span>
                      <span className="font-mono text-white select-all break-all">
                        {lastRebuildResult.inviteUrl}
                      </span>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(lastRebuildResult.inviteUrl!);
                        toast({ type: 'success', title: 'Invite Copied', description: lastRebuildResult.inviteUrl! });
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </Button>
                  </div>
                )}
                {Boolean(lastRebuildResult.ownerAssigned?.length) && (
                  <div className="rounded-xl bg-[#A8ABB2]/10 border border-[#A8ABB2]/30 p-3 text-[11px] text-[#A8ABB2] space-y-1">
                    <span className="text-[#A8ABB2] font-semibold block">
                      Owner Role Promoted ({lastRebuildResult.ownerRoleName || 'The Whale himself'})
                    </span>
                    {lastRebuildResult.ownerAssigned!.map((entry) => (
                      <p key={entry.id} className="font-mono text-[11px]">
                        {entry.tag} · ID: <span className="text-white select-all">{entry.id}</span>
                      </p>
                    ))}
                    <p className="text-[10px] text-[#A8ABB2]/80 pt-0.5">
                      Copy this numeric ID into <code>OWNER_ID</code> inside Raw <code>.env</code> to lock owner-only slash commands.
                    </p>
                  </div>
                )}
                {Boolean(lastRebuildResult.createdRoles?.length) && (
                  <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3 text-[11px] text-[#F2F1ED]">
                    <span className="text-[#666A73] block mb-1">Roles &amp; Permissions Configured</span>
                    <span>{lastRebuildResult.createdRoles!.join(' · ')}</span>
                  </div>
                )}
                {Boolean(lastRebuildResult.skippedChannels?.length || lastRebuildResult.skippedRoles?.length) && (
                  <div className="rounded-xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 p-3 text-[11px] text-[#92949A] space-y-1">
                    <p className="font-semibold">Protected items Discord kept in place:</p>
                    {lastRebuildResult.skippedChannels?.map((s, idx) => (
                      <p key={`sc-${idx}`} className="truncate text-[#92949A]/80">• {s}</p>
                    ))}
                    {lastRebuildResult.skippedRoles?.map((s, idx) => (
                      <p key={`sr-${idx}`} className="truncate text-[#92949A]/80">• @{s}</p>
                    ))}
                  </div>
                )}
                {Boolean(lastRebuildResult.hierarchyWarnings?.length) && (
                  <div className="rounded-xl bg-[rgba(214,173,114,0.12)] border border-[#92949A]/35 p-3 text-[#92949A] space-y-1">
                    {lastRebuildResult.hierarchyWarnings!.map((w, idx) => (
                      <p key={`hw-${idx}`}>
                        {w.includes('Move the bot') || w.includes('No member') || w.includes('Could not') || w.startsWith('Created ')
                          ? w
                          : `Move the bot role above ${w} in Discord Server Settings.`}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

            <WarningModal
              open={confirmWipeOpen}
              onClose={() => setConfirmWipeOpen(false)}
              onConfirm={() => {
                setConfirmWipeOpen(false);
                void handleRunRebuilder({
                  addMissingOnly: false,
                  wipeBeforeRebuild: true,
                  includeStatsChannels: true,
                  includeVoiceChannels: true,
                  includeSupportCategory: true,
                  includeCreationsCategory: true,
                  includeYoutubeCategory: true,
                  syncAppearance: true,
                  publishPanels: true,
                  rebuildPanels: true,
                });
              }}
              title="Wipe & Remake Whole Server (New Layout)?"
              description="This deletes all existing channels, categories, messages inside them, and deletable roles in the configured Discord server, then builds the complete 11-category NAERO layout (Server Stats, Information, Verification, Key & Loader, Community, Creations, read-only YouTube, Support, private Tickets, Voice Channels, and Staff HQ & Logs) with fresh roles, permissions, and NAERO panels."
              confirmLabel="Yes, Wipe & Remake Server"
              cancelLabel="Cancel"
            />
            <WarningModal
              open={confirmWipePanelsOpen}
              onClose={() => setConfirmWipePanelsOpen(false)}
              onConfirm={() => {
                setConfirmWipePanelsOpen(false);
                void handleWipeAndRemakePanels();
              }}
              title="Wipe & Remake Every Panel?"
              description="This removes every bot message across #rules, #verify, #claim-a-key, #loader-scripts, and support channels, then reposts every panel fresh with the new icon banners. Member welcome cards in #welcome, channels, and roles stay intact."
              confirmLabel="Yes, Wipe & Remake Panels"
              cancelLabel="Cancel"
            />

            {lastPanelResetResult && (
              <div className="lg:col-span-12 rounded-none bg-[#141518] border border-[#383B42] p-4 flex flex-col gap-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-[#F2F1ED]">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#F2F1ED]" />
                    <span>
                      {lastPanelResetResult.mode === 'post' ? (
                        <>
                          Posted/updated <strong>{lastPanelResetResult.publishedPanels.length}</strong> panel(s) on{' '}
                          <strong>{lastPanelResetResult.guildName || 'your guild'}</strong>.
                        </>
                      ) : (
                        <>
                          Deleted <strong>{lastPanelResetResult.deletedMessages}</strong> old panel message(s) and remade{' '}
                          <strong>{lastPanelResetResult.publishedPanels.length}</strong> panel(s) on{' '}
                          <strong>{lastPanelResetResult.guildName || 'your guild'}</strong>.
                        </>
                      )}
                    </span>
                  </div>
                  {lastPanelResetResult.publishedPanels.length > 0 && (
                    <span className="text-[11px] text-[#D8D8D5] font-mono">
                      {lastPanelResetResult.publishedPanels.join(' · ')}
                    </span>
                  )}
                </div>
                {lastPanelResetResult.warnings && lastPanelResetResult.warnings.length > 0 && (
                  <p className="text-[11px] text-[#D8D8D5] font-mono border-t border-[#24262B] pt-2">
                    Warnings: {lastPanelResetResult.warnings.join(' | ')}
                  </p>
                )}
              </div>
            )}

            {/* Icon-Themed Banners & Welcome/Goodbye Card Previews */}
            <div className="lg:col-span-12 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Panel Icon Banners &amp; Member Cards
                  </h3>
                  <p className="text-xs text-[#666A73] mt-0.5">
                    Every panel uses a matching icon banner. Joining members receive the live grid Welcome card; leaving members post in #goodbye.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Live Welcome Card Preview */}
                <div
                  className="lg:col-span-7 relative rounded-none border border-[#383B42] border-l-[4px] border-l-[#B51F32] overflow-hidden p-5 sm:p-6 bg-[#08090B]"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, rgba(56,59,66,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,59,66,0.22) 1px, transparent 1px)',
                    backgroundSize: '28px 28px',
                  }}
                >
                  <div className="pointer-events-none absolute -top-12 -left-12 w-48 h-48 bg-[#B51F32]/15 blur-3xl" />
                  <div className="pointer-events-none absolute -bottom-16 -right-10 w-52 h-52 bg-[#801C2B]/15 blur-3xl" />
                  <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
                    {/* Avatar inside sharp architectural plate */}
                    <div className="relative w-24 h-24 shrink-0 rounded-none p-2 bg-[#141518] border border-[#383B42] border-t-2 border-t-[#B51F32]">
                      <img
                        src="/assets/aistudio/naero-logo-transparent_d60e3527.png"
                        alt="Naero official logo"
                        className="w-full h-full object-contain p-1"
                      />
                      <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-[#B51F32] border-2 border-[#08090B]" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#92949A]">
                          Access Granted // {rebuilderDraft.brandName || 'Naero'}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-none bg-[#1B1D21] border border-[#B51F32]/60 text-[#F2F1ED]">
                          MEMBER #142
                        </span>
                      </div>
                      <div>
                        <p className="font-display text-xl font-semibold text-[#F2F1ED] leading-tight truncate">
                          Alex Rivera
                        </p>
                        <p className="text-xs text-[#92949A] font-mono">@alex.rivera</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="rounded-none bg-[#141518] border border-[#383B42] border-l-2 border-l-[#B51F32] px-2.5 py-1.5">
                          <span className="block text-[9px] font-mono uppercase tracking-wider text-[#666A73]">
                            Joined At
                          </span>
                          <span className="text-[11px] font-medium text-[#F2F1ED]">Dec 19, 2026 · 14:22 UTC</span>
                        </div>
                        <div className="rounded-none bg-[#141518] border border-[#383B42] px-2.5 py-1.5">
                          <span className="block text-[9px] font-mono uppercase tracking-wider text-[#666A73]">
                            Account Created
                          </span>
                          <span className="text-[11px] font-medium text-[#D8D8D5]">Mar 04, 2023</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Goodbye Card Preview */}
                <div className="lg:col-span-5 rounded-none border border-[#383B42] border-t-2 border-t-[#801C2B] bg-[#08090B] overflow-hidden flex flex-col">
                  <div className="h-28 w-full overflow-hidden border-b border-[#24262B] bg-[#08090B]">
                    <img
                      src="/assets/banners/goodbye.png?v=5"
                      alt="Goodbye banner preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#B51F32]">
                        🚪┃goodbye · INFORMATION
                      </p>
                      <p className="text-sm font-semibold text-[#F2F1ED] mt-0.5">
                        Member Left the Server
                      </p>
                      <p className="text-xs text-[#D8D8D5] mt-1">
                        Farewell, <strong className="text-[#F2F1ED]">Alex Rivera</strong> (@alex.rivera). Thanks for hanging out with us!
                      </p>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#666A73] pt-2 border-t border-[#24262B] font-mono">
                      <span>Left: Just now</span>
                      <span>141 members</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Simple Single-Embed Discord Panel Preview */}
              <div className="space-y-2.5 pt-2">
                <p className="text-xs font-medium text-[#D8D8D5]">
                  Panel Preview
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {[
                    {
                      key: 'access',
                      ext: 'png',
                      title: '🔑 Key Access',
                      desc: 'Get or check your key below.',
                      buttons: [
                        { label: '🔑 Claim Key', primary: true },
                        { label: '✅ Check' },
                        { label: '📋 My Key' },
                      ],
                    },
                    {
                      key: 'verify',
                      ext: 'png',
                      title: '✅ Verify',
                      desc: 'Click below to verify.',
                      buttons: [{ label: '✅ Verify', primary: true }],
                    },
                    {
                      key: 'loader',
                      ext: 'png',
                      title: '📦 Loader',
                      desc: '💻 PC & 📱 Mobile builds.',
                      buttons: [],
                    },
                    {
                      key: 'faq',
                      ext: 'jpg',
                      title: '📖 FAQ',
                      desc: 'NAERO Q&A in diff style.',
                      buttons: [],
                    },
                    {
                      key: 'youtube',
                      ext: 'jpg',
                      title: '📺 YouTube Uploads',
                      desc: 'Auto-posted videos & subscribe button.',
                      buttons: [{ label: 'Subscribe on YouTube' }],
                    },
                  ].map((panel) => (
                    <div key={panel.key} className="space-y-1.5">
                      <div className="rounded-none overflow-hidden bg-[#141518] border border-[#24262B] border-l-[3px] border-l-[#B51F32] p-3 space-y-2.5">
                        <div>
                          <p className="font-display text-sm font-semibold text-[#F2F1ED] leading-tight">
                            {panel.title}
                          </p>
                          <p className="text-[11px] text-[#D8D8D5] mt-1">{panel.desc}</p>
                        </div>
                        <div className="aspect-[16/5] rounded-none overflow-hidden bg-[#08090B] border border-[#24262B]">
                          <img
                            src={`/assets/banners/${panel.key}.${panel.ext}?v=6`}
                            alt={`${panel.title} panel preview`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      </div>
                      {panel.buttons.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {panel.buttons.map((btn) => (
                            <span
                              key={btn.label}
                              className={
                                btn.primary
                                  ? 'px-2.5 py-1 rounded-none bg-[#B51F32] text-[#F2F1ED] text-[10px] font-medium'
                                  : 'px-2.5 py-1 rounded-none bg-[#1B1D21] border border-[#383B42] text-[#D8D8D5] text-[10px] font-medium'
                              }
                            >
                              {btn.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Banner Thumbnails */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {PANEL_BANNER_PREVIEWS.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-none overflow-hidden border border-[#24262B] bg-[#08090B] group"
                  >
                    <div className="aspect-[16/9] overflow-hidden bg-[#0D0E10] flex items-center justify-center">
                      <img
                        src={`/assets/banners/${item.key}.${item.ext}?v=5`}
                        alt={`${item.label} banner`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-[#24262B]">
                      <span className="text-xs font-medium text-[#F2F1ED] truncate">{item.label}</span>
                      <span className="text-[10px] font-mono text-[#666A73] truncate">{item.channel}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Organized Server Layout Blueprint */}
            <div className="lg:col-span-12 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-white">
                    Organized Server Layout Blueprint
                  </h3>
                  <p className="text-xs text-[#666A73] mt-0.5">
                    11 ordered categories · 30 text/forum channels, 4 live status counters &amp; 4 voice rooms · existing legacy names upgrade in place.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-[#D8D8D5]">
                  Role Order: Owner → Admin → Mod → VIP → Verified → Unverified
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {SERVER_LAYOUT_BLUEPRINT.filter((group) => {
                  if (rebuilderDraft.includeStatsChannels === false && group.category === '╭・📊・SERVER STATS') return false;
                  if (rebuilderDraft.includeCreationsCategory === false && group.category === '┃・🎨・CREATIONS') return false;
                  if (rebuilderDraft.includeYoutubeCategory === false && group.category === '┃・📺・YOUTUBE') return false;
                  if (rebuilderDraft.includeSupportCategory === false && (group.category === '┃・🎧・SUPPORT DESK' || group.category === '┃・🟢・OPEN TICKETS')) return false;
                  if (rebuilderDraft.includeVoiceChannels === false && group.category === '┃・🔊・VOICE LOUNGE') return false;
                  return true;
                }).map((group) => (
                  <div
                    key={group.category}
                    className="rounded-xl border border-[#24262B] bg-[#08090B] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#24262B]/80 pb-2">
                      <span className="text-[11px] font-semibold tracking-wide text-[#F2F1ED] truncate">
                        {group.category}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[#666A73]">
                        {group.access}
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {group.channels.map((ch) => (
                        <li
                          key={ch.name}
                          className="flex items-center justify-between gap-2 text-xs text-[#D8D8D5]"
                        >
                          <span className="truncate font-mono text-[11px]">
                            <span className="text-[#666A73] mr-1">{ch.isVoice ? '🔊' : '#'}</span>
                            <span className="text-[#E6E8ED]">{ch.name}</span>
                          </span>
                          {ch.tag && (
                            <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#A8ABB2]">
                              {ch.tag}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
        </div>
      )}

      {/* TAB: Prompt (Built-in Server Commands) */}
      {subTab === 'prompt' && (
        <FortressBotPromptPanel
          envValid={Boolean(snapshot?.env.valid)}
          onOpenEnv={() => setSubTab('env')}
          onChannelsMutated={() => {
            if (channels.length > 0) {
              void loadGuildChannels();
            }
          }}
        />
      )}

      {/* TAB 4: Connected Support & Game Requests Inbox */}
      {subTab === 'requests' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#666A73] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={reqSearch}
                  onChange={(e) => setReqSearch(e.target.value)}
                  placeholder="Search ticket, user, or game..."
                  className="h-9 rounded-xl bg-[#08090B] border border-[#24262B] pl-9 pr-3 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] w-60"
                />
              </div>

              <div className="w-44">
                <NaeroDropdown
                  value={reqCategoryFilter}
                  onChange={setReqCategoryFilter}
                  options={[
                    { value: 'all', label: 'All Categories' },
                    { value: 'game-request', label: 'Game Requests' },
                    { value: 'script-support', label: 'Script Support' },
                    { value: 'key-help', label: 'Key Help' },
                    { value: 'support', label: 'General Support' },
                  ]}
                />
              </div>

              <div className="w-40">
                <NaeroDropdown
                  value={reqStatusFilter}
                  onChange={setReqStatusFilter}
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'open', label: 'Open' },
                    { value: 'reviewing', label: 'Reviewing' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'resolved', label: 'Resolved' },
                    { value: 'closed', label: 'Closed' },
                  ]}
                />
              </div>
            </div>

            <Button variant="secondary" size="sm" loading={loadingRequests} onClick={() => void loadRequests(false)}>
              <RefreshCw className={cn('w-3.5 h-3.5', loadingRequests && 'animate-spin')} />
              <span>Refresh Inbox</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Ticket Queue */}
            <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#24262B] flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Submitted Tickets ({requests.length})</span>
                <span className="text-[#666A73]">Discord &amp; Telegram synced</span>
              </div>

              <div className="max-h-[540px] overflow-y-auto divide-y divide-[#24262B]/70">
                {requests.length === 0 ? (
                  <div className="py-12 px-6 text-center space-y-2">
                    <Inbox className="w-7 h-7 text-[#666A73] mx-auto" />
                    <p className="text-xs text-[#D8D8D5]">No requests match this filter.</p>
                    <p className="text-[11px] text-[#666A73]">
                      Users submitting forms in Discord (#support, #game-requests, #script-support, #key-help) or Telegram appear here automatically.
                    </p>
                  </div>
                ) : (
                  requests.map((item) => {
                    const active = selectedRequestId === item.id;
                    const isTelegram = item.extraMeta?.platform === 'telegram';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedRequestId(item.id)}
                        className={cn(
                          'w-full text-left px-4 py-3.5 space-y-1.5 transition-colors cursor-pointer',
                          active ? 'bg-[#24262B]/40' : 'hover:bg-[#24262B]/40'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 font-mono">
                            <span className="text-white font-semibold">{item.ticketCode}</span>
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[10px]',
                                isTelegram
                                  ? 'bg-[#A8ABB2]/15 text-[#A8ABB2]'
                                  : 'bg-[#A8ABB2]/15 text-[#A8ABB2]'
                              )}
                            >
                              {isTelegram ? 'Telegram' : 'Discord'}
                            </span>
                          </div>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10px] font-medium uppercase',
                              item.status === 'open'
                                ? 'bg-[#92949A]/20 text-[#92949A]'
                                : item.status === 'reviewing'
                                  ? 'bg-[#A8ABB2]/20 text-[#A8ABB2]'
                                  : item.status === 'approved' || item.status === 'resolved'
                                    ? 'bg-[#F2F1ED]/20 text-[#F2F1ED]'
                                    : 'bg-[#24262B] text-[#F2F1ED]'
                            )}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-white truncate">{item.subject}</p>
                        <div className="flex items-center justify-between text-[11px] text-[#666A73]">
                          <span className="truncate">{item.discordTag || item.discordUsername}</span>
                          <span className="shrink-0 tabular-nums">
                            {new Date(item.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Request Detail & Reply */}
            <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 flex flex-col justify-between space-y-4">
              {!selectedRequest ? (
                <div className="py-16 text-center text-xs text-[#666A73]">
                  Select a ticket from the left queue to inspect details and message the user directly.
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#24262B]">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-mono text-[#D8D8D5]">
                          <span>{selectedRequest.ticketCode}</span>
                          <span>·</span>
                          <span>{selectedRequest.category}</span>
                          <span>·</span>
                          <span>{selectedRequest.extraMeta?.platform === 'telegram' ? 'Telegram' : `#${selectedRequest.channelName || 'support'}`}</span>
                        </div>
                        <h4 className="font-display text-base font-semibold text-white mt-1">
                          {selectedRequest.subject}
                        </h4>
                        <p className="text-xs text-[#D8D8D5] mt-0.5">
                          From <strong className="text-[#F2F1ED]">{selectedRequest.discordTag}</strong> (ID:{' '}
                          <span className="font-mono">{selectedRequest.discordUserId}</span>)
                        </p>
                      </div>

                      <div className="w-40">
                        <NaeroDropdown
                          value={selectedRequest.status}
                          disabled={updatingStatus}
                          onChange={(val) =>
                            void handleUpdateRequestStatus(
                              selectedRequest.id,
                              val as SupportRequestRecord['status']
                            )
                          }
                          options={[
                            { value: 'open', label: 'Open' },
                            { value: 'reviewing', label: 'Reviewing' },
                            { value: 'approved', label: 'Approved' },
                            { value: 'resolved', label: 'Resolved' },
                            { value: 'closed', label: 'Closed' },
                          ]}
                        />
                      </div>
                    </div>

                    {/* Conversation Thread */}
                    <div className="max-h-[280px] overflow-y-auto space-y-2.5 pr-1">
                      {selectedRequest.messages.map((m) => (
                        <div
                          key={m.id}
                          className={cn(
                            'rounded-xl p-3 text-xs border space-y-1',
                            m.senderType === 'admin'
                              ? 'bg-[#24262B]/40 border-[#24262B] ml-6'
                              : 'bg-[#08090B] border-[#24262B] mr-6'
                          )}
                        >
                          <div className="flex items-center justify-between text-[11px] text-[#D8D8D5]">
                            <span className="font-medium text-white">
                              {m.senderName} {m.senderType === 'admin' ? '(Staff)' : ''}
                            </span>
                            <span className="font-mono text-[10px]">
                              {m.deliveredVia} · {new Date(m.createdAt).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="text-[#F2F1ED] whitespace-pre-wrap leading-relaxed">{m.content}</p>
                          {m.deliveryError && (
                            <p className="text-[11px] text-[#92949A]">Notice: {m.deliveryError}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Direct Staff Reply Box */}
                  <div className="pt-3 border-t border-[#24262B] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <NaeroDropdown
                        label="Status After Reply"
                        value={replyNextStatus}
                        onChange={(v) =>
                          setReplyNextStatus(v as 'reviewing' | 'approved' | 'resolved' | 'closed')
                        }
                        options={[
                          { value: 'reviewing', label: 'Mark Reviewing' },
                          { value: 'approved', label: 'Mark Approved' },
                          { value: 'resolved', label: 'Mark Resolved' },
                          { value: 'closed', label: 'Mark Closed' },
                        ]}
                      />
                      {selectedRequest.extraMeta?.platform !== 'telegram' && (
                        <label className="inline-flex items-center gap-2.5 text-xs text-[#F2F1ED] cursor-pointer pt-4">
                          <Switch checked={alsoNotifyChannel} onCheckedChange={setAlsoNotifyChannel} />
                          <span>Also notify source Discord channel</span>
                        </label>
                      )}
                    </div>

                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      rows={3}
                      placeholder={
                        selectedRequest.extraMeta?.platform === 'telegram'
                          ? 'Write a reply to DM directly to this Telegram user...'
                          : 'Write a reply to DM directly to this Discord user...'
                      }
                      className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-none"
                    />

                    <div className="flex justify-end">
                      <Button
                        variant="premium"
                        size="md"
                        loading={sendingReply}
                        loadingText="Sending Reply..."
                        onClick={() => void handleSendRequestReply()}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Direct Message</span>
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Post Message from Bot */}
      {subTab === 'message' && (
        <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5 max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">Post Message as Bot</h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Send plain announcements or formatted Naero embeds directly to any text channel.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={loadingChannels}
              disabled={!snapshot?.env.valid}
              onClick={() => void loadGuildChannels()}
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loadingChannels && 'animate-spin')} />
              <span>Reload Channels</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NaeroDropdown
              label="Target Discord Channel"
              searchable
              disabled={channels.length === 0}
              value={selectedChannelId}
              onChange={setSelectedChannelId}
              placeholder="No text channels loaded"
              options={channels.map((ch) => ({
                value: ch.id,
                label: `#${ch.name}`,
                description: ch.parentName || undefined,
              }))}
            />

            <div>
              <span className="block text-xs font-medium text-[#D8D8D5] mb-1.5">Message Format</span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#08090B] border border-[#24262B] h-10">
                <button
                  type="button"
                  onClick={() => setMsgMode('embed')}
                  className={cn(
                    'rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    msgMode === 'embed' ? 'bg-[#D8D8D5] text-[#08090B]' : 'text-[#D8D8D5] hover:text-white'
                  )}
                >
                  Formatted Embed
                </button>
                <button
                  type="button"
                  onClick={() => setMsgMode('plain')}
                  className={cn(
                    'rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    msgMode === 'plain' ? 'bg-[#D8D8D5] text-[#08090B]' : 'text-[#D8D8D5] hover:text-white'
                  )}
                >
                  Plain Text
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <Input
                label={msgMode === 'embed' ? 'Embed Title' : 'Bold Header (Optional)'}
                value={msgTitle}
                onChange={(e) => setMsgTitle(e.target.value)}
                placeholder="Naero Platform Update"
              />
            </div>

            {msgMode === 'embed' && (
              <div>
                <label className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
                  Embed Accent
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(msgAccent) ? msgAccent : '#5865F2'}
                    onChange={(e) => setMsgAccent(e.target.value.toUpperCase())}
                    className="h-10 w-12 rounded-xl bg-[#08090B] border border-[#24262B] p-1 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={msgAccent}
                    onChange={(e) => setMsgAccent(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[#08090B] border border-[#24262B] px-3 font-mono text-xs text-white focus:outline-none focus:border-[#666A73]"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="bot-msg-body" className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
              Message Body (Markdown supported)
            </label>
            <textarea
              id="bot-msg-body"
              value={msgContent}
              onChange={(e) => setMsgContent(e.target.value)}
              rows={5}
              placeholder="Write your announcement or message to post in Discord..."
              className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <label className="inline-flex items-center gap-2.5 text-xs text-[#F2F1ED] cursor-pointer">
              <Switch checked={msgPingEveryone} onCheckedChange={setMsgPingEveryone} />
              <span>Mention @everyone</span>
            </label>

            <div className="flex items-center gap-3">
              {lastSentUrl && (
                <a
                  href={lastSentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#F2F1ED] hover:text-[#F2F1ED]"
                >
                  <span>View in Discord</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <Button
                variant="premium"
                size="md"
                loading={sendingMsg}
                loadingText="Posting..."
                disabled={!selectedChannelId || !snapshot?.env.valid}
                onClick={() => void handleSendMessage()}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Message</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Profile, Gateway Status & Nitro Name Style */}
      {subTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Live Discord Profile Card Preview */}
          <div className="lg:col-span-5 rounded-2xl bg-[#141518]/95 border border-[#24262B] overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#24262B] flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">Live Discord Card Preview</h3>
              <Button
                variant="ghost"
                size="sm"
                loading={loadingProfile}
                disabled={!snapshot?.env.valid}
                onClick={() => void loadDiscordProfile()}
              >
                <RefreshCw className={cn('w-3.5 h-3.5', loadingProfile && 'animate-spin')} />
                <span>Sync</span>
              </Button>
            </div>

            {/* Banner Preview */}
            <div className="relative h-32 w-full bg-gradient-to-br from-[#141518] via-[#141518] to-[#08090B] border-b border-[#24262B] overflow-hidden">
              {clearBannerFlag ? (
                <div className="w-full h-full flex items-center justify-center text-xs text-[#666A73]">
                  No Banner
                </div>
              ) : bannerDataUri || bannerUrlInput || profile?.bannerUrl ? (
                <img
                  src={bannerDataUri || bannerUrlInput || profile?.bannerUrl || ''}
                  alt="Discord bot banner preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-r from-[#141518] via-[#141518] to-[#24262B]" />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141518]/80 via-transparent to-transparent"
              />
            </div>

            <div className="px-5 pb-5 -mt-9 relative z-10 space-y-4">
              {/* Overlapping Logo / Avatar + Presence Dot */}
              <div className="flex items-end justify-between gap-3">
                <div className="relative w-20 h-20 rounded-2xl bg-[#141518] border-4 border-[#24262B] overflow-hidden shadow-xl shrink-0 flex items-center justify-center">
                  {clearAvatarFlag || !(avatarDataUri || avatarUrlInput || profile?.avatarUrl) ? (
                    <Bot className="w-8 h-8 text-[#F2F1ED]" />
                  ) : (
                    <img
                      src={avatarDataUri || avatarUrlInput || profile?.avatarUrl || ''}
                      alt="Bot logo preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#F2F1ED] pb-1">
                  <span className={cn('w-2 h-2 rounded-full', statusDotClass)} aria-hidden="true" />
                  <span>{statusDisplayLabel}</span>
                </span>
              </div>

              {/* Stylized Name Preview (Nitro Display Name Styles) */}
              <div className="min-w-0">
                <p
                  className={cn(
                    'text-lg font-bold truncate',
                    nameStyle.fontId === 7 ? 'font-mono tracking-tight' : 'font-display'
                  )}
                  style={
                    nameStyle.effectId === 2
                      ? {
                          backgroundImage: `linear-gradient(90deg, ${primaryPreviewHex}, ${secondaryPreviewHex})`,
                          WebkitBackgroundClip: 'text',
                          color: 'transparent',
                        }
                      : nameStyle.effectId === 3
                        ? {
                            color: primaryPreviewHex,
                            textShadow: `0 0 12px ${secondaryPreviewHex}`,
                          }
                        : nameStyle.effectId === 4
                          ? {
                              color: primaryPreviewHex,
                              textShadow: `2px 2px 0 ${secondaryPreviewHex}`,
                            }
                          : nameStyle.effectId === 5
                            ? {
                                color: primaryPreviewHex,
                                textShadow: `0 3px 0 ${secondaryPreviewHex}`,
                              }
                            : { color: primaryPreviewHex }
                  }
                >
                  {stylizedPreviewName}
                </p>
                <p className="text-xs font-mono text-[#666A73] truncate">
                  {profile?.tag || '@Naero'} · {NITRO_FONTS.find((f) => f.id === nameStyle.fontId)?.name} ·{' '}
                  {NITRO_EFFECTS.find((ef) => ef.id === nameStyle.effectId)?.name}
                </p>
                {previewNameTruncated && (
                  <p className="text-[11px] text-[#92949A] mt-1">
                    Shortened to fit Discord&apos;s 32-unit nickname limit.
                  </p>
                )}
              </div>

              {presenceText.trim() && (
                <div className="pt-3 border-t border-[#24262B]">
                  <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-3.5 py-2.5 text-xs text-[#F2F1ED]">
                    {presenceText.trim()}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#24262B] space-y-1.5">
                <span className="text-[11px] font-medium text-[#666A73]">About Me Preview</span>
                <p className="text-xs text-[#F2F1ED] whitespace-pre-wrap leading-relaxed">
                  {profileBio.trim() || 'Official Naero automation, key delivery & Discord infrastructure.'}
                </p>
              </div>

              {lastSyncWarnings.length > 0 && (
                <div className="rounded-xl bg-[#92949A]/10 border border-[#92949A]/35 p-3 text-[11px] text-[#92949A] space-y-1">
                  {lastSyncWarnings.map((warn, idx) => (
                    <p key={idx}>• {warn}</p>
                  ))}
                </div>
              )}

              {lastSyncNotes.length > 0 && (
                <div className="rounded-xl bg-[#F2F1ED]/5 border border-[#B51F32]/30 p-3 text-[11px] text-[#D8D8D5] space-y-1">
                  {lastSyncNotes.map((note, idx) => (
                    <p key={idx}>• {note}</p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Status Picker, Nitro Name Style Studio, Avatar, Banner & Bio */}
          <div className="lg:col-span-7 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Gateway Status, Nitro Name Style &amp; Identity
              </h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                Choose bot status (Online / Idle / Do Not Disturb / Offline), customize Nitro name color, font, and effect, and edit avatar, banner, or bio.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Bot Username (2–32 chars)"
                value={profileUsername}
                onChange={(e) => {
                  profileDirtyRef.current = true;
                  setProfileUsername(e.target.value);
                }}
                placeholder="Naero"
              />

              <NaeroDropdown
                label="Bot Status"
                value={presenceStatus}
                onChange={(val) => {
                  presenceDirtyRef.current = true;
                  setPresenceStatus(val as 'online' | 'idle' | 'dnd' | 'invisible');
                }}
                options={[
                  { value: 'online', label: 'Online' },
                  { value: 'idle', label: 'Idle' },
                  { value: 'dnd', label: 'Do Not Disturb' },
                  { value: 'invisible', label: 'Offline / Invisible' },
                ]}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <Input
                  label="Optional Custom Status Text (Leave Blank for Status Dot Only)"
                  value={presenceText}
                  onChange={(e) => {
                    presenceDirtyRef.current = true;
                    setPresenceText(e.target.value);
                  }}
                  placeholder="Leave blank for clean Online/Idle/DND status without activity text"
                />
              </div>
              <Button
                variant="secondary"
                size="md"
                disabled={savingProfile}
                onClick={() => void handleClearStatusText()}
              >
                Clear Activity
              </Button>
            </div>

            {/* Display Name Style Studio */}
            <div className="pt-4 border-t border-[#24262B] space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold text-white">Display Name Color, Font &amp; Effect</h4>
                  <p className="text-[11px] text-[#666A73] mt-0.5">
                    Updates your bot&apos;s <code className="text-[#F2F1ED]">@Naero Bot Color</code> role (with gradient when supported by the server) and optional styled Unicode server nickname.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={savingStyleOnly}
                  loadingText="Applying..."
                  disabled={!snapshot?.env.valid || savingProfile}
                  onClick={() => void handleApplyNameStyle()}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Apply Name Style</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <NaeroDropdown
                  label="Font Style"
                  value={String(nameStyle.fontId)}
                  onChange={(v) => patchNameStyle((prev) => ({ ...prev, fontId: Number(v) }))}
                  options={NITRO_FONTS.map((f) => ({ value: String(f.id), label: f.name }))}
                />

                <NaeroDropdown
                  label="Display Effect"
                  value={String(nameStyle.effectId)}
                  onChange={(v) => patchNameStyle((prev) => ({ ...prev, effectId: Number(v) }))}
                  options={NITRO_EFFECTS.map((ef) => ({ value: String(ef.id), label: ef.name }))}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#D8D8D5] mb-1.5">Primary Hex Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={primaryPreviewHex}
                      onChange={(e) =>
                        patchNameStyle((prev) => ({
                          ...prev,
                          colors: [e.target.value.toUpperCase(), prev.colors[1] || '#5865F2'],
                        }))
                      }
                      className="h-9 w-11 rounded-xl bg-[#08090B] border border-[#24262B] p-1 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={nameStyle.colors[0] || '#FFFFFF'}
                      onChange={(e) =>
                        patchNameStyle((prev) => ({
                          ...prev,
                          colors: [e.target.value.toUpperCase(), prev.colors[1] || '#5865F2'],
                        }))
                      }
                      maxLength={7}
                      placeholder="#FFFFFF"
                      className="w-full h-9 rounded-xl bg-[#08090B] border border-[#24262B] px-3 font-mono text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
                    Secondary Hex Color (Gradient / Glow)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={secondaryPreviewHex}
                      onChange={(e) =>
                        patchNameStyle((prev) => ({
                          ...prev,
                          colors: [prev.colors[0] || '#FFFFFF', e.target.value.toUpperCase()],
                        }))
                      }
                      className="h-9 w-11 rounded-xl bg-[#08090B] border border-[#24262B] p-1 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={nameStyle.colors[1] || '#5865F2'}
                      onChange={(e) =>
                        patchNameStyle((prev) => ({
                          ...prev,
                          colors: [prev.colors[0] || '#FFFFFF', e.target.value.toUpperCase()],
                        }))
                      }
                      maxLength={7}
                      placeholder="#5865F2"
                      className="w-full h-9 rounded-xl bg-[#08090B] border border-[#24262B] px-3 font-mono text-xs text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[#666A73] mr-1">Quick Swatches:</span>
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() =>
                      patchNameStyle((prev) => ({
                        ...prev,
                        colors: [hex, prev.colors[1] || '#5865F2'],
                      }))
                    }
                    className="w-6 h-6 rounded-lg border border-[#24262B] cursor-pointer"
                    style={{ backgroundColor: hex }}
                    aria-label={`Set primary color ${hex}`}
                  />
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[#08090B] border border-[#24262B] p-3">
                <label className="flex items-center justify-between gap-2 text-xs text-[#F2F1ED] cursor-pointer">
                  <span>Sync Guild Role Color</span>
                  <Switch
                    checked={nameStyle.syncRoleColor}
                    onCheckedChange={(v) => patchNameStyle((prev) => ({ ...prev, syncRoleColor: v }))}
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-xs text-[#F2F1ED] cursor-pointer">
                  <span>Apply Unicode Font Nickname</span>
                  <Switch
                    checked={nameStyle.applyUnicodeFont}
                    onCheckedChange={(v) => patchNameStyle((prev) => ({ ...prev, applyUnicodeFont: v }))}
                  />
                </label>
              </div>
              {nameStyle.applyUnicodeFont && (
                <p className="text-[11px] text-[#666A73]">
                  Server nickname preview: <span className="text-white">{stylizedPreviewName}</span>{' '}
                  <span className="font-mono text-[#666A73]">({stylizedPreviewName.length}/32 units)</span>
                </p>
              )}
            </div>

            {/* Bot Avatar / Logo Editor */}
            <div className="pt-4 border-t border-[#24262B] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#D8D8D5]">Bot Avatar / Logo</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleAvatarFilePick}
                    className="hidden"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => avatarFileInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Logo</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAvatarDataUri(null);
                      setAvatarUrlInput('');
                      setClearAvatarFlag(true);
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </div>

              <Input
                label="Or Paste Bot Logo HTTPS URL"
                value={avatarUrlInput}
                onChange={(e) => {
                  setAvatarUrlInput(e.target.value);
                  setAvatarDataUri(null);
                  setClearAvatarFlag(false);
                }}
                placeholder="https://example.com/naero-logo.png"
              />
            </div>

            {/* Profile Banner Editor */}
            <div className="pt-4 border-t border-[#24262B] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#D8D8D5]">Profile Banner (up to 6 MB)</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={bannerFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleBannerFilePick}
                    className="hidden"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => bannerFileInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Banner</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setBannerDataUri(null);
                      setBannerUrlInput('');
                      setClearBannerFlag(true);
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </div>

              <Input
                label="Or Paste Profile Banner HTTPS URL"
                value={bannerUrlInput}
                onChange={(e) => {
                  setBannerUrlInput(e.target.value);
                  setBannerDataUri(null);
                  setClearBannerFlag(false);
                }}
                placeholder="https://example.com/naero-banner.png"
              />
            </div>

            {/* Bio */}
            <div className="pt-4 border-t border-[#24262B]">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="bot-bio-textarea" className="text-xs font-medium text-[#D8D8D5]">
                  Bot Bio (Discord Application About Me)
                </label>
                <span className="font-mono text-[11px] text-[#666A73] tabular-nums">
                  {profileBio.length}/400
                </span>
              </div>
              <textarea
                id="bot-bio-textarea"
                value={profileBio}
                onChange={(e) => {
                  profileDirtyRef.current = true;
                  setProfileBio(e.target.value.slice(0, 400));
                }}
                maxLength={400}
                rows={3}
                placeholder="Official Naero automation & licensing assistant..."
                className="w-full rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-white placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-none"
              />
            </div>

            <div className="flex justify-end pt-1">
              <Button
                variant="premium"
                size="md"
                loading={savingProfile}
                loadingText="Updating Discord..."
                disabled={!snapshot?.env.valid}
                onClick={() => void handleSaveProfile()}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Profile, Status &amp; Name Style</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Repo Source Explorer & ZIP */}
      {subTab === 'files' && (
        <div className="rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Repository Bot Files ({info?.fileCount ?? 0}) · {formatBytes(info?.totalBytes ?? 0)}
              </h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                All files live directly in <code className="text-[#D8D8D5]">naero-bot/</code> inside this repository. Edit inline or export <code className="text-[#D8D8D5]">naero-bot.zip</code>.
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
                <span>{includeEnvInZip ? 'Download ZIP + .env' : 'Download naero-bot.zip'}</span>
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
                  ? `Saved .env ready (${info?.savedEnvKeyCount ?? snapshot?.env.keyCount ?? 0} keys) — will be bundled into naero-bot/.env so it runs out of the box.`
                  : 'No saved .env found yet. Configure your token in Raw .env to include it in downloads.'}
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
                  placeholder="Filter bot files..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-[#666A73] focus:outline-none"
                />
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-[#24262B]/70">
                {filteredFiles.map((file) => {
                  const isSelected = selectedPath === file.path;
                  const displayPath = file.path.replace(/^naero-bot\//, '');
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
                    <span className="text-[11px] font-medium text-[#92949A] shrink-0">
                      · Unsaved
                    </span>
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
                aria-label="Bot file source editor"
                className="w-full h-[420px] p-4 bg-transparent font-mono text-xs leading-relaxed text-[#F2F1ED] resize-none focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
