import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { ConfirmationModal } from '../modals';
import { Button } from '../ui/Button';
import { Input, SearchBar } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { LuaCodeEditor } from './LuaCodeEditor';

interface HostedScriptItem {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  contentType: string;
  enabled: boolean;
  isProtected: boolean;
  isObfuscated: boolean;
  sizeBytes: number;
  checksum: string;
  hitCount: number;
  lastAccessedAt: string | null;
  authorLabel: string;
  rawUrl: string;
  loadstring: string;
  createdAt: string;
  updatedAt: string;
  content?: string;
}

const MAX_SCRIPT_BYTES = 20 * 1024 * 1024;
const HIGHLIGHT_THRESHOLD_BYTES = 48 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function sanitizeSlugPreview(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.(lua|luau|txt)$/i, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

const STARTER_LUA = `-- Hosted raw script via Naero HOSTING
print("Hello from Naero!")
`;

export function FortressHostingPanel() {
  const [items, setItems] = useState<HostedScriptItem[]>([]);
  const [origin, setOrigin] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  // Active editor state (null selectedId => creating new)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [slugDraft, setSlugDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [contentDraft, setContentDraft] = useState(STARTER_LUA);
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [isProtectedDraft, setIsProtectedDraft] = useState(false);
  const [isObfuscatedDraft, setIsObfuscatedDraft] = useState(false);
  const [editorMode, setEditorMode] = useState<'lua' | 'text'>('lua');

  const [savedSnapshot, setSavedSnapshot] = useState<{
    slug: string;
    title: string;
    description: string;
    content: string;
    enabled: boolean;
    isProtected: boolean;
    isObfuscated: boolean;
  }>({
    slug: '',
    title: '',
    description: '',
    content: STARTER_LUA,
    enabled: true,
    isProtected: false,
    isObfuscated: false,
  });

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<HostedScriptItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? null,
    [items, selectedId]
  );

  const effectiveOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanSlugPreview = sanitizeSlugPreview(slugDraft);
  const liveRawUrl = cleanSlugPreview ? `${effectiveOrigin}/raw/${encodeURIComponent(cleanSlugPreview)}` : '';
  const liveLoadstring = liveRawUrl ? `loadstring(game:HttpGet("${liveRawUrl}"))()` : '';

  const contentBytes = useMemo(() => new TextEncoder().encode(contentDraft).length, [contentDraft]);
  const isOversized = contentBytes > MAX_SCRIPT_BYTES;
  const forcePlainEditor = contentBytes > HIGHLIGHT_THRESHOLD_BYTES;

  const isDirty = useMemo(() => {
    return (
      slugDraft !== savedSnapshot.slug ||
      titleDraft !== savedSnapshot.title ||
      descDraft !== savedSnapshot.description ||
      contentDraft !== savedSnapshot.content ||
      enabledDraft !== savedSnapshot.enabled ||
      isProtectedDraft !== savedSnapshot.isProtected ||
      isObfuscatedDraft !== savedSnapshot.isObfuscated
    );
  }, [slugDraft, titleDraft, descDraft, contentDraft, enabledDraft, isProtectedDraft, isObfuscatedDraft, savedSnapshot]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.slug.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        (i.description || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const totalHits = useMemo(() => items.reduce((sum, item) => sum + (item.hitCount || 0), 0), [items]);
  const totalBytes = useMemo(() => items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0), [items]);

  const copyText = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast({ type: 'success', title: `${label} Copied` });
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Select and copy the text manually.' });
    }
  };

  const resetToNew = useCallback(() => {
    setSelectedId(null);
    setSlugDraft('');
    setTitleDraft('');
    setDescDraft('');
    setContentDraft(STARTER_LUA);
    setEnabledDraft(true);
    setIsProtectedDraft(false);
    setIsObfuscatedDraft(false);
    setSavedSnapshot({
      slug: '',
      title: '',
      description: '',
      content: STARTER_LUA,
      enabled: true,
      isProtected: false,
      isObfuscated: false,
    });
  }, []);

  const openItem = useCallback(
    async (id: string) => {
      setSelectedId(id);
      setLoadingDetail(true);
      const res = await apiFetch<{ item?: HostedScriptItem; error?: string }>(
        `/api/fortress/hosting/${encodeURIComponent(id)}`,
        { timeoutMs: 120_000 }
      );
      if (res.ok && res.data.item) {
        const it = res.data.item;
        const body = typeof it.content === 'string' ? it.content : '';
        setSlugDraft(it.slug);
        setTitleDraft(it.title);
        setDescDraft(it.description || '');
        setContentDraft(body);
        setEnabledDraft(it.enabled);
        setIsProtectedDraft(Boolean(it.isProtected));
        setIsObfuscatedDraft(Boolean(it.isObfuscated));
        setSavedSnapshot({
          slug: it.slug,
          title: it.title,
          description: it.description || '',
          content: body,
          enabled: it.enabled,
          isProtected: Boolean(it.isProtected),
          isObfuscated: Boolean(it.isObfuscated),
        });
      } else {
        toast({
          type: 'error',
          title: 'Failed to Load Script',
          description: res.data?.error || 'Could not load hosted script content.',
        });
      }
      setLoadingDetail(false);
    },
    [toast]
  );

  const loadList = useCallback(
    async (autoSelectFirst = false) => {
      setLoadingList(true);
      const res = await apiFetch<{
        origin?: string;
        items?: HostedScriptItem[];
        error?: string;
      }>('/api/fortress/hosting');
      if (res.ok && res.data.items) {
        setItems(res.data.items);
        if (res.data.origin) setOrigin(res.data.origin);
        if (autoSelectFirst && res.data.items.length > 0 && !selectedId) {
          void openItem(res.data.items[0].id);
        }
      } else {
        toast({
          type: 'error',
          title: 'HOSTING Unavailable',
          description: res.data?.error || 'Unable to load hosted scripts.',
        });
      }
      setLoadingList(false);
    },
    [openItem, selectedId, toast]
  );

  useEffect(() => {
    void loadList(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_SCRIPT_BYTES) {
      toast({
        type: 'error',
        title: 'File Too Large',
        description: `${file.name} is ${formatBytes(file.size)}. Maximum allowed size is 20 MB.`,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      setContentDraft(reader.result);
      const inferredSlug = sanitizeSlugPreview(file.name);
      if (!selectedId && !slugDraft.trim() && inferredSlug) {
        setSlugDraft(inferredSlug);
      }
      if (!selectedId && !titleDraft.trim()) {
        setTitleDraft(file.name.replace(/\.(lua|luau|txt)$/i, ''));
      }
      toast({
        type: 'info',
        title: 'File Loaded',
        description: `Loaded ${file.name} (${formatBytes(file.size)}). Click ${selectedId ? 'Save & Publish' : 'Create & Host'} to publish it.`,
      });
    };
    reader.onerror = () => {
      toast({ type: 'error', title: 'Read Failed', description: 'Could not read that file as text.' });
    };
    reader.readAsText(file);
  };

  const handleSave = async () => {
    const cleanedSlug = sanitizeSlugPreview(slugDraft);
    if (!cleanedSlug || cleanedSlug.length < 2) {
      toast({
        type: 'warning',
        title: 'Invalid Slug',
        description: 'Pick a slug with at least 2 characters (letters, numbers, hyphens, underscores).',
      });
      return;
    }
    if (!contentDraft.trim()) {
      toast({
        type: 'warning',
        title: 'Empty Script',
        description: 'Paste Lua code or raw text (or upload a file) before hosting.',
      });
      return;
    }
    if (isOversized) {
      toast({
        type: 'error',
        title: 'Script Too Large',
        description: 'Maximum size per hosted script is 20 MB.',
      });
      return;
    }

    setSaving(true);
    const endpoint = selectedId
      ? `/api/fortress/hosting/${encodeURIComponent(selectedId)}`
      : '/api/fortress/hosting';
    const method = selectedId ? 'PUT' : 'POST';

    const res = await apiFetch<{ item?: HostedScriptItem; error?: string }>(endpoint, {
      method,
      timeoutMs: 120_000,
      body: JSON.stringify({
        slug: cleanedSlug,
        title: titleDraft.trim() || cleanedSlug,
        description: descDraft.trim(),
        content: contentDraft,
        enabled: enabledDraft,
        isProtected: isProtectedDraft,
        isObfuscated: isObfuscatedDraft,
      }),
    });

    if (res.ok && res.data.item) {
      const saved = res.data.item;
      const body = typeof saved.content === 'string' ? saved.content : contentDraft;
      setSelectedId(saved.id);
      setSlugDraft(saved.slug);
      setTitleDraft(saved.title);
      setDescDraft(saved.description || '');
      setContentDraft(body);
      setEnabledDraft(saved.enabled);
      setIsProtectedDraft(Boolean(saved.isProtected));
      setIsObfuscatedDraft(Boolean(saved.isObfuscated));
      setSavedSnapshot({
        slug: saved.slug,
        title: saved.title,
        description: saved.description || '',
        content: body,
        enabled: saved.enabled,
        isProtected: Boolean(saved.isProtected),
        isObfuscated: Boolean(saved.isObfuscated),
      });
      setItems((prev) => {
        const exists = prev.some((i) => i.id === saved.id);
        const { content: _omit, ...meta } = saved;
        if (exists) {
          return prev.map((i) => (i.id === saved.id ? meta : i));
        }
        return [meta, ...prev];
      });
      toast({
        type: 'success',
        title: selectedId ? 'Hosted Script Updated' : 'Script Hosted Live',
        description: `Ready at /raw/${saved.slug}`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Could not save hosted script.',
      });
    }
    setSaving(false);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setDeleting(true);
    const targetId = confirmDeleteTarget.id;
    const res = await apiFetch<{ deleted?: boolean; error?: string }>(
      `/api/fortress/hosting/${encodeURIComponent(targetId)}`,
      { method: 'DELETE' }
    );
    if (res.ok && res.data.deleted) {
      setItems((prev) => prev.filter((i) => i.id !== targetId));
      if (selectedId === targetId) {
        resetToNew();
      }
      toast({
        type: 'info',
        title: 'Hosted Script Deleted',
        description: `/raw/${confirmDeleteTarget.slug} has been removed.`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Delete Failed',
        description: res.data?.error || 'Could not delete hosted script.',
      });
    }
    setDeleting(false);
    setConfirmDeleteTarget(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
              HOSTING
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#141518] border border-[#24262B] text-[#D8D8D5]">
              /raw/&lt;slug&gt;
            </span>
          </div>
          <p className="text-sm text-[#D8D8D5] mt-1">
            Host raw Lua files or plain text with custom slugs and get an instant{' '}
            <code className="text-[#F2F1ED] font-mono text-xs">loadstring(game:HttpGet(...))()</code> link.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" size="sm" onClick={() => void loadList(false)}>
            <RefreshCw className={cn('w-3.5 h-3.5', loadingList && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
          <Button variant="premium" size="sm" onClick={resetToNew}>
            <Plus className="w-3.5 h-3.5" />
            <span>New Script</span>
          </Button>
        </div>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73] uppercase tracking-wider font-medium">Hosted Scripts</p>
          <p className="text-lg font-display font-bold text-white tabular-nums mt-0.5">{items.length}</p>
        </div>
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73] uppercase tracking-wider font-medium">Total Loads</p>
          <p className="text-lg font-display font-bold text-white tabular-nums mt-0.5">{totalHits}</p>
        </div>
        <div className="rounded-xl bg-[#141518]/95 border border-[#24262B] px-4 py-3">
          <p className="text-[11px] text-[#666A73] uppercase tracking-wider font-medium">Total Size</p>
          <p className="text-lg font-display font-bold text-white tabular-nums mt-0.5">{formatBytes(totalBytes)}</p>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="xl:col-span-4 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-4 space-y-3">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search slug or title..."
            aria-label="Search hosted scripts"
          />

          <div className="space-y-1.5 max-h-[580px] overflow-y-auto pr-0.5">
            {loadingList ? (
              <div className="py-10 text-center text-xs text-[#666A73]">Loading hosted scripts...</div>
            ) : filteredItems.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <FileCode2 className="w-7 h-7 text-[#666A73] mx-auto" />
                <p className="text-xs text-[#D8D8D5]">
                  {items.length === 0 ? 'No hosted scripts yet.' : 'No scripts match your search.'}
                </p>
                {items.length === 0 && (
                  <p className="text-[11px] text-[#666A73]">
                    Choose a slug on the right, paste Lua or upload a file, and click Create &amp; Host.
                  </p>
                )}
              </div>
            ) : (
              filteredItems.map((item) => {
                const active = item.id === selectedId;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      'rounded-xl border p-3 transition-colors cursor-pointer group',
                      active
                        ? 'bg-[#141518] border-[#383B42]'
                        : 'bg-[#08090B] border-[#24262B] hover:border-[#383B42]'
                    )}
                    onClick={() => void openItem(item.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'w-1.5 h-1.5 rounded-full shrink-0',
                              item.enabled ? 'bg-[#F2F1ED]' : 'bg-[#383B42]'
                            )}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold text-white truncate">{item.title}</span>
                        </div>
                        <p className="font-mono text-[11px] text-[#D8D8D5] truncate mt-0.5">
                          /raw/{item.slug}
                        </p>
                      </div>
                      <button
                        type="button"
                        title="Copy loadstring"
                        aria-label={`Copy loadstring for ${item.slug}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void copyText(item.loadstring, `ls-${item.id}`, 'Loadstring');
                        }}
                        className="p-1.5 rounded-lg bg-[#141518] border border-[#24262B] text-[#D8D8D5] hover:text-white hover:border-[#383B42] transition-colors shrink-0 cursor-pointer"
                      >
                        {copiedKey === `ls-${item.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-mono text-[#666A73] tabular-nums">
                      <span>{formatBytes(item.sizeBytes)}</span>
                      <span>·</span>
                      <span>{item.hitCount} loads</span>
                      <span>·</span>
                      <span>{item.enabled ? 'Live' : 'Disabled'}</span>
                      {item.isProtected && (
                        <>
                          <span>·</span>
                          <span className="text-[#A8ABB2]">Protected</span>
                        </>
                      )}
                      {item.isObfuscated && (
                        <>
                          <span>·</span>
                          <span className="text-[#92949A]">Obfuscated</span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Editor */}
        <div className="xl:col-span-8 rounded-2xl bg-[#141518]/95 border border-[#24262B] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                {selectedId ? `Editing /raw/${selectedItem?.slug || cleanSlugPreview}` : 'Create New Hosted Script'}
              </h3>
              <p className="text-xs text-[#666A73] mt-0.5">
                {loadingDetail
                  ? 'Loading script content...'
                  : 'Paste raw Lua or plain text, or upload a .lua / .luau / .txt file (up to 20 MB).'}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 pr-3 border-r border-[#24262B]">
                <span className="text-xs text-[#D8D8D5]">{enabledDraft ? 'Live' : 'Disabled'}</span>
                <Switch
                  checked={enabledDraft}
                  onCheckedChange={setEnabledDraft}
                  aria-label="Enable hosted script endpoint"
                />
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".lua,.luau,.txt,text/plain"
                className="hidden"
                onChange={handleFileUpload}
              />
              <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File</span>
              </Button>
            </div>
          </div>

          {/* Slug + Title */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Input
                label="Custom Slug"
                value={slugDraft}
                onChange={(e) => setSlugDraft(e.target.value)}
                placeholder="my-script"
                className="font-mono"
              />
              <p className="text-[11px] font-mono text-[#666A73] truncate">
                {cleanSlugPreview ? `Endpoint: /raw/${cleanSlugPreview}` : 'Letters, numbers, hyphens, underscores (2–64 chars)'}
              </p>
            </div>

            <Input
              label="Display Title (Optional)"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="My Script v1"
            />
          </div>

          <Input
            label="Description (Optional)"
            value={descDraft}
            onChange={(e) => setDescDraft(e.target.value)}
            placeholder="Short note about what this script or text file is for"
          />

          {/* Delivery Protection & Obfuscation Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Shield
                  className={cn(
                    'w-4 h-4 mt-0.5 shrink-0',
                    isProtectedDraft ? 'text-[#A8ABB2]' : 'text-[#666A73]'
                  )}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white">Protected (Executor Only)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Blocks browsers &amp; scrapers; only Roblox executors receive the script.
                  </p>
                </div>
              </div>
              <Switch
                checked={isProtectedDraft}
                onCheckedChange={setIsProtectedDraft}
                aria-label="Enable executor-only protection for hosted script"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Lock
                  className={cn(
                    'w-4 h-4 mt-0.5 shrink-0',
                    isObfuscatedDraft ? 'text-[#92949A]' : 'text-[#666A73]'
                  )}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white">Obfuscated (Cipher)</p>
                  <p className="text-[11px] text-[#666A73]">
                    Serves cipher-obfuscated Lua; your editable source stays clean here.
                  </p>
                </div>
              </div>
              <Switch
                checked={isObfuscatedDraft}
                onCheckedChange={setIsObfuscatedDraft}
                aria-label="Enable cipher obfuscation for hosted script"
              />
            </div>
          </div>

          {/* Generated Loadstring & Raw URL Box */}
          <div className="rounded-xl bg-[#08090B] border border-[#24262B] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F2F1ED]">Loadstring Snippet</span>
              <div className="flex flex-wrap items-center gap-2">
                {liveRawUrl && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void copyText(liveRawUrl, 'raw-url', 'Raw URL')}
                    >
                      {copiedKey === 'raw-url' ? (
                        <Check className="w-3.5 h-3.5 text-[#F2F1ED]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy Raw URL</span>
                    </Button>
                    {selectedId && !isDirty && (
                      <a
                        href={`/raw/${encodeURIComponent(selectedItem?.slug || cleanSlugPreview)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#141518] border border-[#24262B] text-xs font-medium text-[#F2F1ED] hover:text-white hover:border-[#383B42] transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Raw</span>
                      </a>
                    )}
                    <Button
                      variant="premium"
                      size="sm"
                      onClick={() => void copyText(liveLoadstring, 'main-ls', 'Loadstring')}
                    >
                      {copiedKey === 'main-ls' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy Loadstring</span>
                    </Button>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-lg bg-[#141518] border border-[#24262B] px-3 py-2.5 font-mono text-xs text-[#F2F1ED] break-all select-all">
              {liveLoadstring || 'Enter a custom slug above to generate your loadstring.'}
            </div>
          </div>

          {/* Code / Plain Text Editor Toggle */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-[#08090B] border border-[#24262B] p-0.5">
                <button
                  type="button"
                  onClick={() => setEditorMode('lua')}
                  disabled={forcePlainEditor}
                  className={cn(
                    'px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                    editorMode === 'lua' && !forcePlainEditor
                      ? 'bg-[#141518] text-white'
                      : 'text-[#666A73] hover:text-[#F2F1ED]'
                  )}
                >
                  Lua Editor
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('text')}
                  className={cn(
                    'px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
                    editorMode === 'text' || forcePlainEditor
                      ? 'bg-[#141518] text-white'
                      : 'text-[#666A73] hover:text-[#F2F1ED]'
                  )}
                >
                  Plain Text
                </button>
              </div>

              <span
                className={cn(
                  'text-[11px] font-mono tabular-nums',
                  isOversized ? 'text-[#B51F32]' : 'text-[#666A73]'
                )}
              >
                {formatBytes(contentBytes)} / 20.00 MB
                {forcePlainEditor ? ' (plain mode for large file)' : ''}
              </span>
            </div>

            {editorMode === 'lua' && !forcePlainEditor ? (
              <LuaCodeEditor
                value={contentDraft}
                onChange={setContentDraft}
                dirty={isDirty}
                maxBytes={MAX_SCRIPT_BYTES}
                filename={cleanSlugPreview ? `${cleanSlugPreview}.lua` : 'script.lua'}
                onCopySuccess={() => toast({ type: 'success', title: 'Code Copied' })}
              />
            ) : (
              <textarea
                value={contentDraft}
                onChange={(e) => setContentDraft(e.target.value)}
                spellCheck={false}
                placeholder="Paste raw Lua code or plain text here..."
                aria-label="Raw hosted script content"
                className="w-full h-[420px] rounded-2xl bg-[#08090B] border border-[#24262B] p-4 font-mono text-xs leading-6 text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#666A73] resize-y"
              />
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#24262B]">
            <div>
              {selectedItem ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setConfirmDeleteTarget(selectedItem)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </Button>
              ) : (
                <span className="text-xs text-[#666A73]">
                  Served as{' '}
                  {isObfuscatedDraft ? 'cipher-obfuscated Lua' : 'raw UTF-8 text'}{' '}
                  {isProtectedDraft ? 'to Roblox executors only.' : 'with CORS enabled.'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isDirty && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setSlugDraft(savedSnapshot.slug);
                    setTitleDraft(savedSnapshot.title);
                    setDescDraft(savedSnapshot.description);
                    setContentDraft(savedSnapshot.content);
                    setEnabledDraft(savedSnapshot.enabled);
                    setIsProtectedDraft(savedSnapshot.isProtected);
                    setIsObfuscatedDraft(savedSnapshot.isObfuscated);
                  }}
                >
                  Revert
                </Button>
              )}
              <Button
                variant="premium"
                size="md"
                loading={saving}
                loadingText="Publishing..."
                disabled={isOversized}
                onClick={() => void handleSave()}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{selectedId ? 'Save & Publish' : 'Create & Host'}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmationModal
        open={Boolean(confirmDeleteTarget)}
        onClose={() => setConfirmDeleteTarget(null)}
        title="Delete Hosted Script?"
        description={
          confirmDeleteTarget
            ? `This permanently deletes /raw/${confirmDeleteTarget.slug}. Any loadstring pointing to it will stop working immediately.`
            : ''
        }
        confirmLabel="Delete Script"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
