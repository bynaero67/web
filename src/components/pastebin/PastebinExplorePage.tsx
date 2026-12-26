import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Flame,
  Search,
  TrendingUp,
  User,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import {
  formatPasteBytes,
  formatRelativeTime,
  getPasteLanguageLabel,
  type PasteLanguageId,
  type PasteSummaryDto,
  type PopularLanguageDto,
} from '../../lib/pastebin';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';

interface PastebinExplorePageProps {
  onOpenPaste: (slug: string) => void;
  onCreateNew: () => void;
}

const EXPLORE_SORTS: Array<{ id: 'trending' | 'recent' | 'views'; label: string; Icon: typeof Flame }> = [
  { id: 'trending', label: 'Trending', Icon: Flame },
  { id: 'recent', label: 'Recent', Icon: Clock },
  { id: 'views', label: 'Most Viewed', Icon: TrendingUp },
];

export function PastebinExplorePage({ onOpenPaste, onCreateNew }: PastebinExplorePageProps) {
  const { toast } = useToast();
  const [pastes, setPastes] = useState<PasteSummaryDto[]>([]);
  const [popularLanguages, setPopularLanguages] = useState<PopularLanguageDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState<PasteLanguageId | 'all'>('all');
  const [sortBy, setSortBy] = useState<'trending' | 'recent' | 'views'>('trending');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const load = async () => {
        setLoading(true);
        const params = new URLSearchParams();
        if (search.trim()) params.set('q', search.trim());
        if (languageFilter !== 'all') params.set('language', languageFilter);
        params.set('sort', sortBy);
        params.set('limit', '60');
        const res = await apiFetch<{
          pastes?: PasteSummaryDto[];
          popularLanguages?: PopularLanguageDto[];
          total?: number;
          error?: string;
        }>(`/api/pastes/public?${params.toString()}`);
        if (!active) return;
        if (res.ok && res.data.pastes) {
          setPastes(res.data.pastes);
          setPopularLanguages(res.data.popularLanguages || []);
          setTotal(Number(res.data.total || res.data.pastes.length));
        } else if (!res.ok) {
          toast({
            type: 'error',
            title: 'Explore Unavailable',
            description: res.data?.error || 'Could not load public pastes.',
          });
        }
        setLoading(false);
      };
      void load();
    }, search ? 180 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, languageFilter, sortBy, toast]);

  const handleCopyCode = async (paste: PasteSummaryDto) => {
    const res = await apiFetch<{ paste?: { content: string }; error?: string }>(
      `/api/pastes/${encodeURIComponent(paste.rawSlug)}?trackView=false`
    );
    if (!res.ok || !res.data.paste) {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: res.data?.error || 'Could not fetch paste content.',
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(res.data.paste.content);
      setCopiedId(paste.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === paste.id ? null : prev)), 1500);
      void apiFetch(`/api/pastes/${encodeURIComponent(paste.id)}/copy`, { method: 'POST' });
      toast({
        type: 'success',
        title: 'Code Copied',
        description: `Copied "${paste.title}" to your clipboard.`,
      });
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Clipboard unavailable.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#24262B]">
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#666A73]">
            Community Index · Public Pastes Only
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F2F1ED]">
            Public Paste Explorer
          </h1>
          <p className="text-sm text-[#92949A]">
            {total} public {total === 1 ? 'paste' : 'pastes'} indexed. Private and unlisted pastes
            are never shown here.
          </p>
        </div>
        <Button variant="primary" size="md" onClick={onCreateNew}>
          Publish a Paste
        </Button>
      </div>

      {/* Filters */}
      <div className="rounded-xl bg-[#141518] border border-[#24262B] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-[#666A73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search public pastes by title, language, or author..."
              className="w-full h-10 pl-9 pr-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-none text-sm text-[#F2F1ED] placeholder-[#666A73] outline-none transition-colors"
            />
          </div>

          <div className="inline-flex border border-[#383B42] bg-[#08090B] shrink-0">
            {EXPLORE_SORTS.map(({ id, label, Icon }) => {
              const active = sortBy === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSortBy(id)}
                  className={cn(
                    'h-10 px-3 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-[#F2F1ED] text-[#08090B] font-medium'
                      : 'text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21]'
                  )}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Popular Languages */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#24262B]">
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#666A73] mr-1">
            Languages
          </span>
          <button
            type="button"
            onClick={() => setLanguageFilter('all')}
            className={cn(
              'h-7 px-2.5 border font-mono text-[10px] uppercase tracking-[0.12em] transition-colors cursor-pointer',
              languageFilter === 'all'
                ? 'bg-[#F2F1ED] text-[#08090B] border-[#F2F1ED]'
                : 'bg-[#08090B] text-[#92949A] border-[#24262B] hover:border-[#383B42] hover:text-[#F2F1ED]'
            )}
          >
            All
          </button>
          {popularLanguages.map((item) => {
            const active = languageFilter === item.language;
            return (
              <button
                key={item.language}
                type="button"
                onClick={() => setLanguageFilter(active ? 'all' : item.language)}
                className={cn(
                  'h-7 px-2.5 border font-mono text-[10px] uppercase tracking-[0.12em] transition-colors cursor-pointer tabular-nums',
                  active
                    ? 'bg-[#F2F1ED] text-[#08090B] border-[#F2F1ED]'
                    : 'bg-[#08090B] text-[#D8D8D5] border-[#24262B] hover:border-[#383B42]'
                )}
              >
                {getPasteLanguageLabel(item.language)} · {item.count}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-5 space-y-3 animate-pulse"
            >
              <div className="h-4 w-3/4 bg-[#1B1D21]" />
              <div className="h-3 w-1/2 bg-[#1B1D21]" />
              <div className="h-14 w-full bg-[#141518]" />
            </div>
          ))}
        </div>
      ) : pastes.length === 0 ? (
        <div className="rounded-xl bg-[#0D0E10] border border-[#24262B] p-12 text-center space-y-3">
          <Code2 className="w-6 h-6 text-[#666A73] mx-auto" aria-hidden="true" />
          <p className="font-display text-lg text-[#F2F1ED]">No public pastes found</p>
          <p className="text-xs text-[#92949A]">
            {search || languageFilter !== 'all'
              ? 'Try another search query or language filter.'
              : 'Be the first to publish a public snippet on Naero Pastebin.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pastes.map((paste) => {
            const rawUrl = `${window.location.origin}/raw/${paste.rawSlug}`;
            return (
              <div
                key={paste.id}
                className="rounded-xl bg-[#0D0E10] border border-[#24262B] hover:border-[#383B42] transition-colors flex flex-col"
              >
                <div className="p-5 flex-1 space-y-3">
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenPaste(paste.rawSlug)}
                      className="text-left w-full cursor-pointer"
                    >
                      <h3 className="font-display text-base font-medium text-[#F2F1ED] hover:text-white truncate">
                        {paste.title}
                      </h3>
                    </button>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] text-[#92949A]">
                      <span className="inline-flex items-center gap-1 text-[#D8D8D5]">
                        <User className="w-3 h-3 text-[#666A73]" aria-hidden="true" />
                        {paste.author.username}
                      </span>
                      <span className="bg-[#1B1D21] border border-[#24262B] px-1.5 py-0.5 uppercase tracking-[0.1em] text-[#D8D8D5]">
                        {getPasteLanguageLabel(paste.language)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPaste(paste.rawSlug)}
                    className="w-full text-left block rounded-lg bg-[#08090B] border border-[#24262B] px-3 py-2 overflow-hidden cursor-pointer hover:border-[#383B42]"
                  >
                    <pre className="font-mono text-[10.5px] leading-[1.5] text-[#92949A] whitespace-pre overflow-hidden text-ellipsis max-h-[50px]">
                      {paste.preview || '-- Empty'}
                    </pre>
                  </button>

                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#666A73] tabular-nums">
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        {paste.views}
                      </span>
                      <span>{formatPasteBytes(paste.sizeBytes)}</span>
                    </span>
                    <span>{formatRelativeTime(paste.createdAt)}</span>
                  </div>
                </div>

                <div className="px-5 py-3 border-t border-[#24262B] bg-[#141518]/60 rounded-b-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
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
                    className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#92949A] hover:text-[#F2F1ED] transition-colors"
                  >
                    Raw
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
