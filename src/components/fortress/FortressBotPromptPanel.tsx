import { useEffect, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CornerDownLeft,
  Eye,
  Hash,
  MinusCircle,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';

interface ExecutedAction {
  type: string;
  status: 'ok' | 'error' | 'skipped' | 'planned';
  label: string;
  detail: string;
  targetId?: string;
}

interface PromptEngineStatus {
  openrouterConfigured: boolean;
  model: string;
  maxPromptLength: number;
  maxActions: number;
}

interface PromptHistoryEntry {
  id: string;
  prompt: string;
  timestamp: string;
  guildName?: string;
  planner?: 'openrouter' | 'local';
  model?: string | null;
  fallbackReason?: string;
  preview: boolean;
  summary: string;
  actions: ExecutedAction[];
  error?: string;
}

interface FortressBotPromptPanelProps {
  envValid: boolean;
  onOpenEnv: () => void;
  onChannelsMutated?: () => void;
}

const STARTER_PROMPTS = [
  'Organize all existing channels into INFORMATION, VERIFICATION, KEY & LOADER, COMMUNITY, SUPPORT, TICKETS, VOICE CHANNELS, and STAFF HQ & LOGS',
  'Move #support, #key-help, #script-support, and #bug-reports under the SUPPORT category',
  'Move any open ticket-* channels under the TICKETS category',
  'Create a Gaming category with general, clips, and voice squad channels',
  'Add a VIP role with color #B51F32 and display it separately',
  'Post a formatted welcome embed in #announcements',
];

export function FortressBotPromptPanel({
  envValid,
  onOpenEnv,
  onChannelsMutated,
}: FortressBotPromptPanelProps) {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState('');
  const [runningMode, setRunningMode] = useState<'preview' | 'execute' | null>(null);
  const [engineStatus, setEngineStatus] = useState<PromptEngineStatus | null>(null);
  const [history, setHistory] = useState<PromptHistoryEntry[]>([]);

  useEffect(() => {
    let active = true;
    apiFetch<PromptEngineStatus>('/api/fortress/bot/prompt/status')
      .then((res) => {
        if (active && res.ok && res.data) {
          setEngineStatus(res.data);
        }
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const maxLength = engineStatus?.maxPromptLength ?? 3000;
  const running = runningMode !== null;

  const handleRun = async (mode: 'preview' | 'execute', overridePrompt?: string) => {
    const trimmed = (overridePrompt ?? prompt).trim();
    if (!trimmed) {
      toast({
        type: 'warning',
        title: 'Prompt Empty',
        description: 'Type an instruction like "organize all channels into categories".',
      });
      return;
    }
    if (!envValid) {
      toast({
        type: 'warning',
        title: 'Discord Credentials Missing',
        description: 'Configure Raw .env with DISCORD_TOKEN and GUILD_ID first.',
      });
      return;
    }

    setRunningMode(mode);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        guildName?: string;
        summary?: string;
        planner?: 'openrouter' | 'local';
        model?: string | null;
        fallbackReason?: string;
        preview?: boolean;
        actions?: ExecutedAction[];
        error?: string;
      }>('/api/fortress/bot/prompt', {
        method: 'POST',
        body: JSON.stringify({ prompt: trimmed, mode }),
      });

      if (!res.ok || res.data?.error) {
        const message = res.data?.error || 'Could not process prompt.';
        setHistory((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            prompt: trimmed,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            preview: mode === 'preview',
            summary: mode === 'preview' ? 'Preview failed' : 'Prompt failed',
            actions: [],
            error: message,
          },
          ...prev,
        ]);
        toast({ type: 'error', title: 'Prompt Failed', description: message });
        return;
      }

      const actions = res.data?.actions ?? [];
      const okCount = actions.filter((a) => a.status === 'ok').length;
      const errCount = actions.filter((a) => a.status === 'error').length;

      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          prompt: trimmed,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          guildName: res.data?.guildName,
          planner: res.data?.planner,
          model: res.data?.model ?? null,
          fallbackReason: res.data?.fallbackReason,
          preview: Boolean(res.data?.preview),
          summary: res.data?.summary || 'Completed.',
          actions,
        },
        ...prev,
      ]);

      if (mode === 'execute') {
        if (!overridePrompt) setPrompt('');
        if (okCount > 0) {
          onChannelsMutated?.();
        }
      }

      toast({
        type:
          mode === 'preview'
            ? 'info'
            : errCount > 0 && okCount === 0
              ? 'error'
              : errCount > 0
                ? 'warning'
                : 'success',
        title:
          mode === 'preview'
            ? `Planned ${actions.length} Action${actions.length === 1 ? '' : 's'}`
            : actions.length === 0
              ? 'No Changes Needed'
              : `${okCount}/${actions.length} Action${actions.length === 1 ? '' : 's'} Completed`,
        description: res.data?.summary || 'Discord server updated.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error running prompt.';
      toast({ type: 'error', title: 'Prompt Failed', description: message });
    } finally {
      setRunningMode(null);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !running) {
      e.preventDefault();
      void handleRun('execute');
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="rounded-none bg-[#141518] border border-[#24262B] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#B51F32]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#F2F1ED] uppercase tracking-[0.06em]">
                Discord Server Prompt
              </h3>
              <span
                className={cn(
                  'font-mono text-[10px] uppercase tracking-[0.12em] px-2 py-0.5 border',
                  engineStatus?.openrouterConfigured
                    ? 'border-[#383B42] bg-[#1B1D21] text-[#F2F1ED]'
                    : 'border-[#383B42] bg-[#0D0E10] text-[#92949A]'
                )}
              >
                {engineStatus?.openrouterConfigured
                  ? `OpenRouter · ${engineStatus.model}`
                  : 'Local Parser'}
              </span>
            </div>
            <p className="text-xs text-[#92949A] mt-1.5 leading-relaxed">
              Type plain-English instructions to organize categories, move channels, sort support &amp; tickets, manage roles, or post embeds.
              {!engineStatus?.openrouterConfigured && (
                <>
                  {' '}
                  Set <span className="font-mono text-[#D8D8D5]">OPENROUTER_API_KEY</span> on the server (or in Fortress Secrets) to enable OpenRouter planning.
                </>
              )}
            </p>
          </div>
          {!envValid && (
            <Button variant="secondary" size="sm" onClick={onOpenEnv}>
              Open Raw .env
            </Button>
          )}
        </div>

        <div className="space-y-3">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={maxLength}
            rows={4}
            disabled={running}
            placeholder="e.g. Organize every channel into its category, move support desks into SUPPORT, move active tickets into TICKETS, or create a Gaming category with general and voice channels..."
            className="w-full rounded-none bg-[#08090B] border border-[#383B42] p-3.5 text-sm text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#F2F1ED] resize-y disabled:opacity-60"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] text-[#666A73]">
              <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ctrl/Cmd + Enter to execute</span>
              <span className="text-[#383B42]">|</span>
              <span className="font-mono tabular-nums">
                {prompt.length}/{maxLength}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                size="md"
                loading={runningMode === 'preview'}
                loadingText="Planning..."
                disabled={!envValid || !prompt.trim() || (running && runningMode !== 'preview')}
                onClick={() => void handleRun('preview')}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Plan</span>
              </Button>
              <Button
                variant="primary"
                size="md"
                loading={runningMode === 'execute'}
                loadingText="Applying..."
                disabled={!envValid || !prompt.trim() || (running && runningMode !== 'execute')}
                onClick={() => void handleRun('execute')}
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Prompt</span>
              </Button>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[#24262B] space-y-2.5">
          <span className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#666A73]">
            Quick Prompts
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {STARTER_PROMPTS.map((sample) => (
              <button
                key={sample}
                type="button"
                disabled={running}
                onClick={() => setPrompt(sample)}
                className="text-left rounded-none px-3 py-2 bg-[#0D0E10] border border-[#24262B] text-[11px] text-[#D8D8D5] hover:text-[#F2F1ED] hover:border-[#F2F1ED] hover:bg-[#1B1D21] transition-colors cursor-pointer disabled:opacity-40"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Results History */}
      <div className="rounded-none bg-[#141518] border border-[#24262B] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h4 className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#D8D8D5]">
            Plan &amp; Execution History
          </h4>
          {history.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setHistory([])}>
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Clear</span>
            </Button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-none bg-[#08090B] border border-dashed border-[#383B42] p-8 text-center space-y-2">
            <Hash className="w-5 h-5 text-[#666A73] mx-auto" aria-hidden="true" />
            <p className="text-xs text-[#D8D8D5]">No prompts run yet</p>
            <p className="text-[11px] text-[#666A73]">
              Click a quick prompt or type any instruction above. Use <span className="font-mono text-[#F2F1ED]">Preview Plan</span> first to verify actions before applying.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="rounded-none bg-[#08090B] border border-[#24262B] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.preview && (
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] px-1.5 py-0.5 bg-[#1B1D21] border border-[#383B42] text-[#F2F1ED]">
                          Preview
                        </span>
                      )}
                      {entry.planner && (
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] px-1.5 py-0.5 bg-[#0D0E10] border border-[#24262B] text-[#92949A]">
                          {entry.planner === 'openrouter'
                            ? `OpenRouter${entry.model ? ` · ${entry.model}` : ''}`
                            : 'Local'}
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                        {entry.timestamp}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[#F2F1ED] break-words">
                      “{entry.prompt}”
                    </p>
                    <p
                      className={cn(
                        'text-[11px]',
                        entry.error ? 'text-[#B51F32]' : 'text-[#92949A]'
                      )}
                    >
                      {entry.error || entry.summary}
                    </p>
                    {entry.fallbackReason && (
                      <p className="text-[11px] text-[#666A73]">
                        OpenRouter fallback used: {entry.fallbackReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={running}
                      onClick={() => setPrompt(entry.prompt)}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reuse</span>
                    </Button>
                    {entry.preview && entry.actions.length > 0 && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={running || !envValid}
                        onClick={() => void handleRun('execute', entry.prompt)}
                      >
                        <Play className="w-3 h-3" />
                        <span>Apply</span>
                      </Button>
                    )}
                  </div>
                </div>

                {entry.actions.length > 0 && (
                  <div className="space-y-1.5 pt-2.5 border-t border-[#24262B]">
                    {entry.actions.map((act, idx) => (
                      <div
                        key={`${entry.id}-${idx}`}
                        className="flex items-start gap-2.5 text-xs"
                      >
                        {act.status === 'ok' ? (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-[#F2F1ED] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : act.status === 'error' ? (
                          <AlertCircle
                            className="w-3.5 h-3.5 text-[#B51F32] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : act.status === 'planned' ? (
                          <Eye
                            className="w-3.5 h-3.5 text-[#D8D8D5] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <MinusCircle
                            className="w-3.5 h-3.5 text-[#666A73] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-[#F2F1ED] font-medium">{act.label}</span>
                          <span className="text-[#666A73] ml-2 text-[11px]">{act.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
