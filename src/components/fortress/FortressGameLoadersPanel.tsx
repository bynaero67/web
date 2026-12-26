import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FolderTree,
  Gamepad2,
  Lock,
  RefreshCw,
  Save,
  Shield,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { Button } from '../ui/Button';
import { SearchBar } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { LuaCodeEditor } from './LuaCodeEditor';

interface EndpointLoaderItem {
  id: string;
  kind: 'game' | 'tool';
  name: string;
  slug: string;
  aliases: string[];
  routePath: string;
  fullUrl: string;
  loadstring: string;
  placeId: number;
  category: string;
  description: string;
  enabled: boolean;
  isProtected: boolean;
  isObfuscated: boolean;
  sizeBytes: number;
  checksum: string;
  hitCount: number;
  hasCustomScript: boolean;
  updatedAt: string | null;
  content?: string;
}

const MAX_BYTES = 20 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FortressGameLoadersPanel() {
  const [games, setGames] = useState<EndpointLoaderItem[]>([]);
  const [tools, setTools] = useState<EndpointLoaderItem[]>([]);
  const [origin, setOrigin] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'games' | 'tools'>('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [contentDraft, setContentDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [protectedDraft, setProtectedDraft] = useState(true);
  const [obfuscatedDraft, setObfuscatedDraft] = useState(false);

  const [baseline, setBaseline] = useState<{
    content: string;
    enabled: boolean;
    isProtected: boolean;
    isObfuscated: boolean;
  }>({
    content: '',
    enabled: true,
    isProtected: true,
    isObfuscated: false,
  });

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { toast } = useToast();

  const allItems = useMemo(() => [...games, ...tools], [games, tools]);
  const selectedItem = useMemo(
    () => allItems.find((i) => i.id === selectedId) ?? null,
    [allItems, selectedId]
  );

  const dirty =
    Boolean(selectedItem) &&
    (contentDraft !== baseline.content ||
      enabledDraft !== baseline.enabled ||
      protectedDraft !== baseline.isProtected ||
      obfuscatedDraft !== baseline.isObfuscated);

  const selectEndpoint = useCallback(
    async (id: string) => {
      setSelectedId(id);
      setLoadingDetail(true);
      const res = await apiFetch<{ item?: EndpointLoaderItem; error?: string }>(
        `/api/fortress/game-loaders/${encodeURIComponent(id)}`
      );
      setLoadingDetail(false);
      if (res.ok && res.data.item) {
        const it = res.data.item;
        const code = it.content ?? '';
        setContentDraft(code);
        setEnabledDraft(it.enabled);
        setProtectedDraft(it.isProtected);
        setObfuscatedDraft(it.isObfuscated);
        setBaseline({
          content: code,
          enabled: it.enabled,
          isProtected: it.isProtected,
          isObfuscated: it.isObfuscated,
        });
      } else {
        toast({
          type: 'error',
          title: 'Failed to Load Script',
          description: res.data?.error || 'Could not fetch endpoint script.',
        });
      }
    },
    [toast]
  );

  const loadList = useCallback(async () => {
    setLoadingList(true);
    const res = await apiFetch<{
      origin?: string;
      games?: EndpointLoaderItem[];
      tools?: EndpointLoaderItem[];
      error?: string;
    }>('/api/fortress/game-loaders');
    setLoadingList(false);
    if (res.ok) {
      const nextGames = res.data.games ?? [];
      const nextTools = res.data.tools ?? [];
      setGames(nextGames);
      setTools(nextTools);
      if (res.data.origin) setOrigin(res.data.origin);
      if (!selectedId) {
        const first = nextGames[0] ?? nextTools[0];
        if (first) {
          void selectEndpoint(first.id);
        }
      }
    } else {
      toast({
        type: 'error',
        title: 'Directory Load Failed',
        description: res.data?.error || 'Unable to fetch game and tool loaders.',
      });
    }
  }, [selectedId, selectEndpoint, toast]);

  useEffect(() => {
    void loadList();
  }, []);

  const handleSave = useCallback(async () => {
    if (!selectedItem) return;
    if (!contentDraft.trim()) {
      toast({
        type: 'error',
        title: 'Empty Script',
        description: 'Enter Lua code before saving.',
      });
      return;
    }
    if (new Blob([contentDraft]).size > MAX_BYTES) {
      toast({
        type: 'error',
        title: 'Exceeds 20 MB Limit',
        description: 'Trim this script below 20 MB before saving.',
      });
      return;
    }
    setSaving(true);
    const res = await apiFetch<{ item?: EndpointLoaderItem; error?: string }>(
      `/api/fortress/game-loaders/${encodeURIComponent(selectedItem.id)}`,
      {
        method: 'PUT',
        timeoutMs: 120_000,
        body: JSON.stringify({
          content: contentDraft,
          enabled: enabledDraft,
          isProtected: protectedDraft,
          isObfuscated: obfuscatedDraft,
        }),
      }
    );
    setSaving(false);
    if (res.ok && res.data.item) {
      const saved = res.data.item;
      setBaseline({
        content: saved.content ?? contentDraft,
        enabled: saved.enabled,
        isProtected: saved.isProtected,
        isObfuscated: saved.isObfuscated,
      });
      const updater = (list: EndpointLoaderItem[]) =>
        list.map((entry) => (entry.id === saved.id ? { ...entry, ...saved } : entry));
      if (saved.kind === 'tool') {
        setTools(updater);
      } else {
        setGames(updater);
      }
      toast({
        type: 'success',
        title: `${saved.name} Saved`,
        description: `Live at ${saved.routePath}`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Could not save endpoint script.',
      });
    }
  }, [contentDraft, enabledDraft, obfuscatedDraft, protectedDraft, selectedItem, toast]);

  const handleCopy = async (value: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast({ type: 'success', title: `${label} Copied` });
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      toast({ type: 'error', title: 'Clipboard Unavailable' });
    }
  };

  const q = search.trim().toLowerCase();
  const filteredGames = useMemo(
    () =>
      activeTab === 'tools'
        ? []
        : games.filter(
            (g) =>
              !q ||
              g.name.toLowerCase().includes(q) ||
              g.slug.toLowerCase().includes(q) ||
              g.routePath.toLowerCase().includes(q)
          ),
    [activeTab, games, q]
  );

  const filteredTools = useMemo(
    () =>
      activeTab === 'games'
        ? []
        : tools.filter(
            (t) =>
              !q ||
              t.name.toLowerCase().includes(q) ||
              t.slug.toLowerCase().includes(q) ||
              t.routePath.toLowerCase().includes(q)
          ),
    [activeTab, q, tools]
  );

  const renderRow = (item: EndpointLoaderItem) => {
    const active = item.id === selectedId;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => void selectEndpoint(item.id)}
        className={cn(
          'w-full text-left px-3.5 py-3 border transition-colors cursor-pointer rounded-none',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]',
          active
            ? 'bg-[#1B1D21] border-[#F2F1ED]/70 text-[#F2F1ED]'
            : 'bg-[#0D0E10] border-[#24262B] text-[#D8D8D5] hover:border-[#383B42] hover:bg-[#141518]'
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {item.kind === 'tool' ? (
              item.id === 'naero-explorer' ? (
                <FolderTree className="w-3.5 h-3.5 shrink-0 text-[#B51F32]" />
              ) : (
                <Eye className="w-3.5 h-3.5 shrink-0 text-[#B51F32]" />
              )
            ) : (
              <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-[#92949A]" />
            )}
            <span className="text-xs font-medium truncate">{item.name}</span>
          </div>
          <span
            className={cn(
              'font-mono text-[9px] uppercase tracking-[0.14em] px-1.5 py-0.5 border shrink-0',
              item.enabled
                ? 'border-[#383B42] text-[#F2F1ED]'
                : 'border-[#801C2B] text-[#B51F32]'
            )}
          >
            {item.enabled ? (item.hasCustomScript ? 'Live' : 'Stub') : 'Off'}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[#92949A]">
          <span className="truncate">{item.routePath}</span>
          <span className="shrink-0 tabular-nums">{item.hitCount} hits</span>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#141518] border border-[#24262B] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#92949A]">
            Endpoint Directory
          </p>
          <h2 className="font-display text-lg font-semibold text-[#F2F1ED] mt-1">
            Game &amp; Tool Loaders
          </h2>
          <p className="text-xs text-[#92949A] mt-1 leading-relaxed">
            Each game serves from <code className="text-[#F2F1ED]">/api/&lt;gamename&gt;</code> and
            tools live in their own directory at{' '}
            <code className="text-[#F2F1ED]">/api/tools/&lt;toolname&gt;</code>. Edit any script
            below to update it immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            loading={loadingList}
            onClick={() => void loadList()}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void handleCopy(
                `${origin || window.location.origin}/api/tools`,
                'tools-dir',
                'Tools Directory URL'
              )
            }
          >
            {copiedKey === 'tools-dir' ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>Copy /api/tools</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Directory Sidebar: Games + Tools */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[#141518] border border-[#24262B] p-4 space-y-3">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder="Filter games or tools..."
              ariaLabel="Filter game and tool endpoints"
            />
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${allItems.length})` },
                  { id: 'games', label: `Games (${games.length})` },
                  { id: 'tools', label: `Tools (${tools.length})` },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  variant={activeTab === tab.id ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setActiveTab(tab.id)}
                  className="px-2"
                >
                  <span>{tab.label}</span>
                </Button>
              ))}
            </div>
          </div>

          {loadingList && allItems.length === 0 ? (
            <div className="bg-[#141518] border border-[#24262B] p-6 text-xs text-[#92949A] font-mono">
              Loading directory...
            </div>
          ) : (
            <div className="space-y-4">
              {filteredGames.length > 0 && (
                <div className="bg-[#141518] border border-[#24262B] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#F2F1ED]">
                      <Gamepad2 className="w-3.5 h-3.5 text-[#92949A]" />
                      <span>Games (/api/)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                      {filteredGames.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">{filteredGames.map(renderRow)}</div>
                </div>
              )}

              {filteredTools.length > 0 && (
                <div className="bg-[#141518] border border-[#24262B] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#F2F1ED]">
                      <Wrench className="w-3.5 h-3.5 text-[#B51F32]" />
                      <span>Tools (/api/tools/)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                      {filteredTools.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">{filteredTools.map(renderRow)}</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Editor Pane */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
          {!selectedItem ? (
            <div className="bg-[#141518] border border-[#24262B] p-12 text-center">
              <p className="font-display text-sm font-medium text-[#F2F1ED]">
                Select a game or tool from the directory
              </p>
              <p className="text-xs text-[#92949A] mt-1">
                Every entry has its own live endpoint, protection toggles, and Lua editor.
              </p>
            </div>
          ) : (
            <>
              <div className="bg-[#141518] border border-[#24262B] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-semibold text-[#F2F1ED]">
                        {selectedItem.name}
                      </h3>
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] px-2 py-0.5 bg-[#08090B] border border-[#383B42] text-[#D8D8D5]">
                        {selectedItem.kind === 'tool' ? 'Tool' : selectedItem.category}
                      </span>
                      {selectedItem.placeId > 0 && (
                        <span className="font-mono text-[10px] text-[#666A73]">
                          Place ID {selectedItem.placeId}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#92949A] mt-1">{selectedItem.description}</p>
                    {selectedItem.aliases.length > 0 && (
                      <p className="font-mono text-[10px] text-[#666A73] mt-1">
                        Aliases:{' '}
                        {selectedItem.aliases
                          .map((a) =>
                            selectedItem.kind === 'tool' ? `/api/tools/${a}` : `/api/${a}`
                          )
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={saving}
                      loadingText="Saving..."
                      disabled={loadingDetail || !dirty}
                      onClick={() => void handleSave()}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Endpoint</span>
                    </Button>
                  </div>
                </div>

                {/* Live Endpoint & Loadstring Bar */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-[#08090B] border border-[#24262B] p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#666A73]">
                        Endpoint URL
                      </p>
                      <code className="block font-mono text-[11px] text-[#F2F1ED] truncate mt-0.5">
                        {selectedItem.routePath}
                      </code>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void handleCopy(selectedItem.fullUrl, `url-${selectedItem.id}`, 'Endpoint URL')
                      }
                    >
                      {copiedKey === `url-${selectedItem.id}` ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy</span>
                    </Button>
                  </div>

                  <div className="bg-[#08090B] border border-[#24262B] p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#666A73]">
                        Loadstring
                      </p>
                      <code className="block font-mono text-[11px] text-[#F2F1ED] truncate mt-0.5">
                        {selectedItem.loadstring}
                      </code>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void handleCopy(
                          selectedItem.loadstring,
                          `ls-${selectedItem.id}`,
                          'Loadstring'
                        )
                      }
                    >
                      {copiedKey === `ls-${selectedItem.id}` ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>Copy</span>
                    </Button>
                  </div>
                </div>

                {/* Protection & Status Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="bg-[#0D0E10] border border-[#24262B] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-[#F2F1ED]">Enabled</p>
                      <p className="text-[10px] text-[#666A73]">Serve live requests</p>
                    </div>
                    <Switch checked={enabledDraft} onCheckedChange={setEnabledDraft} />
                  </div>
                  <div className="bg-[#0D0E10] border border-[#24262B] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Lock className="w-3.5 h-3.5 text-[#92949A] mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-medium text-[#F2F1ED]">Protect</p>
                        <p className="text-[10px] text-[#666A73]">Block browsers/scrapers</p>
                      </div>
                    </div>
                    <Switch checked={protectedDraft} onCheckedChange={setProtectedDraft} />
                  </div>
                  <div className="bg-[#0D0E10] border border-[#24262B] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <Shield className="w-3.5 h-3.5 text-[#92949A] mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-medium text-[#F2F1ED]">Obfuscate</p>
                        <p className="text-[10px] text-[#666A73]">Cipher Extreme output</p>
                      </div>
                    </div>
                    <Switch checked={obfuscatedDraft} onCheckedChange={setObfuscatedDraft} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#666A73] border-t border-[#24262B] pt-3">
                  <span>
                    Size: {formatBytes(selectedItem.sizeBytes)} · Checksum:{' '}
                    {selectedItem.checksum.slice(0, 12)} · Hits: {selectedItem.hitCount}
                  </span>
                  <span>
                    {dirty
                      ? 'Unsaved changes'
                      : selectedItem.hasCustomScript
                        ? 'Custom script live'
                        : 'Using starter stub'}
                  </span>
                </div>
              </div>

              {loadingDetail ? (
                <div className="bg-[#141518] border border-[#24262B] h-[480px] flex items-center justify-center text-xs font-mono text-[#92949A]">
                  Loading script source...
                </div>
              ) : (
                <LuaCodeEditor
                  value={contentDraft}
                  onChange={setContentDraft}
                  dirty={dirty}
                  filename={`${selectedItem.slug}.luau`}
                  heightClass="h-[480px]"
                  maxBytes={MAX_BYTES}
                  showOutlineDefault={false}
                  onSave={() => void handleSave()}
                  onCopySuccess={() => toast({ type: 'success', title: 'Script code copied' })}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
