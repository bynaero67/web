import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  Globe,
  Link2,
  Lock,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  CopyPlus,
  PenLine,
  Shield,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import {
  formatExpiryRemaining,
  formatPasteBytes,
  formatRelativeTime,
  getPasteLanguageLabel,
  sanitizeDownloadFilename,
  type PasteLibraryStatsDto,
  type PasteSummaryDto,
  type PasteVisibility,
} from '../../lib/pastebin';
import type { NaeroUser } from '../../types/naero';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import {
  DeletePasteModal,
  RenamePasteModal,
  VisibilityPasteModal,
} from './PastebinModals';

interface PastebinDashboardProps {
  user: NaeroUser | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onCreateNew: () => void;
  onOpenExplore: () => void;
  onOpenPaste: (slug: string) => void;
  onEditPaste: (id: string) => void;
}

const VIS_FILTERS: Array<{ id: PasteVisibility | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'public', label: 'Public' },
  { id: 'unlisted', label: 'Unlisted' },
  { id: 'private', label: 'Private' },
];

const SORT_OPTIONS: Array<{ id: 'newest' | 'oldest' | 'az' | 'updated'; label: string }> = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'az', label: 'A–Z' },
  { id: 'updated', label: 'Recently Updated' },
];

function VisibilityMeta({ visibility }: { visibility: PasteVisibility }) {
  if (visibility === 'public') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#D8D8D5]">
        <Globe className="w-3 h-3 text-[#92949A]" aria-hidden="true" />
        Public
      </span>
    );
  }
  if (visibility === 'unlisted') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#D8D8D5]">
        <Link2 className="w-3 h-3 text-[#92949A]" aria-hidden="true" />
        Unlisted
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#F2F1ED]">
      <Lock className="w-3 h-3 text-[#B51F32]" aria-hidden="true" />
      Private
    </span>
  );
}

function triggerDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PastebinDashboard({
  user,
  onOpenAuth,
  onCreateNew,
  onOpenExplore,
  onOpenPaste,
  onEditPaste,
}: PastebinDashboardProps) {
  const { toast } = useToast();
  const [pastes, setPastes] = useState<PasteSummaryDto[]>([]);
  const [stats, setStats] = useState<PasteLibraryStatsDto>({
    total: 0,
    publicCount: 0,
    unlistedCount: 0,
    privateCount: 0,
  });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<PasteVisibility | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'az' | 'updated'>('newest');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PasteSummaryDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PasteSummaryDto | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [visTarget, setVisTarget] = useState<PasteSummaryDto | null>(null);
  const [updatingVis, setUpdatingVis] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpenId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpenId]);

  const fetchLibrary = async (q: string, vis: PasteVisibility | 'all', sort: string) => {
    if (!user) return;
    setLoading(true);
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (vis !== 'all') params.set('visibility', vis);
    params.set('sort', sort);
    const res = await apiFetch<{
      pastes?: PasteSummaryDto[];
      stats?: PasteLibraryStatsDto;
      error?: string;
    }>(`/api/pastes?${params.toString()}`);
    if (res.ok && res.data.pastes) {
      setPastes(res.data.pastes);
      if (res.data.stats) setStats(res.data.stats);
    } else if (!res.ok) {
      toast({
        type: 'error',
        title: 'Could Not Load Library',
        description: res.data?.error || 'Unable to fetch your pastes right now.',
      });
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void fetchLibrary(search, visibilityFilter, sortBy);
    }, search ? 180 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, search, visibilityFilter, sortBy]);

  const handleCopyCode = async (paste: PasteSummaryDto) => {
    const res = await apiFetch<{ paste?: { content: string }; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}?trackView=false`
    );
    if (!res.ok || !res.data.paste) {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: res.data?.error || 'Unable to fetch paste contents.',
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(res.data.paste.content);
      setCopiedId(paste.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === paste.id ? null : prev)), 1600);
      void apiFetch(`/api/pastes/${encodeURIComponent(paste.id)}/copy`, { method: 'POST' });
      toast({
        type: 'success',
        title: 'Code Copied',
        description: `Copied "${paste.title}" to your clipboard.`,
      });
    } catch {
      toast({
        type: 'error',
        title: 'Clipboard Unavailable',
        description: 'Open the paste to copy it manually.',
      });
    }
  };

  const handleCopyUrl = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ type: 'success', title: `${label} Copied`, description: url });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Could not write to clipboard.' });
    }
  };

  const handleDownload = async (paste: PasteSummaryDto) => {
    const res = await apiFetch<{ paste?: { content: string }; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}?trackView=false`
    );
    if (!res.ok || !res.data.paste) {
      toast({
        type: 'error',
        title: 'Download Failed',
        description: res.data?.error || 'Could not load paste content.',
      });
      return;
    }
    triggerDownload(sanitizeDownloadFilename(paste.title, paste.language), res.data.paste.content);
  };

  const handleDuplicate = async (paste: PasteSummaryDto) => {
    setMenuOpenId(null);
    const res = await apiFetch<{ paste?: PasteSummaryDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.id)}/duplicate`,
      { method: 'POST' }
    );
    if (res.ok && res.data.paste) {
      toast({
        type: 'success',
        title: 'Paste Duplicated',
        description: `Created "${res.data.paste.title}".`,
      });
      void fetchLibrary(search, visibilityFilter, sortBy);
    } else {
      toast({
        type: 'error',
        title: 'Duplicate Failed',
        description: res.data?.error || 'Unable to duplicate paste.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/pastes/${encodeURIComponent(deleteTarget.id)}`,
      { method: 'DELETE' }
    );
    setDeleting(false);
    if (res.ok) {
      toast({
        type: 'success',
        title: 'Paste Deleted',
        description: `"${deleteTarget.title}" was permanently removed.`,
      });
      setDeleteTarget(null);
      void fetchLibrary(search, visibilityFilter, sortBy);
    } else {
      toast({
        type: 'error',
        title: 'Delete Failed',
        description: res.data?.error || 'Unable to delete this paste.',
      });
    }
  };

  const handleConfirmRename = async (nextTitle: string) => {
    if (!renameTarget) return;
    setRenaming(true);
    const res = await apiFetch<{ paste?: PasteSummaryDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(renameTarget.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title: nextTitle, language: renameTarget.language }),
      }
    );
    setRenaming(false);
    if (res.ok && res.data.paste) {
      toast({
        type: 'success',
        title: 'Paste Renamed',
        description: `Updated title to "${res.data.paste.title}".`,
      });
      setRenameTarget(null);
      void fetchLibrary(search, visibilityFilter, sortBy);
    } else {
      toast({
        type: 'error',
        title: 'Rename Failed',
        description: res.data?.error || 'Could not rename paste.',
      });
    }
  };

  const handleConfirmVisibility = async (nextVisibility: PasteVisibility) => {
    if (!visTarget) return;
    setUpdatingVis(true);
    const res = await apiFetch<{ paste?: PasteSummaryDto; error?: string }>(
      `/api/pastes/${encodeURIComponent(visTarget.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ visibility: nextVisibility }),
      }
    );
    setUpdatingVis(false);
    if (res.ok && res.data.paste) {
      toast({
        type: 'success',
        title: 'Visibility Updated',
        description: `"${visTarget.title}" is now ${nextVisibility}.`,
      });
      setVisTarget(null);
      void fetchLibrary(search, visibilityFilter, sortBy);
    } else {
      toast({
        type: 'error',
        title: 'Update Failed',
        description: res.data?.error || 'Could not update visibility.',
      });
    }
  };

  if (!user) {
    return (
      <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-8 sm:p-12 text-center space-y-5">
        <div className="w-12 h-12 mx-auto flex items-center justify-center bg-[#141518] border border-[#383B42]">
          <FileCode2 className="w-5 h-5 text-[#B51F32]" aria-hidden="true" />
        </div>
        <div className="space-y-2 max-w-md mx-auto">
          <h2 className="font-display text-2xl font-medium tracking-tight text-[#F2F1ED]">
            Your Code Library
          </h2>
          <p className="text-sm text-[#92949A] leading-relaxed">
            Sign in to create, edit, and host public, unlisted, or private code snippets with
            dedicated raw URLs.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button variant="primary" size="lg" onClick={() => onOpenAuth('login')}>
            Sign In to Create Pastes
          </Button>
          <Button variant="secondary" size="lg" onClick={onOpenExplore}>
            Browse Public Explorer
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#24262B]">
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#666A73]">
            Naero Pastebin · Personal Workspace
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F1ED]">
            Your Code Library
          </h1>
          <p className="text-sm text-[#92949A]">
            Host scripts, share links, and serve clean raw text from{' '}
            <span className="font-mono text-[#D8D8D5]">/raw/:slug</span>.
          </p>
        </div>
        <Button variant="primary" size="lg" onClick={onCreateNew} className="shrink-0">
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Create Paste</span>
        </Button>
      </div>

      {/* Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#666A73]">
            Total Pastes
          </p>
          <p className="mt-2 font-display text-3xl font-semibold text-[#F2F1ED] tabular-nums">
            {stats.total}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[#92949A] tabular-nums">
            {stats.unlistedCount} unlisted
          </p>
        </div>
        <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#666A73]">
            Public Pastes
          </p>
          <p className="mt-2 font-display text-3xl font-semibold text-[#F2F1ED] tabular-nums">
            {stats.publicCount}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[#92949A]">
            Listed in Explorer
          </p>
        </div>
        <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#666A73]">
            Private Pastes
          </p>
          <p className="mt-2 font-display text-3xl font-semibold text-[#F2F1ED] tabular-nums">
            {stats.privateCount}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[#92949A]">
            Owner-only access
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="rounded-xl bg-[#141518] border border-[#24262B] p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-[#666A73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search your pastes by title, language, or code..."
            className="w-full h-10 pl-9 pr-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] placeholder-[#666A73] outline-none transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[#383B42] bg-[#08090B]">
            {VIS_FILTERS.map((f) => {
              const active = visibilityFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setVisibilityFilter(f.id)}
                  className={cn(
                    'h-10 px-3 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-[#F2F1ED] text-[#08090B] font-medium'
                      : 'text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21]'
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sort pastes"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'newest' | 'oldest' | 'az' | 'updated')
            }
            className="h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none font-mono text-[11px] uppercase tracking-[0.1em] text-[#F2F1ED] outline-none cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Paste List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5 space-y-4 animate-pulse"
            >
              <div className="h-4 w-2/3 bg-[#1B1D21]" />
              <div className="h-3 w-1/3 bg-[#1B1D21]" />
              <div className="h-16 w-full bg-[#141518]" />
              <div className="flex gap-2">
                <div className="h-8 w-20 bg-[#1B1D21]" />
                <div className="h-8 w-20 bg-[#1B1D21]" />
              </div>
            </div>
          ))}
        </div>
      ) : pastes.length === 0 ? (
        <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-10 text-center space-y-4">
          <Code2 className="w-6 h-6 text-[#666A73] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-display text-lg text-[#F2F1ED]">
              {search || visibilityFilter !== 'all'
                ? 'No matching pastes found'
                : 'Your library is empty'}
            </p>
            <p className="text-xs text-[#92949A]">
              {search || visibilityFilter !== 'all'
                ? 'Try clearing your search or switching visibility filters.'
                : 'Create your first snippet to get a shareable URL and clean raw text endpoint.'}
            </p>
          </div>
          <Button variant="primary" size="md" onClick={onCreateNew}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Create Paste</span>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pastes.map((paste) => {
            const origin = window.location.origin;
            const pasteUrl = `${origin}/paste/${paste.rawSlug}`;
            const rawUrl = `${origin}/raw/${paste.rawSlug}`;
            const menuOpen = menuOpenId === paste.id;

            return (
              <div
                key={paste.id}
                className="group relative rounded-xl bg-[#0D0E10] border border-[#24262B] hover:border-[#383B42] transition-colors flex flex-col"
              >
                <div className="p-5 flex-1 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenPaste(paste.rawSlug)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <h3 className="font-display text-base font-medium text-[#F2F1ED] group-hover:text-white truncate">
                        {paste.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#D8D8D5] bg-[#1B1D21] border border-[#24262B] px-2 py-0.5">
                          {getPasteLanguageLabel(paste.language)}
                        </span>
                        <VisibilityMeta visibility={paste.visibility} />
                        <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                          {formatRelativeTime(paste.createdAt)}
                        </span>
                      </div>
                    </button>

                    <div
                      className="relative shrink-0"
                      ref={menuOpen ? menuContainerRef : undefined}
                    >
                      <Button
                        variant="icon"
                        size="sm"
                        aria-label={`More options for ${paste.title}`}
                        onClick={() => setMenuOpenId(menuOpen ? null : paste.id)}
                      >
                        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                      </Button>

                      {menuOpen && (
                        <div className="absolute right-0 top-full mt-1.5 w-48 z-30 bg-[#141518] border border-[#383B42] shadow-[0_18px_48px_rgba(0,0,0,0.92)] py-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              onEditPaste(paste.id);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Edit Paste
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              void handleCopyUrl(pasteUrl, 'Paste URL');
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Copy Paste URL
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              void handleCopyUrl(rawUrl, 'Raw URL');
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Copy Raw URL
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              void handleDownload(paste);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Download
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setRenameTarget(paste);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <PenLine className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setVisTarget(paste);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Visibility
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(paste)}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#D8D8D5] hover:bg-[#1B1D21] hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <CopyPlus className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                            Duplicate
                          </button>
                          <div className="my-1 border-t border-[#24262B]" />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setDeleteTarget(paste);
                            }}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#B51F32] hover:bg-[#801C2B]/25 hover:text-[#F2F1ED] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Preview */}
                  <button
                    type="button"
                    onClick={() => onOpenPaste(paste.rawSlug)}
                    className="w-full text-left block rounded-lg bg-[#08090B] border border-[#24262B] px-3 py-2.5 overflow-hidden cursor-pointer hover:border-[#383B42] transition-colors"
                  >
                    <pre className="font-mono text-[11px] leading-[1.55] text-[#92949A] whitespace-pre overflow-hidden text-ellipsis max-h-[54px]">
                      {paste.preview || '-- Empty snippet'}
                    </pre>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#666A73] tabular-nums">
                    <span>
                      {paste.lineCount} lines · {formatPasteBytes(paste.sizeBytes)}
                    </span>
                    <span className="inline-flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        {paste.views}
                      </span>
                      {paste.expiresAt && <span>{formatExpiryRemaining(paste.expiresAt)}</span>}
                    </span>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="px-5 py-3 border-t border-[#24262B] bg-[#141518]/60 rounded-b-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleCopyCode(paste)}
                    >
                      {copiedId === paste.id ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedId === paste.id ? 'Copied' : 'Copy'}</span>
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onOpenPaste(paste.rawSlug)}
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </Button>
                  </div>
                  <a
                    href={rawUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] hover:text-[#F2F1ED] transition-colors"
                  >
                    /raw/{paste.rawSlug}
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DeletePasteModal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.title || ''}
        deleting={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
      <RenamePasteModal
        open={Boolean(renameTarget)}
        initialTitle={renameTarget?.title || ''}
        saving={renaming}
        onClose={() => setRenameTarget(null)}
        onConfirm={(nextTitle) => void handleConfirmRename(nextTitle)}
      />
      <VisibilityPasteModal
        open={Boolean(visTarget)}
        currentVisibility={visTarget?.visibility || 'public'}
        saving={updatingVis}
        onClose={() => setVisTarget(null)}
        onConfirm={(nextVis) => void handleConfirmVisibility(nextVis)}
      />
    </div>
  );
}
