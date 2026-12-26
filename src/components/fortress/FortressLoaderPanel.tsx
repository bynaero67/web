import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  Globe,
  History,
  Lock,
  Rocket,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import type { LoaderSettingsDto, LoaderVersionDto } from '../../types/naero';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Dialog } from '../ui/Overlay';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { LuaCodeEditor } from './LuaCodeEditor';
import {
  LoaderActivityChart,
  type LoaderMetricsPayload,
  type LoaderMetricsRange,
} from './FortressCharts';

const LOADER_AUTOSAVE_KEY = 'naero_loader_editor_autosave_v1';
const LOADER_MAX_BYTES = 20 * 1024 * 1024; // 20 MB
const LOADER_AUTOSAVE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB browser localStorage & background autosave guard

const WORKED_GUI_LUA = `-- Naero Loader Test GUI ("Worked")
local CoreGui = game:GetService("CoreGui")
local Players = game:GetService("Players")

local function showWorkedGui()
    local parent = (gethui and gethui()) or CoreGui
    local ok = pcall(function() return parent.Name end)
    if not ok then
        parent = Players.LocalPlayer:WaitForChild("PlayerGui")
    end

    local old = parent:FindFirstChild("NaeroWorkedGui")
    if old then old:Destroy() end

    local gui = Instance.new("ScreenGui")
    gui.Name = "NaeroWorkedGui"
    gui.ResetOnSpawn = false
    gui.Parent = parent

    local frame = Instance.new("Frame")
    frame.Size = UDim2.new(0, 260, 0, 118)
    frame.Position = UDim2.new(0.5, -130, 0.5, -59)
    frame.BackgroundColor3 = Color3.fromRGB(16, 16, 20)
    frame.BorderSizePixel = 0
    frame.Active = true
    frame.Draggable = true
    frame.Parent = gui

    local corner = Instance.new("UICorner")
    corner.CornerRadius = UDim.new(0, 14)
    corner.Parent = frame

    local stroke = Instance.new("UIStroke")
    stroke.Color = Color3.fromRGB(64, 64, 78)
    stroke.Thickness = 1.2
    stroke.Parent = frame

    local title = Instance.new("TextLabel")
    title.Size = UDim2.new(1, -24, 0, 48)
    title.Position = UDim2.new(0, 12, 0, 16)
    title.BackgroundTransparency = 1
    title.Text = "Worked"
    title.TextColor3 = Color3.fromRGB(255, 255, 255)
    title.Font = Enum.Font.GothamBold
    title.TextSize = 28
    title.Parent = frame

    local closeBtn = Instance.new("TextButton")
    closeBtn.Size = UDim2.new(0, 108, 0, 30)
    closeBtn.Position = UDim2.new(0.5, -54, 1, -42)
    closeBtn.BackgroundColor3 = Color3.fromRGB(255, 255, 255)
    closeBtn.TextColor3 = Color3.fromRGB(10, 10, 12)
    closeBtn.Font = Enum.Font.GothamSemibold
    closeBtn.TextSize = 13
    closeBtn.Text = "Close"
    closeBtn.BorderSizePixel = 0
    closeBtn.Parent = frame

    local btnCorner = Instance.new("UICorner")
    btnCorner.CornerRadius = UDim.new(0, 8)
    btnCorner.Parent = closeBtn

    closeBtn.MouseButton1Click:Connect(function()
        gui:Destroy()
    end)
end

showWorkedGui()
`;

interface LoaderAutosavePayload {
  code: string;
  version: string;
  notes: string;
  draftId: string | null;
  savedAt: number;
}

function readLoaderAutosave(): LoaderAutosavePayload | null {
  try {
    const raw = window.localStorage.getItem(LOADER_AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LoaderAutosavePayload>;
    if (typeof parsed.code !== 'string' || !parsed.code.trim()) return null;
    return {
      code: parsed.code,
      version: typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version : '1.0.1',
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
      draftId: typeof parsed.draftId === 'string' ? parsed.draftId : null,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

function writeLoaderAutosave(payload: LoaderAutosavePayload): void {
  try {
    if (new Blob([payload.code]).size > LOADER_AUTOSAVE_MAX_BYTES) {
      window.localStorage.removeItem(LOADER_AUTOSAVE_KEY);
      return;
    }
    window.localStorage.setItem(LOADER_AUTOSAVE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

function clearLoaderAutosave(): void {
  try {
    window.localStorage.removeItem(LOADER_AUTOSAVE_KEY);
  } catch {
    // ignore
  }
}

interface FortressLoaderPanelProps {
  mode: 'overview' | 'editor';
  onOpenEditor: () => void;
}

export function FortressLoaderPanel({ mode, onOpenEditor }: FortressLoaderPanelProps) {
  const [published, setPublished] = useState<LoaderVersionDto | null>(null);
  const [versions, setVersions] = useState<LoaderVersionDto[]>([]);
  const [settings, setSettings] = useState<LoaderSettingsDto | null>(null);
  const [publicEndpointDraft, setPublicEndpointDraft] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [draftVersion, setDraftVersion] = useState('1.0.1');
  const [draftNotes, setDraftNotes] = useState('');
  const [editorCode, setEditorCode] = useState('');
  const [baselineCode, setBaselineCode] = useState('');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'unsaved' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [obfuscating, setObfuscating] = useState(false);
  const [confirmPublishTarget, setConfirmPublishTarget] = useState<{
    id: string;
    version: string;
    action: 'publish' | 'rollback';
  } | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<LoaderVersionDto | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<LoaderVersionDto | null>(null);
  const [busyPublish, setBusyPublish] = useState(false);
  const [edgeSource, setEdgeSource] = useState<{
    filePath: string;
    cliCommand: string;
    code: string;
  } | null>(null);
  const [copiedEdgeCode, setCopiedEdgeCode] = useState(false);
  const [copiedEdgeCli, setCopiedEdgeCli] = useState(false);
  const [testingLoader, setTestingLoader] = useState(false);
  const [diagnosticChecks, setDiagnosticChecks] = useState<
    Array<{
      name: string;
      target: string;
      ok: boolean;
      status: number | null;
      detail: string;
      latencyMs: number;
    }> | null
  >(null);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [metricsRange, setMetricsRange] = useState<LoaderMetricsRange>('24h');
  const [loaderMetrics, setLoaderMetrics] = useState<LoaderMetricsPayload | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const initializedRef = useRef(false);
  const activeDraftIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);
  const queuedSaveRef = useRef(false);
  const latestCodeRef = useRef('');
  const latestVersionRef = useRef('1.0.1');
  const latestNotesRef = useRef('');
  const { toast } = useToast();

  useEffect(() => {
    activeDraftIdRef.current = activeDraftId;
  }, [activeDraftId]);

  useEffect(() => {
    latestCodeRef.current = editorCode;
  }, [editorCode]);

  useEffect(() => {
    latestVersionRef.current = draftVersion;
  }, [draftVersion]);

  useEffect(() => {
    latestNotesRef.current = draftNotes;
  }, [draftNotes]);

  const dirty = editorCode !== baselineCode;
  const editorBytes = useMemo(() => new Blob([editorCode]).size, [editorCode]);
  const isOversized = editorBytes > LOADER_MAX_BYTES;
  const isLargeDraft = editorBytes > LOADER_AUTOSAVE_MAX_BYTES;

  const loadLoaderData = useCallback(async () => {
    const res = await apiFetch<{
      published: LoaderVersionDto | null;
      versions: LoaderVersionDto[];
      settings: LoaderSettingsDto;
    }>('/api/fortress/loader');
    if (res.ok) {
      const nextVersions = res.data.versions ?? [];
      setPublished(res.data.published);
      setVersions(nextVersions);
      setSettings(res.data.settings);
      setPublicEndpointDraft(res.data.settings?.publicEndpoint || '');

      if (!initializedRef.current) {
        const latestDraft = nextVersions.find((v) => v.status === 'draft') ?? null;
        const initialTarget = latestDraft ?? res.data.published;
        const serverTs = initialTarget ? new Date(initialTarget.updatedAt).getTime() : 0;
        const localSaved = readLoaderAutosave();

        if (localSaved && localSaved.savedAt > serverTs) {
          latestCodeRef.current = localSaved.code;
          latestVersionRef.current = localSaved.version;
          latestNotesRef.current = localSaved.notes;
          setEditorCode(localSaved.code);
          setBaselineCode(initialTarget?.code ?? '');
          setDraftVersion(localSaved.version);
          setDraftNotes(localSaved.notes);
          setActiveDraftId(localSaved.draftId ?? latestDraft?.id ?? null);
          setAutoSaveState(localSaved.code === (initialTarget?.code ?? '') ? 'saved' : 'unsaved');
          setLastSavedAt(new Date(localSaved.savedAt).toLocaleTimeString());
        } else if (initialTarget) {
          latestCodeRef.current = initialTarget.code;
          setEditorCode(initialTarget.code);
          setBaselineCode(initialTarget.code);
          setActiveDraftId(latestDraft?.id ?? null);
          if (latestDraft) {
            latestVersionRef.current = latestDraft.version;
            latestNotesRef.current = latestDraft.notes || '';
            setDraftVersion(latestDraft.version);
            setDraftNotes(latestDraft.notes || '');
          } else if (res.data.published) {
            const parts = res.data.published.version.split('.');
            const patch = Number(parts[2] ?? 0) + 1;
            const nextVer = `${parts[0] || '1'}.${parts[1] || '0'}.${Number.isFinite(patch) ? patch : 1}`;
            latestVersionRef.current = nextVer;
            setDraftVersion(nextVer);
          }
          setAutoSaveState('saved');
          setLastSavedAt(new Date(initialTarget.updatedAt).toLocaleTimeString());
        }
        initializedRef.current = true;
      }
    }
  }, []);

  const loadLoaderMetrics = useCallback(async (range: LoaderMetricsRange) => {
    setMetricsLoading(true);
    try {
      const res = await apiFetch<LoaderMetricsPayload>(
        `/api/fortress/loader/metrics?range=${encodeURIComponent(range)}`
      );
      if (res.ok && res.data) {
        setLoaderMetrics(res.data);
        setMetricsError(null);
      } else {
        setMetricsError('Unable to load loader activity metrics.');
      }
    } catch {
      setMetricsError('Unable to load loader activity metrics.');
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== 'overview') return;
    void loadLoaderMetrics(metricsRange);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadLoaderMetrics(metricsRange);
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [mode, metricsRange, loadLoaderMetrics]);

  useEffect(() => {
    void loadLoaderData();
    if (mode === 'overview') {
      void apiFetch<{ filePath?: string; cliCommand?: string; code?: string }>(
        '/api/fortress/loader/edge-function'
      ).then((res) => {
        if (res.ok && res.data.code) {
          setEdgeSource({
            filePath: res.data.filePath || 'supabase/functions/loader/index.ts',
            cliCommand: res.data.cliCommand || 'supabase functions deploy loader --no-verify-jwt',
            code: res.data.code,
          });
        }
      });
    }
  }, [loadLoaderData, mode]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Serialized draft persistence prevents overlapping PUT/POST race conditions and stale baseline resets
  const persistDraftToServer = useCallback(
    async (opts?: { code?: string; version?: string; notes?: string; silent?: boolean }): Promise<LoaderVersionDto | null> => {
      const codeToSave = opts?.code ?? latestCodeRef.current;
      const versionToSave = (opts?.version ?? latestVersionRef.current).trim() || '1.0.1';
      const notesToSave = opts?.notes ?? latestNotesRef.current;
      if (!codeToSave.trim()) return null;
      if (new Blob([codeToSave]).size > LOADER_MAX_BYTES) {
        if (!opts?.silent) {
          toast({
            type: 'error',
            title: 'Exceeds 20 MB limit',
            description: 'Trim your loader code below 20 MB before saving.',
          });
        }
        return null;
      }

      if (isSavingRef.current) {
        queuedSaveRef.current = true;
        return null;
      }

      isSavingRef.current = true;
      if (!opts?.silent) setSavingDraft(true);
      setAutoSaveState('saving');

      let savedDraft: LoaderVersionDto | null = null;
      let errMsg = '';

      try {
        const existingDraftId = activeDraftIdRef.current;

        if (existingDraftId) {
          const putRes = await apiFetch<{ draft?: LoaderVersionDto; error?: string }>(
            `/api/fortress/loader/${encodeURIComponent(existingDraftId)}`,
            {
              method: 'PUT',
              timeoutMs: 120_000,
              body: JSON.stringify({
                version: versionToSave,
                code: codeToSave,
                notes: notesToSave,
              }),
            }
          );
          if (putRes.ok && putRes.data.draft) {
            savedDraft = putRes.data.draft;
          } else if (putRes.status === 404 || putRes.status === 400) {
            activeDraftIdRef.current = null;
            setActiveDraftId(null);
          } else {
            errMsg = putRes.data?.error || 'Could not update draft.';
          }
        }

        if (!savedDraft && !errMsg) {
          const postRes = await apiFetch<{ draft?: LoaderVersionDto; error?: string }>(
            '/api/fortress/loader/draft',
            {
              method: 'POST',
              timeoutMs: 120_000,
              body: JSON.stringify({
                version: versionToSave,
                code: codeToSave,
                notes: notesToSave,
              }),
            }
          );
          if (postRes.ok && postRes.data.draft) {
            savedDraft = postRes.data.draft;
          } else {
            errMsg = postRes.data?.error || 'Could not save draft.';
          }
        }
      } finally {
        isSavingRef.current = false;
        if (!opts?.silent) setSavingDraft(false);
      }

      if (savedDraft) {
        setActiveDraftId(savedDraft.id);
        activeDraftIdRef.current = savedDraft.id;
        // Only mark clean if the user hasn't typed newer changes while the request was in flight
        const stillMatchesLatest = codeToSave === latestCodeRef.current;
        if (stillMatchesLatest) {
          setBaselineCode(codeToSave);
          setAutoSaveState('saved');
          setLastSavedAt(new Date().toLocaleTimeString());
        } else {
          setAutoSaveState('unsaved');
        }
        writeLoaderAutosave({
          code: latestCodeRef.current,
          version: savedDraft.version,
          notes: latestNotesRef.current,
          draftId: savedDraft.id,
          savedAt: Date.now(),
        });
        setVersions((prev) => {
          const filtered = prev.filter((v) => v.id !== savedDraft!.id);
          return [savedDraft!, ...filtered];
        });
        if (!opts?.silent) {
          toast({
            type: 'success',
            title: 'Draft saved',
            description: `Version v${savedDraft.version} saved.`,
          });
        }

        // Flush follow-up save if edits happened mid-flight
        if (queuedSaveRef.current || !stillMatchesLatest) {
          queuedSaveRef.current = false;
          if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
          saveTimerRef.current = setTimeout(() => {
            void persistDraftToServer({ silent: true });
          }, 500);
        }
        return savedDraft;
      }

      queuedSaveRef.current = false;
      setAutoSaveState('error');
      if (!opts?.silent) {
        toast({
          type: 'error',
          title: 'Draft save failed',
          description: errMsg || 'Edits kept locally — try saving again.',
        });
      }
      return null;
    },
    [toast]
  );

  // Instant localStorage safety snapshot + calm 1200ms debounced server autosave (skipped above 2 MB)
  useEffect(() => {
    if (!initializedRef.current || mode !== 'editor') return;
    if (!editorCode.trim()) return;

    writeLoaderAutosave({
      code: editorCode,
      version: draftVersion,
      notes: draftNotes,
      draftId: activeDraftIdRef.current,
      savedAt: Date.now(),
    });

    if (editorCode === baselineCode) return;
    if (editorBytes > LOADER_MAX_BYTES) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      setAutoSaveState('error');
      return;
    }

    setAutoSaveState('unsaved');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

    // Avoid firing background multi-MB uploads on every edit; user can click Save Draft / Publish Live.
    if (editorBytes > LOADER_AUTOSAVE_MAX_BYTES) {
      return;
    }

    saveTimerRef.current = setTimeout(() => {
      void persistDraftToServer({ silent: true });
    }, 1200);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [editorCode, editorBytes, draftVersion, draftNotes, baselineCode, mode, persistDraftToServer]);

  const handleSaveDraft = useCallback(async (): Promise<LoaderVersionDto | null> => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    queuedSaveRef.current = false;
    return persistDraftToServer({ silent: false });
  }, [persistDraftToServer]);

  const handleInsertWorkedGui = () => {
    setEditorCode(WORKED_GUI_LUA);
    setDraftNotes('Test GUI displaying "Worked"');
    toast({
      type: 'success',
      title: 'Inserted test GUI',
      description: 'Auto-saving to your loader draft.',
    });
  };

  const handleResetToLive = () => {
    if (!published) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    latestCodeRef.current = published.code;
    setEditorCode(published.code);
    setBaselineCode(published.code);
    setActiveDraftId(null);
    activeDraftIdRef.current = null;
    setAutoSaveState('saved');
    clearLoaderAutosave();
    toast({
      type: 'info',
      title: `Reset to live v${published.version}`,
    });
  };

  const handleConfirmPublish = async () => {
    if (!confirmPublishTarget) return;
    setBusyPublish(true);
    const endpoint =
      confirmPublishTarget.action === 'rollback'
        ? `/api/fortress/loader/${confirmPublishTarget.id}/rollback`
        : `/api/fortress/loader/${confirmPublishTarget.id}/publish`;
    const res = await apiFetch<{ published?: LoaderVersionDto; error?: string }>(endpoint, {
      method: 'POST',
    });
    setBusyPublish(false);
    if (res.ok && res.data.published) {
      setPublished(res.data.published);
      if (activeDraftIdRef.current === res.data.published.id) {
        activeDraftIdRef.current = null;
        setActiveDraftId(null);
      }
      clearLoaderAutosave();
      setBaselineCode(editorCode);
      setAutoSaveState('saved');
      setLastSavedAt(new Date().toLocaleTimeString());
      setConfirmPublishTarget(null);
      toast({
        type: 'success',
        title:
          confirmPublishTarget.action === 'rollback'
            ? `Rolled Back to v${res.data.published.version}`
            : `Worked — Published v${res.data.published.version}`,
        description: 'Live /api/loader endpoint updated immediately.',
      });
      await loadLoaderData();
    } else {
      toast({
        type: 'error',
        title: 'Publish Failed',
        description: res.data.error || 'Unable to publish loader.',
      });
    }
  };

  const handlePublishFromEditor = async () => {
    let targetId = versions.find((v) => v.status === 'draft' && v.code === editorCode)?.id;
    if (dirty || !targetId) {
      const saved = await handleSaveDraft();
      if (!saved) return;
      targetId = saved.id;
      setConfirmPublishTarget({ id: saved.id, version: saved.version, action: 'publish' });
      return;
    }
    const v = versions.find((item) => item.id === targetId);
    setConfirmPublishTarget({ id: targetId, version: v?.version || draftVersion, action: 'publish' });
  };

  const handleConfirmDeleteVersion = async () => {
    if (!confirmDeleteTarget) return;
    setBusyDelete(true);
    const res = await apiFetch<{ deleted?: boolean; error?: string }>(
      `/api/fortress/loader/${encodeURIComponent(confirmDeleteTarget.id)}`,
      { method: 'DELETE' }
    );
    setBusyDelete(false);
    if (res.ok && res.data.deleted) {
      setConfirmDeleteTarget(null);
      toast({
        type: 'success',
        title: `Removed v${confirmDeleteTarget.version}`,
        description: 'Non-published loader snapshot deleted.',
      });
      await loadLoaderData();
    } else {
      toast({
        type: 'error',
        title: 'Delete Failed',
        description: res.data?.error || 'Unable to delete loader version.',
      });
    }
  };

  const handleToggleRequireKey = async (requireValidKey: boolean) => {
    if (!settings) return;
    const res = await apiFetch<{ settings?: LoaderSettingsDto }>('/api/fortress/loader/settings', {
      method: 'PUT',
      body: JSON.stringify({ requireValidKey }),
    });
    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      toast({
        type: 'info',
        title: requireValidKey ? 'Loader Key Gating Enabled' : 'Loader Key Gating Disabled',
      });
    }
  };

  const handleToggleAutoObfuscate = async (autoObfuscate: boolean) => {
    if (!settings) return;
    const res = await apiFetch<{ settings?: LoaderSettingsDto }>('/api/fortress/loader/settings', {
      method: 'PUT',
      body: JSON.stringify({ autoObfuscate }),
    });
    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      toast({
        type: 'info',
        title: autoObfuscate
          ? 'Cipher Edge Delivery Protection Enabled'
          : 'Raw Published Script Delivery Enabled',
      });
    }
  };

  const handleSavePublicEndpoint = async () => {
    if (!settings) return;
    setSavingSettings(true);
    const res = await apiFetch<{ settings?: LoaderSettingsDto; error?: string }>(
      '/api/fortress/loader/settings',
      {
        method: 'PUT',
        body: JSON.stringify({ publicEndpoint: publicEndpointDraft.trim() }),
      }
    );
    setSavingSettings(false);
    if (res.ok && res.data.settings) {
      setSettings(res.data.settings);
      setPublicEndpointDraft(res.data.settings.publicEndpoint);
      toast({
        type: 'success',
        title: 'Loader Endpoint Saved',
        description: 'Public loadstring snippet updated.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Could not update loader endpoint.',
      });
    }
  };

  const handleObfuscateEditorCode = async () => {
    if (!editorCode.trim()) return;
    if (isOversized) {
      toast({
        type: 'error',
        title: 'Exceeds 20 MB limit',
        description: 'Trim your loader code below 20 MB before obfuscating.',
      });
      return;
    }
    setObfuscating(true);
    const res = await apiFetch<{ code?: string; error?: string }>('/api/fortress/obfuscate', {
      method: 'POST',
      timeoutMs: 120_000,
      body: JSON.stringify({
        code: editorCode,
        preset: 'extreme',
        version: draftVersion.trim() || published?.version || '1.0.0',
        includeAsciiBanner: true,
        stripComments: true,
        controlFlowFlattening: true,
        opaquePredicates: true,
        antiTamper: true,
        shardCount: 5,
      }),
    });
    setObfuscating(false);
    if (res.ok && res.data.code) {
      setEditorCode(res.data.code);
      if (!draftNotes) {
        setDraftNotes('Cipher Extreme protected build');
      }
      toast({
        type: 'success',
        title: 'Obfuscated with Cipher (Extreme)',
        description: 'Save Draft or Publish Live to deploy this build.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Cipher Failed',
        description: res.data?.error || 'Could not obfuscate loader script.',
      });
    }
  };

  const handleRunLoaderTest = async () => {
    setTestingLoader(true);
    const res = await apiFetch<{
      ok?: boolean;
      checks?: Array<{
        name: string;
        target: string;
        ok: boolean;
        status: number | null;
        detail: string;
        latencyMs: number;
      }>;
      error?: string;
    }>('/api/fortress/loader/test', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setTestingLoader(false);
    if (res.ok && res.data.checks) {
      setDiagnosticChecks(res.data.checks);
      const passedCount = res.data.checks.filter((c) => c.ok).length;
      toast({
        type: passedCount > 0 ? 'success' : 'error',
        title: `Loader Verification: ${passedCount}/${res.data.checks.length} Passed`,
        description: 'Checked Railway /api/loader, Supabase REST sync, and Edge delivery.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Diagnostics Failed',
        description: res.data?.error || 'Could not verify loader endpoints.',
      });
    }
  };

  if (mode === 'overview') {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F2F1ED]/10 border border-[#B51F32]/30 text-[#F2F1ED] text-[11px]">
                <CheckCircle2 className="w-3 h-3" />
                Live Published
              </span>
              <span className="font-mono text-xs text-[#666A73]">
                v{published?.version || '1.0.0'} · checksum {published?.checksum || '—'}
              </span>
            </div>
            <h2 className="font-display text-lg font-semibold text-white mt-2">
              Protected Unified Loader & Supabase Edge Function
            </h2>
            <p className="text-xs text-[#D8D8D5] mt-1 leading-relaxed">
              Served by <code className="text-white">/api/loader</code> and deployable via{' '}
              <code className="text-white">supabase/functions/loader/index.ts</code>. Browser visits display the protected endpoint notice and loader box, while scrapers and fetch calls are blocked.
            </p>
          </div>

          <Button variant="premium" size="md" onClick={onOpenEditor}>
            <span>Open Loader Editor</span>
          </Button>
        </div>

        <LoaderActivityChart
          data={loaderMetrics}
          range={metricsRange}
          loading={metricsLoading}
          error={metricsError}
          onRangeChange={(next) => setMetricsRange(next)}
          onRefresh={() => void loadLoaderMetrics(metricsRange)}
        />

        {settings && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Shield className="w-4 h-4 text-[#F2F1ED] mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-white">Auto-Obfuscate with Cipher on Delivery</p>
                  <p className="text-xs text-[#666A73]">
                    Automatically applies Cipher Extreme protection whenever a validated Roblox executor requests the loader.
                  </p>
                </div>
              </div>
              <Switch
                checked={settings.autoObfuscate !== false}
                onCheckedChange={(v) => void handleToggleAutoObfuscate(v)}
              />
            </div>

            <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-[#F2F1ED] mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-white">Require Valid License Key on Loader</p>
                  <p className="text-xs text-[#666A73]">
                    When enabled, executor GET requests must supply an active key via ?key= or X-Naero-Key.
                  </p>
                </div>
              </div>
              <Switch
                checked={settings.requireValidKey}
                onCheckedChange={(v) => void handleToggleRequireKey(v)}
              />
            </div>

            <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-3">
              <div className="flex items-start gap-3">
                <Globe className="w-4 h-4 text-[#F2F1ED] mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-white">Public / Supabase Edge Loader URL</p>
                  <p className="text-xs text-[#666A73]">
                    Optional custom URL (e.g. your deployed Supabase Edge Function URL) shown inside the site&apos;s loadstring box.
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                <div className="flex-1">
                  <Input
                    value={publicEndpointDraft}
                    onChange={(e) => setPublicEndpointDraft(e.target.value)}
                    placeholder="https://<project-ref>.supabase.co/functions/v1/loader"
                    className="font-mono text-xs"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={savingSettings}
                  onClick={() => void handleSavePublicEndpoint()}
                >
                  Save Endpoint
                </Button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Terminal className="w-4 h-4 text-[#F2F1ED] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-white">
                      Supabase Edge Function (<code className="text-[#F2F1ED]">loader</code>)
                    </p>
                    <p className="text-xs text-[#666A73] mt-0.5 leading-relaxed">
                      Deploy <code className="text-[#F2F1ED]">{edgeSource?.filePath || 'supabase/functions/loader/index.ts'}</code> to your Supabase project so scripts load 100% server-sided straight from Supabase Edge.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!edgeSource?.code}
                    onClick={() => {
                      if (!edgeSource?.code) return;
                      void navigator.clipboard.writeText(edgeSource.code);
                      setCopiedEdgeCode(true);
                      toast({
                        type: 'success',
                        title: 'Edge Function Code Copied',
                        description: 'Paste into Supabase Dashboard → Edge Functions → loader.',
                      });
                      setTimeout(() => setCopiedEdgeCode(false), 1800);
                    }}
                  >
                    {copiedEdgeCode ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedEdgeCode ? 'Copied Code' : 'Copy Edge Code'}</span>
                  </Button>
                  <Button
                    variant="premium"
                    size="sm"
                    onClick={() => {
                      window.location.href = '/api/fortress/loader/edge-function/download';
                    }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Edge ZIP</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <code className="font-mono text-xs text-[#F2F1ED] break-all">
                  {edgeSource?.cliCommand || 'supabase functions deploy loader --no-verify-jwt'}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    const cmd = edgeSource?.cliCommand || 'supabase functions deploy loader --no-verify-jwt';
                    void navigator.clipboard.writeText(cmd);
                    setCopiedEdgeCli(true);
                    setTimeout(() => setCopiedEdgeCli(false), 1600);
                  }}
                  className="text-[11px] font-mono text-[#D8D8D5] hover:text-white cursor-pointer shrink-0"
                >
                  {copiedEdgeCli ? 'Copied CLI' : 'Copy CLI'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-white">
                    Verify Railway &amp; Supabase Server-Side Delivery
                  </p>
                  <p className="text-xs text-[#666A73] mt-0.5">
                    Simulates a real Roblox executor request (including proxy cookies and headers) and syncs your active build with Supabase.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={testingLoader}
                  onClick={() => void handleRunLoaderTest()}
                >
                  <span>Test Railway &amp; Supabase</span>
                </Button>
              </div>

              {diagnosticChecks && (
                <div className="space-y-2 pt-1">
                  {diagnosticChecks.map((item) => (
                    <div
                      key={item.name}
                      className="rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'w-2 h-2 rounded-full shrink-0',
                              item.ok ? 'bg-[#F2F1ED]' : 'bg-[#92949A]'
                            )}
                          />
                          <span className="font-medium text-white">{item.name}</span>
                          {item.status !== null && (
                            <span className="font-mono text-[11px] text-[#666A73]">
                              HTTP {item.status} · {item.latencyMs}ms
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#D8D8D5] mt-1 break-all">{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact IDE Workspace Header */}
      <div className="rounded-2xl bg-[#18191E] border border-[#24262B] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3 flex-1 min-w-0">
            <div className="w-28 shrink-0">
              <Input
                label="Version"
                value={draftVersion}
                onChange={(e) => setDraftVersion(e.target.value)}
                className="font-mono text-xs h-9"
              />
            </div>
            <div className="flex-1 min-w-[200px] max-w-md">
              <Input
                label="Release notes"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Describe what changed in this build..."
                className="h-9 text-xs"
              />
            </div>
            <div className="pb-2 flex items-center gap-2 text-xs text-[#D8D8D5] whitespace-nowrap">
              {isOversized ? (
                <span className="text-[#B51F32]">Exceeds 20 MB limit</span>
              ) : autoSaveState === 'saving' ? (
                <span className="text-[#A8ABB2]">Saving draft...</span>
              ) : autoSaveState === 'unsaved' ? (
                <span className="text-[#92949A]">
                  {isLargeDraft ? 'Unsaved · click Save Draft' : 'Unsaved changes'}
                </span>
              ) : autoSaveState === 'error' ? (
                <span className="text-[#B51F32]">
                  {isLargeDraft ? 'Save failed — retry Save Draft' : 'Saved locally only'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#F2F1ED]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{lastSavedAt ? `Saved ${lastSavedAt}` : 'Saved'}</span>
                </span>
              )}
              {published && (
                <>
                  <span aria-hidden="true" className="text-[#666A73]">·</span>
                  <span className="font-mono text-[11px] text-[#666A73]">
                    Live v{published.version}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="ghost" size="sm" onClick={handleInsertWorkedGui}>
              <Terminal className="w-3.5 h-3.5" />
              <span>Test GUI</span>
            </Button>
            {published && editorCode !== published.code && (
              <Button variant="ghost" size="sm" onClick={handleResetToLive}>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Live</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              disabled={isOversized}
              loading={obfuscating}
              onClick={() => void handleObfuscateEditorCode()}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Obfuscate</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={isOversized}
              loading={savingDraft}
              onClick={() => void handleSaveDraft()}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Draft</span>
            </Button>
            <Button
              variant="premium"
              size="sm"
              disabled={isOversized}
              onClick={() => void handlePublishFromEditor()}
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>Publish Live</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Full CodeMirror 6 Luau IDE */}
      <LuaCodeEditor
        value={editorCode}
        onChange={setEditorCode}
        dirty={dirty}
        filename={`loader-v${draftVersion.trim() || '1.0.0'}.luau`}
        heightClass="h-[560px]"
        maxBytes={LOADER_MAX_BYTES}
        showOutlineDefault
        onSave={() => void handleSaveDraft()}
        onCopySuccess={() => toast({ type: 'success', title: 'Loader code copied' })}
      />

      {/* Collapsible Version History & Rollback */}
      <div className="rounded-2xl bg-[#18191E] border border-[#24262B] overflow-hidden">
        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-[#141518]/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#D8D8D5]" />
            <h3 className="font-display text-sm font-semibold text-white">Version History &amp; Rollback</h3>
            <span className="text-xs text-[#666A73] font-mono tabular-nums">
              · {versions.length}
            </span>
          </div>
          {historyOpen ? (
            <ChevronUp className="w-4 h-4 text-[#666A73]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#666A73]" />
          )}
        </button>

        {historyOpen && (
          <div className="divide-y divide-[#24262B]/70 border-t border-[#24262B]">
            {versions.length === 0 ? (
              <p className="px-5 py-6 text-xs text-[#666A73]">
                No saved versions yet. Save a draft or publish to create your first snapshot.
              </p>
            ) : (
              versions.map((v) => (
                <div
                  key={v.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-[#141518]/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono font-semibold text-white tabular-nums">v{v.version}</span>
                      <span aria-hidden="true" className="text-[#666A73]">·</span>
                      <span
                        className={cn(
                          'text-[11px] font-medium capitalize',
                          v.status === 'published'
                            ? 'text-[#F2F1ED]'
                            : v.status === 'draft'
                              ? 'text-[#92949A]'
                              : 'text-[#D8D8D5]'
                        )}
                      >
                        {v.status === 'published' ? 'Live' : v.status}
                      </span>
                      <span aria-hidden="true" className="text-[#666A73]">·</span>
                      <span className="font-mono text-[11px] text-[#666A73]">{v.checksum}</span>
                    </div>
                    <p className="text-[11px] text-[#D8D8D5] mt-0.5 truncate">
                      {v.authorLabel} · {new Date(v.updatedAt).toLocaleString()}
                      {v.notes ? ` · ${v.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button variant="ghost" size="sm" onClick={() => setPreviewTarget(v)}>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
                        latestCodeRef.current = v.code;
                        latestVersionRef.current = v.version;
                        latestNotesRef.current = v.notes || '';
                        setEditorCode(v.code);
                        setBaselineCode(v.code);
                        setDraftVersion(v.version);
                        setDraftNotes(v.notes || '');
                        setActiveDraftId(v.status === 'draft' ? v.id : null);
                        activeDraftIdRef.current = v.status === 'draft' ? v.id : null;
                        setAutoSaveState('saved');
                        clearLoaderAutosave();
                        toast({ type: 'info', title: `Loaded v${v.version} into editor` });
                      }}
                    >
                      <span>Load</span>
                    </Button>
                    {v.status !== 'published' && (
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setConfirmPublishTarget({
                              id: v.id,
                              version: v.version,
                              action: v.status === 'archived' ? 'rollback' : 'publish',
                            })
                          }
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{v.status === 'archived' ? 'Rollback' : 'Publish'}</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteTarget(v)}
                          aria-label={`Delete v${v.version}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#B51F32]" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmPublishTarget)}
        onClose={() => setConfirmPublishTarget(null)}
        title={
          confirmPublishTarget?.action === 'rollback'
            ? 'Confirm Loader Rollback'
            : 'Confirm Loader Publish'
        }
        subtitle={`Version v${confirmPublishTarget?.version || ''}`}
        maxWidthClass="max-w-md"
      >
        {confirmPublishTarget && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-3.5 text-xs text-[#D8D8D5] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#F2F1ED] shrink-0 mt-0.5" />
              <p>
                Publishing updates <code className="text-white">GET /api/loader</code> immediately for all connected executors and records an immutable audit event.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmPublishTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="premium"
                size="sm"
                loading={busyPublish}
                onClick={() => void handleConfirmPublish()}
              >
                Confirm {confirmPublishTarget.action === 'rollback' ? 'Rollback' : 'Publish'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* Preview Dialog */}
      <Dialog
        open={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        title={`Preview v${previewTarget?.version || ''}`}
        subtitle={previewTarget?.notes || 'Read-only version snapshot'}
        maxWidthClass="max-w-2xl"
      >
        {previewTarget && (
          <pre className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 font-mono text-xs text-[#F2F1ED] max-h-96 overflow-auto">
            {previewTarget.code}
          </pre>
        )}
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmDeleteTarget)}
        onClose={() => setConfirmDeleteTarget(null)}
        title="Delete Loader Snapshot?"
        subtitle={confirmDeleteTarget ? `Version v${confirmDeleteTarget.version} (${confirmDeleteTarget.status})` : undefined}
        maxWidthClass="max-w-md"
      >
        {confirmDeleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-[#D8D8D5] leading-relaxed">
              Permanently deletes this non-published loader version from PostgreSQL. Currently live published loaders cannot be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={busyDelete}
                onClick={() => void handleConfirmDeleteVersion()}
              >
                Delete Version
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
