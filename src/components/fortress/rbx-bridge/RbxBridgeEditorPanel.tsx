import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FlaskConical,
  FolderTree,
  Gamepad2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn, NAERO_TOKENS } from '../../../lib/designSystem';
import type { FortressSection } from '../../../types/naero';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { LuaCodeEditor } from '../LuaCodeEditor';
import {
  BRIDGE_PANEL_CLASS,
  BRIDGE_SURFACE_CLASS,
  type RbxBridgeSession,
  type RbxBridgeStatusDto,
} from './shared';

interface CatalogGame {
  id: string;
  title: string;
  placeId: number;
  universeId: number;
  iconUrl?: string;
}

interface UiLibraryOption {
  id: 'rayfield' | 'orion' | 'fluent' | 'windui' | 'naero_minimal';
  name: string;
  tagline: string;
  loadPattern: string;
}

interface HubFeature {
  id: string;
  name: string;
  category: string;
  description: string;
  controlType: 'toggle' | 'button' | 'slider';
  testCode: string;
  featureCode: string;
  testStatus: 'untested' | 'testing' | 'passed' | 'failed';
  testOutput: string | null;
  selected?: boolean;
}

interface ExploredStructure {
  gameName?: string;
  placeId?: number;
  executor?: string;
  playerCount?: number;
  nodeCount?: number;
  remotes?: Array<{ name: string; class: string; path: string }>;
  tools?: Array<{ name: string; path: string }>;
  teams?: string[];
  services?: Record<string, unknown>;
}

const DEFAULT_EDITOR_CODE = `-- Naero Roblox Script Hub Editor
-- 1. Pick a target game & verify your executor session is inside it.
-- 2. Explore the live game structure and analyze with OpenAI.
-- 3. Test every proposed feature in your executor.
-- 4. Choose a UI library and generate your full .luau script hub.

local Players = game:GetService("Players")
local localPlayer = Players.LocalPlayer
print("[Naero] Ready for " .. (localPlayer and localPlayer.Name or "Roblox client"))
`;

type EditorStep = 'pick' | 'verify' | 'explore' | 'build';

export function RbxBridgeEditorPanel({
  onNavigateSection,
}: {
  onNavigateSection: (section: FortressSection) => void;
}) {
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  // Live bridge & AI status
  const [bridgeStatus, setBridgeStatus] = useState<RbxBridgeStatusDto | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    aiConfigured: boolean;
    provider: string | null;
    model: string | null;
    uiLibraries: UiLibraryOption[];
  }>({ aiConfigured: false, provider: null, model: null, uiLibraries: [] });

  // Step 1: Game Picker
  const [step, setStep] = useState<EditorStep>('pick');
  const [games, setGames] = useState<CatalogGame[]>([]);
  const [gameSearch, setGameSearch] = useState('');
  const [selectedGame, setSelectedGame] = useState<{ title: string; placeId: number | null; iconUrl?: string } | null>(null);
  const [customGameName, setCustomGameName] = useState('');
  const [customPlaceId, setCustomPlaceId] = useState('');

  // Step 2: Verification
  const [verifying, setVerifying] = useState(false);
  const [verifiedSession, setVerifiedSession] = useState<RbxBridgeSession | null>(null);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  // Step 3: Explore & OpenAI Analysis
  const [exploring, setExploring] = useState(false);
  const [structure, setStructure] = useState<ExploredStructure | null>(null);
  const [userGoal, setUserGoal] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisSummary, setAnalysisSummary] = useState<string | null>(null);
  const [analysisHighlights, setAnalysisHighlights] = useState<string[]>([]);
  const [features, setFeatures] = useState<HubFeature[]>([]);
  const [testingAll, setTestingAll] = useState(false);

  // Step 4: UI Library + Code Editor + Export
  const [selectedUiLib, setSelectedUiLib] = useState<string>('rayfield');
  const [hubTitle, setHubTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [runningEditor, setRunningEditor] = useState(false);
  const [runOutput, setRunOutput] = useState<{ ok: boolean; text: string } | null>(null);
  const [editorCode, setEditorCode] = useState(DEFAULT_EDITOR_CODE);
  const [filename, setFilename] = useState('naero-script-hub.luau');
  const [attachedFile, setAttachedFile] = useState<{ name: string; sizeBytes: number; code: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshBridge = useCallback(async () => {
    const [statusRes, aiRes] = await Promise.all([
      apiFetch<RbxBridgeStatusDto>('/api/fortress/rbx-bridge/status'),
      apiFetch<{
        aiConfigured: boolean;
        provider: string | null;
        model: string | null;
        uiLibraries: UiLibraryOption[];
      }>('/api/fortress/rbx-bridge/editor/status'),
    ]);
    if (statusRes.ok) setBridgeStatus(statusRes.data);
    if (aiRes.ok) setAiStatus(aiRes.data);
  }, []);

  useEffect(() => {
    void refreshBridge();
    void apiFetch<{ games?: CatalogGame[] }>('/api/roblox/games').then((res) => {
      if (res.ok && Array.isArray(res.data?.games)) {
        setGames(res.data.games);
      }
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshBridge();
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [refreshBridge]);

  const filteredGames = useMemo(() => {
    const q = gameSearch.trim().toLowerCase();
    if (!q) return games;
    return games.filter(
      (g) => g.title.toLowerCase().includes(q) || String(g.placeId).includes(q)
    );
  }, [games, gameSearch]);

  const handleChooseGame = (game: { title: string; placeId: number | null; iconUrl?: string }) => {
    setSelectedGame(game);
    setHubTitle(`Naero · ${game.title}`);
    setVerifiedSession(null);
    setVerifyMessage(null);
    setStep('verify');
  };

  const handleUseCustomGame = () => {
    const parsedId = Number(customPlaceId.trim());
    const name = customGameName.trim();
    if (!name && (!Number.isFinite(parsedId) || parsedId <= 0)) {
      toast({ type: 'error', title: 'Enter a game name or Place ID' });
      return;
    }
    handleChooseGame({
      title: name || `Place ${parsedId}`,
      placeId: Number.isFinite(parsedId) && parsedId > 0 ? Math.floor(parsedId) : null,
    });
  };

  const handleVerifyInGame = useCallback(async (silent = false) => {
    if (!selectedGame) return;
    if (!silent) setVerifying(true);
    const res = await apiFetch<{
      verified: boolean;
      message: string;
      session: RbxBridgeSession | null;
      error?: string;
    }>('/api/fortress/rbx-bridge/editor/verify-session', {
      method: 'POST',
      body: JSON.stringify({
        placeId: selectedGame.placeId,
        gameName: selectedGame.title,
      }),
    });
    if (res.ok) {
      setVerifyMessage(res.data.message);
      if (res.data.verified && res.data.session) {
        setVerifiedSession(res.data.session);
        if (!silent) {
          toast({
            type: 'success',
            title: 'Verified in game',
            description: `${res.data.session.gameName || selectedGame.title} via ${res.data.session.executorName || 'executor'}`,
          });
        }
      } else {
        setVerifiedSession(null);
        if (!silent) {
          toast({ type: 'info', title: 'Not verified yet', description: res.data.message });
        }
      }
    } else if (!silent) {
      toast({ type: 'error', title: 'Verification failed', description: res.data?.error });
    }
    setVerifying(false);
  }, [selectedGame, toast]);

  // Auto-check while waiting on the Verify step
  useEffect(() => {
    if (step !== 'verify' || !selectedGame || verifiedSession) return;
    const t = window.setInterval(() => {
      void handleVerifyInGame(true);
    }, 5000);
    return () => window.clearInterval(t);
  }, [step, selectedGame, verifiedSession, handleVerifyInGame]);

  const handleExploreGame = async () => {
    setExploring(true);
    const res = await apiFetch<{ ok: boolean; structure?: ExploredStructure; error?: string }>(
      '/api/fortress/rbx-bridge/editor/explore',
      {
        method: 'POST',
        body: JSON.stringify({
          sessionId: verifiedSession?.id || bridgeStatus?.activeSession?.id,
          maxDepth: 3,
          maxNodes: 180,
        }),
      }
    );
    if (res.ok && res.data.structure) {
      setStructure(res.data.structure);
      toast({
        type: 'success',
        title: 'Game structure scanned',
        description: `Captured ${res.data.structure.nodeCount ?? 0} nodes, ${res.data.structure.remotes?.length ?? 0} remotes.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Explore failed',
        description: res.data?.error || 'Ensure your Roblox client is connected with the latest loader.',
      });
    }
    setExploring(false);
  };

  const handleAnalyzeWithAi = async () => {
    if (!structure) {
      toast({ type: 'info', title: 'Explore the game first' });
      return;
    }
    setAnalyzing(true);
    const res = await apiFetch<{
      ok: boolean;
      summary?: string;
      highlights?: string[];
      features?: HubFeature[];
      error?: string;
    }>('/api/fortress/rbx-bridge/editor/analyze', {
      method: 'POST',
      body: JSON.stringify({
        gameName: structure.gameName || selectedGame?.title || 'Roblox Game',
        goal: userGoal,
        structure,
      }),
    });
    if (res.ok && Array.isArray(res.data.features)) {
      setAnalysisSummary(res.data.summary || null);
      setAnalysisHighlights(res.data.highlights || []);
      setFeatures(res.data.features.map((f) => ({ ...f, selected: true })));
      toast({
        type: 'success',
        title: 'AI analysis complete',
        description: `Proposed ${res.data.features.length} testable features.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'AI analysis failed',
        description: res.data?.error || 'Check OPENAI_API_KEY configuration on the server.',
      });
    }
    setAnalyzing(false);
  };

  const testSingleFeature = async (feat: HubFeature): Promise<HubFeature> => {
    setFeatures((prev) =>
      prev.map((f) => (f.id === feat.id ? { ...f, testStatus: 'testing', testOutput: null } : f))
    );
    const res = await apiFetch<{
      ok: boolean;
      passed?: boolean;
      output?: string | null;
      error?: string | null;
    }>('/api/fortress/rbx-bridge/editor/test-feature', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: verifiedSession?.id || bridgeStatus?.activeSession?.id,
        code: feat.testCode || `return "Service check OK for ${feat.name}"`,
      }),
    });
    const passed = Boolean(res.ok && res.data.passed);
    const msg = passed
      ? res.data.output || 'Passed'
      : res.data?.error || 'Failed to execute on client';
    const updated: HubFeature = {
      ...feat,
      testStatus: passed ? 'passed' : 'failed',
      testOutput: msg,
    };
    setFeatures((prev) => prev.map((f) => (f.id === feat.id ? updated : f)));
    return updated;
  };

  const handleTestAllFeatures = async () => {
    if (features.length === 0) return;
    setTestingAll(true);
    let passCount = 0;
    for (const f of features) {
      const done = await testSingleFeature(f);
      if (done.testStatus === 'passed') passCount += 1;
    }
    setTestingAll(false);
    toast({
      type: passCount > 0 ? 'success' : 'warning',
      title: `Feature tests complete`,
      description: `${passCount}/${features.length} passed inside your executor.`,
    });
  };

  const handleGenerateHub = async () => {
    const chosen = features.filter((f) => f.selected !== false);
    if (chosen.length === 0) {
      toast({ type: 'error', title: 'Select at least one feature' });
      return;
    }
    setGenerating(true);
    const res = await apiFetch<{
      ok: boolean;
      code?: string;
      filename?: string;
      error?: string;
    }>('/api/fortress/rbx-bridge/editor/generate', {
      method: 'POST',
      body: JSON.stringify({
        gameName: structure?.gameName || selectedGame?.title || 'Roblox Game',
        placeId: structure?.placeId || selectedGame?.placeId || null,
        hubTitle: hubTitle || undefined,
        uiLibrary: selectedUiLib,
        structure,
        features: chosen,
      }),
    });
    if (res.ok && res.data.code) {
      setEditorCode(res.data.code);
      if (res.data.filename) setFilename(res.data.filename);
      setStep('build');
      toast({
        type: 'success',
        title: 'Script hub generated',
        description: `Loaded ${res.data.filename || 'script'} into the editor.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Generation failed',
        description: res.data?.error || 'Could not generate script hub.',
      });
    }
    setGenerating(false);
  };

  const MAX_SCRIPT_BYTES = 20 * 1024 * 1024;
  const INLINE_EDITOR_MAX_BYTES = 1 * 1024 * 1024;

  const formatBytes = (bytes: number) => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
  };

  const handleLoadScriptFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_SCRIPT_BYTES) {
      toast({
        type: 'error',
        title: 'File exceeds 20 MB limit',
        description: `${file.name} is ${formatBytes(file.size)}. Maximum supported script size is 20 MB.`,
      });
      return;
    }
    try {
      const text = await file.text();
      setFilename(file.name);
      setRunOutput(null);
      if (file.size > INLINE_EDITOR_MAX_BYTES) {
        setAttachedFile({ name: file.name, sizeBytes: file.size, code: text });
        toast({
          type: 'success',
          title: 'Large script file loaded',
          description: `${file.name} (${formatBytes(file.size)}) is ready to run directly.`,
        });
      } else {
        setAttachedFile(null);
        setEditorCode(text);
        toast({
          type: 'success',
          title: 'Script loaded into editor',
          description: `${file.name} (${formatBytes(file.size)})`,
        });
      }
    } catch {
      toast({ type: 'error', title: 'Could not read script file' });
    }
  };

  const handleRunEditorScript = async () => {
    const activeCode = attachedFile ? attachedFile.code : editorCode;
    if (!activeCode.trim()) {
      toast({ type: 'warning', title: 'Script code is empty' });
      return;
    }
    setRunningEditor(true);
    setRunOutput(null);
    const res = await apiFetch<{
      ok: boolean;
      ran?: boolean;
      output?: string | null;
      error?: string | null;
    }>('/api/fortress/rbx-bridge/editor/run-script', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: verifiedSession?.id || bridgeStatus?.activeSession?.id,
        code: activeCode,
      }),
    });
    if (res.ok && res.data.ran) {
      setRunOutput({ ok: true, text: res.data.output || 'Executed successfully.' });
      toast({ type: 'success', title: 'Script ran in executor' });
    } else {
      const errMsg = res.data?.error || 'Failed to execute script.';
      setRunOutput({ ok: false, text: errMsg });
      toast({ type: 'error', title: 'Execution error', description: errMsg });
    }
    setRunningEditor(false);
  };

  const handleDownloadFile = () => {
    const activeCode = attachedFile ? attachedFile.code : editorCode;
    const blob = new Blob([activeCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.lua') || filename.endsWith('.luau') ? filename : `${filename}.luau`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({ type: 'success', title: 'Script file downloaded', description: a.download });
  };

  const liveSession = verifiedSession || bridgeStatus?.activeSession || null;
  const passedCount = features.filter((f) => f.testStatus === 'passed').length;

  return (
    <div className="space-y-6">
      {/* Header + Live Executor / Game Banner */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-[#747A87]">
            Integrations · Roblox Editor
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F2F1ED]">
            Script Hub Studio
          </h1>
        </div>

        <div className={cn(BRIDGE_SURFACE_CLASS, 'px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono')}>
          <span className="flex items-center gap-2">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                liveSession ? 'bg-emerald-400' : 'bg-[#747A87]'
              )}
              aria-hidden="true"
            />
            <span className={liveSession ? 'text-emerald-300' : 'text-[#A3ABB8]'}>
              {liveSession ? 'CONNECTED' : 'NO CLIENT'}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-[#A3ABB8]">
            <Cpu className="w-3.5 h-3.5 text-[#747A87]" />
            <span>Executor:</span>
            <span className="text-[#F2F1ED]">{liveSession?.executorName || '—'}</span>
          </span>
          <span className="flex items-center gap-1.5 text-[#A3ABB8]">
            <Gamepad2 className="w-3.5 h-3.5 text-[#747A87]" />
            <span>Game:</span>
            <span className="text-[#F2F1ED] max-w-[180px] truncate">
              {liveSession?.gameName || (liveSession?.placeId ? `Place ${liveSession.placeId}` : '—')}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void refreshBridge()}
            aria-label="Refresh connection"
            className="text-[#747A87] hover:text-[#F2F1ED] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Stepper */}
      <div className={cn(BRIDGE_PANEL_CLASS, 'p-2 flex flex-wrap gap-1.5')}>
        {[
          { id: 'pick' as EditorStep, label: '1. Pick Game' },
          { id: 'verify' as EditorStep, label: '2. Enter & Verify' },
          { id: 'explore' as EditorStep, label: '3. Explore & Test Features' },
          { id: 'build' as EditorStep, label: '4. Script Hub Editor' },
        ].map((item) => {
          const active = step === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setStep(item.id)}
              className={cn(
                'px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                active
                  ? 'bg-[#36383F] text-[#F2F1ED] border border-[#5F6675]/60'
                  : 'text-[#747A87] hover:text-[#F2F1ED]'
              )}
            >
              {item.label}
            </button>
          );
        })}

        <div className="ml-auto px-3 py-2 text-[11px] font-mono text-[#747A87] hidden md:flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          <span>
            {aiStatus.aiConfigured
              ? `${aiStatus.provider?.toUpperCase()} · ${aiStatus.model}`
              : 'Set OPENAI_API_KEY on server'}
          </span>
        </div>
      </div>

      {/* STEP 1: Pick Game */}
      {step === 'pick' && (
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
          className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-5')}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#F2F1ED]">Choose a Roblox Game</h2>
              <p className="mt-0.5 text-xs text-[#747A87]">
                Pick a game from the catalog or enter any Place ID. Next, we&rsquo;ll ask you to join it and verify you&rsquo;re inside.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-[#747A87] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={gameSearch}
                onChange={(e) => setGameSearch(e.target.value)}
                placeholder="Search games or Place ID..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-xs text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredGames.slice(0, 12).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => handleChooseGame({ title: g.title, placeId: g.placeId, iconUrl: g.iconUrl })}
                className={cn(
                  BRIDGE_SURFACE_CLASS,
                  'p-3 text-left flex items-center gap-3 hover:border-[#747A87] transition-colors cursor-pointer'
                )}
              >
                {g.iconUrl ? (
                  <img
                    src={g.iconUrl}
                    alt={g.title}
                    className="h-11 w-11 rounded-lg object-cover shrink-0 border border-[#41474C]/50"
                  />
                ) : (
                  <div className="h-11 w-11 rounded-lg bg-[#2C2F35] flex items-center justify-center shrink-0">
                    <Gamepad2 className="w-5 h-5 text-[#747A87]" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F2F1ED] truncate">{g.title}</p>
                  <p className="text-[11px] font-mono text-[#747A87] tabular-nums">{g.placeId}</p>
                </div>
              </button>
            ))}
          </div>

          <div className="pt-4 border-t border-[#41474C]/45 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="text"
              value={customGameName}
              onChange={(e) => setCustomGameName(e.target.value)}
              placeholder="Custom game name (optional)"
              className="flex-1 h-10 px-3.5 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-sm text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
            />
            <input
              type="text"
              value={customPlaceId}
              onChange={(e) => setCustomPlaceId(e.target.value)}
              placeholder="Roblox Place ID (e.g. 2753915549)"
              className="sm:w-64 h-10 px-3.5 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-sm font-mono text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
            />
            <Button variant="primary" size="sm" onClick={handleUseCustomGame} className="whitespace-nowrap h-10">
              Continue
            </Button>
          </div>
        </motion.section>
      )}

      {/* STEP 2: Enter Game & Verify */}
      {step === 'verify' && (
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
          className={cn(BRIDGE_PANEL_CLASS, 'p-6 sm:p-8 space-y-6')}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-mono uppercase tracking-[0.14em] text-[#747A87]">Target game selected</p>
              <h2 className="text-xl font-semibold text-[#F2F1ED]">
                Please enter <span className="text-emerald-300">{selectedGame?.title || 'your Roblox game'}</span>
                {selectedGame?.placeId ? (
                  <span className="ml-2 text-xs font-mono text-[#747A87]">({selectedGame.placeId})</span>
                ) : null}
              </h2>
              <p className="text-sm text-[#A3ABB8]">
                Join the game in Roblox, execute your RBX Bridge <code className="font-mono text-[#F2F1ED]">loadstring</code>, and we&rsquo;ll automatically verify you&rsquo;re inside.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setStep('pick')} className="whitespace-nowrap self-start">
              Change game
            </Button>
          </div>

          <div
            className={cn(
              BRIDGE_SURFACE_CLASS,
              'p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4',
              verifiedSession && 'border-emerald-500/40 bg-emerald-500/8'
            )}
          >
            <div className="flex items-start gap-3">
              {verifiedSession ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
              ) : (
                <Loader2 className="w-5 h-5 text-[#A3ABB8] animate-spin shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F2F1ED]">
                  {verifiedSession ? 'Verified in game' : 'Waiting for Roblox session verification...'}
                </p>
                <p className="text-xs text-[#A3ABB8]">
                  {verifyMessage || 'Checking every 5 seconds for a matching RBX Bridge session.'}
                </p>
                {verifiedSession && (
                  <p className="text-xs font-mono text-emerald-200">
                    Executor: {verifiedSession.executorName || 'Unknown'} · Game: {verifiedSession.gameName || `Place ${verifiedSession.placeId}`} · User: {verifiedSession.robloxUsername || 'Unknown'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="secondary" size="sm" loading={verifying} onClick={() => void handleVerifyInGame(false)}>
                Verify now
              </Button>
              {!liveSession && (
                <Button variant="ghost" size="sm" onClick={() => onNavigateSection('rbx-bridge')}>
                  Get loadstring
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={!verifiedSession}
                onClick={() => setStep('explore')}
              >
                Start Exploring
              </Button>
            </div>
          </div>
        </motion.section>
      )}

      {/* STEP 3: Explore Game Structure & Test AI Features */}
      {step === 'explore' && (
        <motion.div
          initial={shouldReduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
          className="space-y-6"
        >
          <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-4')}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[#F2F1ED] flex items-center gap-2">
                  <FolderTree className="w-4 h-4 text-[#A3ABB8]" />
                  <span>Explore Game Structure</span>
                </h2>
                <p className="mt-0.5 text-xs text-[#747A87]">
                  Scans Workspace, ReplicatedStorage, StarterGui, StarterPack, Teams, Lighting, and remotes from your connected client.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                loading={exploring}
                onClick={() => void handleExploreGame()}
                disabled={!liveSession}
                className="whitespace-nowrap"
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>{structure ? 'Re-scan game' : 'Scan game structure'}</span>
              </Button>
            </div>

            {structure && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className={cn(BRIDGE_SURFACE_CLASS, 'p-3')}>
                  <span className="text-[#747A87] block">Game</span>
                  <span className="text-[#F2F1ED] truncate block mt-0.5">{structure.gameName || '—'}</span>
                </div>
                <div className={cn(BRIDGE_SURFACE_CLASS, 'p-3')}>
                  <span className="text-[#747A87] block">Nodes scanned</span>
                  <span className="text-[#F2F1ED] mt-0.5 block">{structure.nodeCount ?? 0}</span>
                </div>
                <div className={cn(BRIDGE_SURFACE_CLASS, 'p-3')}>
                  <span className="text-[#747A87] block">Remotes found</span>
                  <span className="text-[#F2F1ED] mt-0.5 block">{structure.remotes?.length ?? 0}</span>
                </div>
                <div className={cn(BRIDGE_SURFACE_CLASS, 'p-3')}>
                  <span className="text-[#747A87] block">Tools found</span>
                  <span className="text-[#F2F1ED] mt-0.5 block">{structure.tools?.length ?? 0}</span>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <input
                type="text"
                value={userGoal}
                onChange={(e) => setUserGoal(e.target.value)}
                placeholder="Optional: describe features you want (e.g. player ESP, walkspeed, team tracker, notifications)"
                className="flex-1 h-10 px-3.5 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-sm text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
              />
              <Button
                variant="secondary"
                size="sm"
                loading={analyzing}
                disabled={!structure || !aiStatus.aiConfigured}
                onClick={() => void handleAnalyzeWithAi()}
                className="whitespace-nowrap h-10"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Analyze with OpenAI</span>
              </Button>
            </div>
            {!aiStatus.aiConfigured && (
              <p className="text-xs text-amber-300">
                Set <code className="font-mono">OPENAI_API_KEY</code> (or <code className="font-mono">OPENROUTER_API_KEY</code>) in your server environment variables to enable AI game analysis and script hub generation.
              </p>
            )}
          </section>

          {analysisSummary && (
            <section className={cn(BRIDGE_PANEL_CLASS, 'p-6 space-y-5')}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#41474C]/45">
                <div>
                  <h3 className="text-base font-semibold text-[#F2F1ED]">Proposed Script Hub Features</h3>
                  <p className="mt-1 text-xs text-[#A3ABB8] leading-relaxed">{analysisSummary}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={testingAll}
                    disabled={features.length === 0 || !liveSession}
                    onClick={() => void handleTestAllFeatures()}
                    className="whitespace-nowrap"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Test all ({passedCount}/{features.length})</span>
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={generating}
                    disabled={features.length === 0 || !aiStatus.aiConfigured}
                    onClick={() => void handleGenerateHub()}
                    className="whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Build Script Hub</span>
                  </Button>
                </div>
              </div>

              {analysisHighlights.length > 0 && (
                <ul className="flex flex-wrap gap-2 text-xs text-[#A3ABB8]">
                  {analysisHighlights.map((h) => (
                    <li key={h} className="px-2.5 py-1 rounded-md bg-[#212224] border border-[#41474C]/50">
                      {h}
                    </li>
                  ))}
                </ul>
              )}

              {/* Feature cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {features.map((feat) => (
                  <div key={feat.id} className={cn(BRIDGE_SURFACE_CLASS, 'p-4 space-y-3')}>
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={feat.selected !== false}
                          onChange={(e) =>
                            setFeatures((prev) =>
                              prev.map((f) => (f.id === feat.id ? { ...f, selected: e.target.checked } : f))
                            )
                          }
                          className="mt-1 accent-[#A3ABB8]"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F2F1ED] truncate">{feat.name}</p>
                          <p className="text-[11px] font-mono text-[#747A87]">
                            {feat.category} · {feat.controlType}
                          </p>
                        </div>
                      </label>

                      <Button
                        variant="ghost"
                        size="sm"
                        loading={feat.testStatus === 'testing'}
                        disabled={!liveSession}
                        onClick={() => void testSingleFeature(feat)}
                        className="whitespace-nowrap shrink-0"
                      >
                        <FlaskConical className="w-3.5 h-3.5" />
                        <span>Test</span>
                      </Button>
                    </div>

                    <p className="text-xs text-[#A3ABB8] leading-relaxed">{feat.description}</p>

                    {feat.testStatus !== 'untested' && feat.testStatus !== 'testing' && (
                      <div
                        className={cn(
                          'flex items-start gap-2 text-xs font-mono rounded-lg px-3 py-2 border',
                          feat.testStatus === 'passed'
                            ? 'bg-emerald-500/8 border-emerald-500/30 text-emerald-200'
                            : 'bg-rose-500/8 border-rose-500/30 text-rose-200'
                        )}
                      >
                        {feat.testStatus === 'passed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        )}
                        <span className="break-all">
                          {feat.testStatus === 'passed' ? 'Working: ' : 'Failed: '}
                          {feat.testOutput}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* UI Library Selector */}
              <div className="pt-4 border-t border-[#41474C]/45 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#F2F1ED]">Choose UI Library</p>
                  <input
                    type="text"
                    value={hubTitle}
                    onChange={(e) => setHubTitle(e.target.value)}
                    placeholder="Hub window title"
                    className="sm:w-64 h-9 px-3 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-xs text-[#F2F1ED] placeholder:text-[#747A87] focus:outline-none focus:border-[#A3ABB8]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {aiStatus.uiLibraries.map((lib) => {
                    const active = selectedUiLib === lib.id;
                    return (
                      <button
                        key={lib.id}
                        type="button"
                        onClick={() => setSelectedUiLib(lib.id)}
                        className={cn(
                          'p-3 rounded-xl border text-left transition-colors cursor-pointer',
                          active
                            ? 'bg-[#2C2F35] border-[#A3ABB8] text-[#F2F1ED]'
                            : 'bg-[#212224]/70 border-[#484A51]/50 text-[#A3ABB8] hover:border-[#747A87]'
                        )}
                      >
                        <p className="text-xs font-semibold text-[#F2F1ED]">{lib.name}</p>
                        <p className="mt-1 text-[11px] text-[#747A87] leading-snug">{lib.tagline}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </motion.div>
      )}

      {/* STEP 4: Full Luau Code Editor + Run + Download File */}
      {step === 'build' && (
        <motion.section
          initial={shouldReduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
          className="space-y-4"
        >
          <div className={cn(BRIDGE_PANEL_CLASS, 'p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3')}>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#484A51]/70 bg-[#212224]/70 text-xs font-mono text-[#F2F1ED] focus:outline-none focus:border-[#A3ABB8]"
              />
              {features.length > 0 && (
                <span className="text-xs text-[#747A87] font-mono">
                  {passedCount}/{features.length} tested working
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".lua,.luau,.txt,text/plain"
                className="hidden"
                onChange={(e) => void handleLoadScriptFile(e)}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Load File (20 MB)</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={runningEditor}
                disabled={!liveSession}
                onClick={() => void handleRunEditorScript()}
              >
                <Play className="w-3.5 h-3.5" />
                <span>{attachedFile ? 'Run File' : 'Run in Executor'}</span>
              </Button>
              <Button variant="primary" size="sm" onClick={handleDownloadFile}>
                <Download className="w-3.5 h-3.5" />
                <span>Download Script</span>
              </Button>
            </div>
          </div>

          {attachedFile && (
            <div className="rounded-xl border border-[#484A51]/70 bg-[#141518] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileCode2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-mono text-[#F2F1ED] truncate">{attachedFile.name}</div>
                  <div className="text-[11px] text-[#747A87]">
                    {formatBytes(attachedFile.sizeBytes)} loaded directly for execution (preview skipped to keep the editor responsive)
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                aria-label="Clear loaded file"
                className="h-7 w-7 rounded-md border border-[#34363C] text-[#92949A] hover:text-[#F2F1ED] inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {runOutput && (
            <div
              className={cn(
                'rounded-xl border px-4 py-3 text-xs font-mono',
                runOutput.ok
                  ? 'border-emerald-500/35 bg-emerald-500/8 text-emerald-200'
                  : 'border-rose-500/35 bg-rose-500/8 text-rose-200'
              )}
            >
              {runOutput.text}
            </div>
          )}

          <LuaCodeEditor
            value={editorCode}
            onChange={(next) => {
              if (attachedFile) setAttachedFile(null);
              setEditorCode(next);
            }}
            filename={filename}
            heightClass="h-[540px]"
            showOutlineDefault
            onCopySuccess={() => toast({ type: 'copied', title: 'Script copied' })}
          />
        </motion.section>
      )}
    </div>
  );
}
