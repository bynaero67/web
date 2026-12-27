import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderSearch,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { cn } from '../../../lib/designSystem';
import type { FortressSection } from '../../../types/naero';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { NaeroToggle } from '../../toggles';
import { McpBlobBot, type BlobBotMood } from './McpBlobBot';
import {
  getStateVisual,
  type RbxBridgeStatusDto,
} from './shared';

interface LoaderMetaResponse {
  origin: string;
  mcpUrl: string;
  loaderUrl: string;
  loadstring: string;
  lua: string;
}

interface StudioTestResult {
  attempted: boolean;
  passed: boolean;
  status: 'completed' | 'failed' | 'timeout' | 'skipped';
  output: string | null;
  error: string | null;
  durationMs: number | null;
}

interface StudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  planTitle?: string;
  doneItems?: string[];
  code?: string | null;
  testCode?: string | null;
  notes?: string[];
  testResult?: StudioTestResult;
  createdAt: string;
}

interface TestLogEntry {
  id: string;
  title: string;
  passed: boolean;
  status: 'completed' | 'failed' | 'timeout' | 'skipped';
  output: string | null;
  error: string | null;
  durationMs: number | null;
  code: string | null;
  timestamp: string;
}

interface UiLibraryOption {
  id: string;
  name: string;
}

const DEFAULT_UI_LIBS: UiLibraryOption[] = [
  { id: 'naero_minimal', name: 'Naero Minimal' },
  { id: 'rayfield', name: 'Rayfield' },
  { id: 'orion', name: 'Orion' },
  { id: 'fluent', name: 'Fluent' },
  { id: 'windui', name: 'WindUI' },
];

const STARTER_PROMPTS = [
  'Build a compact top-right FPS & ping HUD in Luau',
  'Create a workspace explorer utility that lists services & remotes',
  'Make a sleek Naero dark settings menu with lighting & FOV controls',
  'Write a safe diagnostic script checking character & humanoid state',
];

const MOOD_STATUS_LABEL: Record<BlobBotMood, string> = {
  idle: 'Ready to build & test',
  thinking: 'Thinking through your request...',
  building: 'Writing Luau script...',
  testing: 'Running smoke test on RBX Bridge...',
  success: 'Build & test passed',
  error: 'Test issue detected — ready to fix',
};

interface RbxBridgeMcpStudioPanelProps {
  onNavigateSection: (section: FortressSection) => void;
}

export function RbxBridgeMcpStudioPanel({
  onNavigateSection,
}: RbxBridgeMcpStudioPanelProps) {
  const { toast } = useToast();
  const shouldReduce = useReducedMotion();

  const [status, setStatus] = useState<RbxBridgeStatusDto | null>(null);
  const [loader, setLoader] = useState<LoaderMetaResponse | null>(null);
  const [aiReady, setAiReady] = useState<boolean>(false);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [uiLibraries, setUiLibraries] = useState<UiLibraryOption[]>(DEFAULT_UI_LIBS);
  const [selectedUiLib, setSelectedUiLib] = useState<string>('naero_minimal');

  const [refreshing, setRefreshing] = useState(false);
  const [exploring, setExploring] = useState(false);
  const [structure, setStructure] = useState<Record<string, unknown> | null>(null);
  const [structureSummary, setStructureSummary] = useState<string | null>(null);

  const [autoTest, setAutoTest] = useState<boolean>(true);
  const [mood, setMood] = useState<BlobBotMood>('idle');
  const [busy, setBusy] = useState<boolean>(false);
  const [runningCode, setRunningCode] = useState<boolean>(false);
  const [input, setInput] = useState<string>('');

  const [messages, setMessages] = useState<StudioMessage[]>([]);
  const [currentCode, setCurrentCode] = useState<string>('');
  const [doneLog, setDoneLog] = useState<string[]>([]);
  const [testLogs, setTestLogs] = useState<TestLogEntry[]>([]);

  const [copiedField, setCopiedField] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadAll = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    const [statusRes, loaderRes, editorRes] = await Promise.all([
      apiFetch<RbxBridgeStatusDto>('/api/fortress/rbx-bridge/status'),
      apiFetch<LoaderMetaResponse>('/api/fortress/rbx-bridge/loader'),
      apiFetch<{
        aiConfigured: boolean;
        provider: string | null;
        model: string | null;
        uiLibraries?: UiLibraryOption[];
      }>('/api/fortress/rbx-bridge/editor/status'),
    ]);
    if (statusRes.ok) setStatus(statusRes.data);
    if (loaderRes.ok) setLoader(loaderRes.data);
    if (editorRes.ok) {
      setAiReady(Boolean(editorRes.data.aiConfigured));
      setAiModel(editorRes.data.model ?? null);
      if (Array.isArray(editorRes.data.uiLibraries) && editorRes.data.uiLibraries.length > 0) {
        setUiLibraries(editorRes.data.uiLibraries.map((u) => ({ id: u.id, name: u.name })));
      }
    }
    if (!quiet) setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadAll();
    const id = window.setInterval(() => {
      void loadAll(true);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [loadAll]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: shouldReduce ? 'auto' : 'smooth' });
  }, [messages, busy, shouldReduce]);

  const activeSession = status?.activeSession ?? null;
  const isConnected = Boolean(status?.connected);
  const stateVisual = getStateVisual(status?.state ?? 'unconfigured');

  const copyText = async (value: string, field: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      toast({ type: 'success', title: `${label} copied` });
      window.setTimeout(() => setCopiedField(null), 1500);
    } catch {
      toast({ type: 'error', title: `Could not copy ${label.toLowerCase()}` });
    }
  };

  const handleExplore = async () => {
    if (!isConnected) {
      toast({
        type: 'warning',
        title: 'No Roblox session connected',
        description: 'Run the compact MCP loadstring in Roblox first.',
      });
      return;
    }
    setExploring(true);
    setMood('testing');
    const res = await apiFetch<{
      ok: boolean;
      structure?: Record<string, unknown>;
      error?: string;
    }>('/api/fortress/rbx-bridge/editor/explore', {
      method: 'POST',
      body: JSON.stringify({ sessionId: activeSession?.id, maxDepth: 3, maxNodes: 180 }),
    });
    setExploring(false);
    if (res.ok && res.data.ok && res.data.structure) {
      const s = res.data.structure;
      setStructure(s);
      const nodeCount = Number(s.nodeCount ?? 0);
      const remotesCount = Array.isArray(s.remotes) ? s.remotes.length : 0;
      const gName = typeof s.gameName === 'string' ? s.gameName : activeSession?.gameName || 'Game';
      setStructureSummary(`${gName} · ${nodeCount} nodes · ${remotesCount} remotes`);
      setMood('success');
      toast({ type: 'success', title: 'Game structure mapped', description: `${nodeCount} instances scanned.` });
      window.setTimeout(() => setMood((m) => (m === 'success' ? 'idle' : m)), 2200);
    } else {
      setMood('error');
      toast({ type: 'error', title: 'Explore failed', description: res.data?.error || 'Could not inspect game.' });
    }
  };

  const handleRunCode = async (codeToRun: string, label = 'Script Run') => {
    if (!codeToRun.trim()) return;
    if (!isConnected) {
      toast({
        type: 'warning',
        title: 'Bridge not connected',
        description: 'Execute the MCP loadstring in Roblox first to run scripts.',
      });
      return;
    }
    setRunningCode(true);
    setMood('testing');
    const started = Date.now();
    const res = await apiFetch<{
      ok: boolean;
      ran?: boolean;
      output?: string | null;
      error?: string | null;
    }>('/api/fortress/rbx-bridge/editor/run-script', {
      method: 'POST',
      body: JSON.stringify({ sessionId: activeSession?.id, code: codeToRun }),
    });
    setRunningCode(false);
    const elapsed = Date.now() - started;
    const passed = Boolean(res.ok && res.data.ok && res.data.ran);
    const entry: TestLogEntry = {
      id: `run-${Date.now()}`,
      title: label,
      passed,
      status: passed ? 'completed' : 'failed',
      output: passed ? res.data.output ?? 'Executed cleanly' : null,
      error: passed ? null : res.data?.error || 'Script execution failed.',
      durationMs: elapsed,
      code: codeToRun,
      timestamp: new Date().toISOString(),
    };
    setTestLogs((prev) => [entry, ...prev].slice(0, 20));
    setMood(passed ? 'success' : 'error');
    if (passed) {
      toast({ type: 'success', title: 'Executed on Roblox', description: entry.output || 'OK' });
    } else {
      toast({ type: 'error', title: 'Execution error', description: entry.error || 'Failed' });
    }
  };

  const handleDownloadCode = (codeText: string) => {
    const slug = (activeSession?.gameName || 'naero-script')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'naero-script';
    const blob = new Blob([codeText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${selectedUiLib}.luau`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || busy) return;

    const userMsg: StudioMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setBusy(true);
    setMood('thinking');

    const buildingTimer = window.setTimeout(() => {
      setMood((m) => (m === 'thinking' ? 'building' : m));
    }, 900);

    const history = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const res = await apiFetch<{
      ok: boolean;
      error?: string;
      reply?: string;
      planTitle?: string;
      doneItems?: string[];
      code?: string | null;
      testCode?: string | null;
      notes?: string[];
      testResult?: StudioTestResult;
    }>('/api/fortress/rbx-bridge/mcp-studio/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: trimmed,
        history,
        sessionId: activeSession?.id,
        gameName: activeSession?.gameName,
        placeId: activeSession?.placeId,
        uiLibrary: selectedUiLib,
        structure,
        currentCode,
        autoTest,
      }),
    });

    window.clearTimeout(buildingTimer);
    setBusy(false);

    if (!res.ok || !res.data.ok) {
      setMood('error');
      const errText = res.data?.error || 'Could not reach the AI builder right now.';
      setMessages((prev) => [
        ...prev,
        {
          id: `a-err-${Date.now()}`,
          role: 'assistant',
          content: errText,
          planTitle: 'Request Failed',
          notes: ['Check OPENAI_API_KEY or OPENROUTER_API_KEY in server configuration.'],
          createdAt: new Date().toISOString(),
        },
      ]);
      return;
    }

    const data = res.data;
    if (data.code) setCurrentCode(data.code);
    if (Array.isArray(data.doneItems) && data.doneItems.length > 0) {
      setDoneLog((prev) => {
        const merged = [...data.doneItems!, ...prev];
        return Array.from(new Set(merged)).slice(0, 24);
      });
    }

    const tr = data.testResult;
    if (tr && (tr.attempted || tr.error)) {
      setTestLogs((prev) =>
        [
          {
            id: `t-${Date.now()}`,
            title: data.planTitle || 'Auto-Test',
            passed: tr.passed,
            status: tr.status,
            output: tr.output,
            error: tr.error,
            durationMs: tr.durationMs,
            code: data.code ?? null,
            timestamp: new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 20)
      );
    }

    if (tr?.attempted) {
      setMood(tr.passed ? 'success' : 'error');
    } else if (data.code) {
      setMood('success');
      window.setTimeout(() => setMood((m) => (m === 'success' ? 'idle' : m)), 2200);
    } else {
      setMood('idle');
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'Done.',
        planTitle: data.planTitle,
        doneItems: data.doneItems,
        code: data.code ?? null,
        testCode: data.testCode ?? null,
        notes: data.notes,
        testResult: tr,
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const failedTests = useMemo(() => testLogs.filter((t) => !t.passed), [testLogs]);
  const passedCount = useMemo(() => testLogs.filter((t) => t.passed).length, [testLogs]);

  return (
    <div className="space-y-5 text-[#F2F1ED]">
      {/* Compact Header & Live Connection Strip */}
      <div className="border border-[#24262B] bg-[#0D0E10] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <McpBlobBot mood={mood} size={46} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#F2F1ED]">
                  MCP Studio
                </h1>
                <span className={cn('font-mono text-[11px] uppercase tracking-[0.14em]', stateVisual.textClass)}>
                  {isConnected ? 'Connected' : status?.state === 'waiting' ? 'Waiting' : 'Disconnected'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#92949A] truncate">
                {activeSession?.gameName
                  ? `${activeSession.gameName}${activeSession.executorName ? ` · ${activeSession.executorName}` : ''}`
                  : 'Connect the compact top-bar loadstring to build & smoke-test Luau live'}
                {aiModel ? ` · ${aiModel}` : !aiReady ? ' · Set OPENAI_API_KEY on server' : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                loader?.loadstring && void copyText(loader.loadstring, 'loadstring', 'Loadstring')
              }
              disabled={!loader?.loadstring}
              className="whitespace-nowrap shrink-0"
            >
              {copiedField === 'loadstring' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Terminal className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'loadstring' ? 'Copied' : 'Copy Loadstring'}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => loader?.mcpUrl && void copyText(loader.mcpUrl, 'mcp', 'MCP URL')}
              disabled={!loader?.mcpUrl}
              className="whitespace-nowrap shrink-0"
            >
              {copiedField === 'mcp' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedField === 'mcp' ? 'Copied' : 'Copy MCP URL'}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleExplore()}
              loading={exploring}
              className="whitespace-nowrap shrink-0"
            >
              <FolderSearch className="w-3.5 h-3.5" />
              <span>Explore Game</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateSection('rbx-bridge-config')}
              className="whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Config</span>
            </Button>
            <button
              type="button"
              onClick={() => void loadAll()}
              aria-label="Refresh bridge status"
              className="h-8 w-8 border border-[#24262B] bg-[#141518] text-[#92949A] hover:text-[#F2F1ED] hover:border-[#383B42] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
            </button>
          </div>
        </div>

        {/* Inline Mini Preview of the new compact top-center Roblox GUI */}
        <div className="pt-3 border-t border-[#24262B] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[11px] text-[#666A73]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono min-w-0">
            <span className="text-[#92949A] shrink-0">MCP Endpoint:</span>
            <code className="text-[#D8D8D5] truncate max-w-[300px] sm:max-w-[420px]">
              {loader?.mcpUrl || '/api/mcp'}
            </code>
            <span aria-hidden="true">·</span>
            <span>Top-center HUD (196×30)</span>
            {structureSummary && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D8D8D5]">{structureSummary}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigateSection('rbx-bridge')}
            className="inline-flex items-center gap-1 text-[#92949A] hover:text-[#F2F1ED] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Bridge Overview</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main Split Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Real-Time AI Chat + Animated Blob Companion */}
        <section className="xl:col-span-7 border border-[#24262B] bg-[#0D0E10] flex flex-col min-h-[600px] max-h-[76vh]">
          {/* Chat Companion Bar */}
          <div className="px-4 py-3 border-b border-[#24262B] bg-[#111216] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <McpBlobBot mood={mood} size={36} />
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#F2F1ED]">Naero Builder Bot</div>
                <div className="text-[11px] font-mono text-[#92949A] truncate">
                  {MOOD_STATUS_LABEL[mood]}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <select
                value={selectedUiLib}
                onChange={(e) => setSelectedUiLib(e.target.value)}
                aria-label="Preferred UI Library"
                className="h-8 px-2.5 border border-[#24262B] bg-[#141518] text-xs text-[#D8D8D5] focus:border-[#B51F32] focus:outline-none"
              >
                {uiLibraries.map((lib) => (
                  <option key={lib.id} value={lib.id}>
                    {lib.name}
                  </option>
                ))}
              </select>
              <NaeroToggle
                checked={autoTest}
                onCheckedChange={setAutoTest}
                label="Auto-test"
              />
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setMood('idle');
                  }}
                  aria-label="Clear chat"
                  className="h-8 w-8 border border-[#24262B] bg-[#141518] text-[#666A73] hover:text-[#F2F1ED] inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                <McpBlobBot mood={busy ? 'thinking' : 'idle'} size={86} />
                <h2 className="mt-5 font-display text-lg font-semibold text-[#F2F1ED]">
                  Build, test & debug Luau in real time
                </h2>
                <p className="mt-1.5 text-xs text-[#92949A] max-w-md leading-relaxed">
                  Tell me what UI, tool, HUD, or gameplay mechanic to write. I’ll build the Luau script, run a safe smoke test on your connected bridge, show what worked, and fix anything that fails.
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl">
                  {STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendPrompt(starter)}
                      className="text-left p-3 border border-[#24262B] bg-[#141518] hover:border-[#383B42] hover:bg-[#191B20] text-xs text-[#D8D8D5] transition-colors cursor-pointer leading-snug"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={shouldReduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className={cn(
                    'flex',
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  )}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] border border-[#383B42] bg-[#191B20] px-3.5 py-2.5 text-xs text-[#F2F1ED] leading-relaxed">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full max-w-[92%] border border-[#24262B] bg-[#111216] p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#92949A]">
                          {msg.planTitle || 'Builder Bot'}
                        </span>
                        {msg.testResult?.attempted && (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider',
                              msg.testResult.passed ? 'text-emerald-400' : 'text-rose-400'
                            )}
                          >
                            {msg.testResult.passed ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <AlertCircle className="w-3 h-3" />
                            )}
                            <span>
                              {msg.testResult.passed ? 'Test Passed' : 'Test Failed'}
                              {msg.testResult.durationMs ? ` · ${msg.testResult.durationMs}ms` : ''}
                            </span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#D8D8D5] leading-relaxed">{msg.content}</p>

                      {msg.doneItems && msg.doneItems.length > 0 && (
                        <ul className="space-y-1 pt-1">
                          {msg.doneItems.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-[11px] text-[#92949A]">
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {msg.testResult && (msg.testResult.output || msg.testResult.error) && (
                        <div
                          className={cn(
                            'border px-3 py-2 font-mono text-[11px] leading-relaxed',
                            msg.testResult.passed
                              ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200'
                              : 'border-rose-500/30 bg-rose-500/5 text-rose-200'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="break-words">
                              {msg.testResult.passed
                                ? msg.testResult.output || 'Passed'
                                : msg.testResult.error}
                            </span>
                            {!msg.testResult.passed && msg.testResult.attempted && (
                              <button
                                type="button"
                                onClick={() =>
                                  void sendPrompt(
                                    `The bridge test failed with this exact error:\n${msg.testResult?.error}\nPlease fix the Luau script and return a corrected version with a safe test.`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-rose-500/40 text-[10px] text-rose-200 hover:bg-rose-500/15 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Wrench className="w-3 h-3" />
                                <span>Fix</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {msg.code && (
                        <div className="border border-[#24262B] bg-[#08090B]">
                          <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#24262B] bg-[#141518]">
                            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73] inline-flex items-center gap-1.5">
                              <Code2 className="w-3 h-3" />
                              <span>Luau Script</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleRunCode(msg.code!, msg.planTitle || 'Run Script')}
                                disabled={runningCode}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#F2F1ED] hover:border-[#B51F32] cursor-pointer whitespace-nowrap"
                              >
                                <Play className="w-2.5 h-2.5" />
                                <span>Run</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyText(msg.code!, msg.id, 'Script')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer whitespace-nowrap"
                              >
                                {copiedField === msg.id ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                                <span>Copy</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadCode(msg.code!)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer whitespace-nowrap"
                              >
                                <Download className="w-2.5 h-2.5" />
                                <span>.luau</span>
                              </button>
                            </div>
                          </div>
                          <pre className="p-3 text-[11px] font-mono text-[#D8D8D5] max-h-48 overflow-auto leading-relaxed">
                            <code>{msg.code}</code>
                          </pre>
                        </div>
                      )}

                      {msg.notes && msg.notes.length > 0 && (
                        <div className="space-y-1 text-[11px] text-[#666A73] border-t border-[#24262B] pt-2">
                          {msg.notes.map((n, idx) => (
                            <p key={idx}>· {n}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              ))
            )}

            <AnimatePresence>
              {busy && (
                <motion.div
                  initial={shouldReduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-3 border border-[#24262B] bg-[#111216] px-3.5 py-2.5 w-fit"
                >
                  <McpBlobBot mood={mood === 'idle' ? 'thinking' : mood} size={28} />
                  <span className="font-mono text-[11px] text-[#92949A]">
                    {MOOD_STATUS_LABEL[mood === 'idle' ? 'thinking' : mood]}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            <div ref={chatEndRef} />
          </div>

          {/* Composer */}
          <div className="p-3 border-t border-[#24262B] bg-[#111216]">
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt(input);
                  }
                }}
                placeholder="Ask to build a UI, script, diagnostic tool, or fix a bug..."
                className="flex-1 min-w-0 resize-none px-3 py-2 bg-[#08090B] border border-[#24262B] focus:border-[#B51F32] focus:outline-none text-xs text-[#F2F1ED] placeholder:text-[#666A73]"
              />
              <button
                type="button"
                onClick={() => void sendPrompt(input)}
                disabled={busy || !input.trim()}
                aria-label="Send prompt"
                className="h-10 w-10 border border-[#B51F32] bg-[#B51F32] hover:bg-[#C92A3E] disabled:opacity-40 disabled:cursor-not-allowed text-[#F2F1ED] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Build Log, Live Test Results, What Needs Fixing & Script Buffer */}
        <aside className="xl:col-span-5 space-y-4">
          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-3 border-t border-l border-[#24262B]">
            <div className="border-r border-b border-[#24262B] bg-[#0D0E10] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                Built
              </div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-[#F2F1ED]">
                {doneLog.length}
              </div>
            </div>
            <div className="border-r border-b border-[#24262B] bg-[#0D0E10] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                Passed
              </div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-emerald-400">
                {passedCount}
              </div>
            </div>
            <div className="border-r border-b border-[#24262B] bg-[#0D0E10] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
                Needs Fix
              </div>
              <div className="mt-1 font-display text-xl font-semibold tabular-nums text-rose-400">
                {failedTests.length}
              </div>
            </div>
          </div>

          {/* What Doesn't Work / Issues */}
          <section className="border border-[#24262B] bg-[#0D0E10]">
            <div className="px-4 py-2.5 border-b border-[#24262B] bg-[#141518] flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                What Doesn’t Work
              </span>
              <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                {failedTests.length}
              </span>
            </div>
            <div className="p-3.5 space-y-2 max-h-44 overflow-y-auto">
              {failedTests.length === 0 ? (
                <p className="text-xs text-[#666A73]">
                  No failing bridge tests recorded yet.
                </p>
              ) : (
                failedTests.map((item) => (
                  <div
                    key={item.id}
                    className="border border-rose-500/30 bg-rose-500/5 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-rose-200 truncate">
                        {item.title}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void sendPrompt(
                            `Fix this failing test ("${item.title}"):\n${item.error || 'Unknown error'}\nReturn a clean corrected script and smoke test.`
                          )
                        }
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-rose-200 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Wrench className="w-3 h-3" />
                        <span>Auto-Fix</span>
                      </button>
                    </div>
                    <p className="font-mono text-[10px] text-rose-300/90 break-words">
                      {item.error || 'Execution failed'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* What It Built */}
          <section className="border border-[#24262B] bg-[#0D0E10]">
            <div className="px-4 py-2.5 border-b border-[#24262B] bg-[#141518] flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                What It Built
              </span>
              <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                {doneLog.length}
              </span>
            </div>
            <div className="p-3.5 space-y-1.5 max-h-40 overflow-y-auto">
              {doneLog.length === 0 ? (
                <p className="text-xs text-[#666A73]">
                  Completed build items will appear here as you chat.
                </p>
              ) : (
                doneLog.map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-xs text-[#D8D8D5]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Recent Live Test Runs */}
          <section className="border border-[#24262B] bg-[#0D0E10]">
            <div className="px-4 py-2.5 border-b border-[#24262B] bg-[#141518] flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                Test Runs
              </span>
              <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                {testLogs.length}
              </span>
            </div>
            <div className="divide-y divide-[#24262B] max-h-44 overflow-y-auto">
              {testLogs.length === 0 ? (
                <p className="p-3.5 text-xs text-[#666A73]">
                  Bridge smoke tests and script runs will log here with pass/fail output.
                </p>
              ) : (
                testLogs.map((t) => (
                  <div key={t.id} className="px-3.5 py-2.5 flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-[#F2F1ED] truncate">{t.title}</div>
                      <div className="font-mono text-[10px] text-[#666A73] truncate">
                        {t.passed ? t.output || 'OK' : t.error || 'Failed'}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'font-mono text-[10px] uppercase whitespace-nowrap shrink-0',
                        t.passed ? 'text-emerald-400' : 'text-rose-400'
                      )}
                    >
                      {t.passed ? 'PASS' : t.status === 'skipped' ? 'SKIP' : 'FAIL'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Active Script Buffer */}
          {currentCode && (
            <section className="border border-[#24262B] bg-[#0D0E10]">
              <div className="px-4 py-2.5 border-b border-[#24262B] bg-[#141518] flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#92949A]">
                  Active Script
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleRunCode(currentCode, 'Active Script')}
                    disabled={runningCode}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#F2F1ED] hover:border-[#B51F32] cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-2.5 h-2.5" />
                    <span>Run</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(currentCode, 'buffer', 'Active Script')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCode(currentCode)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#24262B] bg-[#0D0E10] text-[10px] text-[#D8D8D5] hover:text-[#F2F1ED] cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-2.5 h-2.5" />
                    <span>.luau</span>
                  </button>
                </div>
              </div>
              <pre className="p-3 text-[11px] font-mono text-[#D8D8D5] max-h-44 overflow-auto leading-relaxed bg-[#08090B]">
                <code>{currentCode}</code>
              </pre>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
