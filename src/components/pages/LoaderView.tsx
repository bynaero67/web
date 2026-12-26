import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Copy, Link2, Terminal } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';
import { Button } from '../ui/Button';
import { NaeroSkeleton } from '../ui/NaeroFeedback';
import { useToast } from '../ui/Toast';
import { FaqAccordion, NAERO_FAQ_ITEMS } from './FaqView';

interface LoaderResponse {
  url: string;
  loadstring: string;
  version?: string;
  checksum?: string | null;
}

interface LoaderViewProps {
  onNavigate?: (tab: AppTab) => void;
}

export function LoaderView({ onNavigate }: LoaderViewProps) {
  const [data, setData] = useState<LoaderResponse>({
    url: 'naero.cyou/api/loader',
    loadstring: 'loadstring(game:HttpGet("https://naero.cyou/api/loader"))()',
    version: '1.0.0',
    checksum: null,
  });
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [spotlight, setSpotlight] = useState({ x: 50, y: 50, active: false });
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  useEffect(() => {
    let active = true;
    const fetchLoader = async () => {
      const res = await apiFetch<LoaderResponse>('/api/loader?format=json');
      if (!active) return;
      if (res.ok && res.data.loadstring && res.data.url) {
        setData(res.data);
      }
      setLoading(false);
    };
    void fetchLoader();
    return () => {
      active = false;
    };
  }, []);

  const copyLoadstring = useCallback(async () => {
    if (loading) return;
    try {
      await navigator.clipboard.writeText(data.loadstring);
      setCopiedCode(true);
      toast({
        type: 'success',
        title: 'Loadstring Copied',
        description: 'Ready to paste into your Luau executor.',
        dedupeKey: 'loader-copy-toast',
      });
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: 'Select the loadstring line manually to copy.',
        dedupeKey: 'loader-copy-error',
      });
    }
  }, [data.loadstring, loading, toast]);

  const copyEndpointUrl = useCallback(async () => {
    if (loading) return;
    const fullUrl = data.url.startsWith('http') ? data.url : `https://${data.url}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedUrl(true);
      toast({
        type: 'info',
        title: 'Endpoint URL Copied',
        description: fullUrl,
        dedupeKey: 'loader-url-copy',
      });
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: 'Unable to access clipboard.',
        dedupeKey: 'loader-url-copy-error',
      });
    }
  }, [data.url, loading, toast]);

  // Quick keyboard shortcut: press C when not inside an input/textarea
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'c') {
        void copyLoadstring();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [copyLoadstring]);

  const handleCardMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (shouldReduce) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setSpotlight({ x, y, active: true });
  };

  const fullHttpsUrl = data.url.startsWith('http') ? data.url : `https://${data.url}`;

  return (
    <section className="relative min-h-[calc(100vh-8.5rem)] flex items-center justify-center px-4 py-14 overflow-hidden">
      {/* Subtle Architectural Grid & Centered Ambient Spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 naero-grid-bg opacity-65 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_45%,#000_25%,transparent_80%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_40%_at_50%_45%,rgba(95,102,117,0.06),transparent_70%)]"
      />

      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: NAERO_TOKENS.ease }}
        className="relative z-10 w-full max-w-3xl grid grid-cols-1 items-center gap-7"
      >
        {/* Clean Page Header */}
        <div className="text-center lg:text-left space-y-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#666A73]">
            Universal Bootstrap
          </p>
          <h1 className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-white">
            Naero Loader
          </h1>
          <p className="pb-editorial-body text-sm sm:text-[15px] text-[#92949A] max-w-md mx-auto lg:mx-0 leading-relaxed">
            Single-line Luau bootstrap served directly from our edge endpoint.
          </p>
        </div>

        {/* Focused Precision Obsidian Loader Box */}
        <div
          onMouseMove={handleCardMouseMove}
          onMouseLeave={() => setSpotlight((s) => ({ ...s, active: false }))}
          className={cn(
            'pb-panel relative rounded-2xl transition-colors duration-200 overflow-hidden',
            copiedCode ? 'border-[#4D5058]' : 'border-[#24262B] hover:border-[#383B42]'
          )}
        >
          {/* Specular Top Edge Highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#666A73]/45 to-transparent"
          />

          {/* Subtle Mouse-Tracking Surface Sheen */}
          {spotlight.active && !shouldReduce && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 transition-opacity duration-200"
              style={{
                background: `radial-gradient(420px circle at ${spotlight.x}% ${spotlight.y}%, rgba(95,102,117,0.06), transparent 65%)`,
              }}
            />
          )}
          {/* macOS-inspired terminal titlebar */}
          <div className="relative h-12 px-4 border-b border-[#24262B] bg-[#141518]/95 flex items-center justify-between gap-4">
            <div className="flex items-center gap-[7px]" aria-label="Window controls">
              <span className="w-[11px] h-[11px] rounded-full bg-[#B51F32] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.18)]" />
              <span className="w-[11px] h-[11px] rounded-full bg-[#92949A] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.18)]" />
              <span className="w-[11px] h-[11px] rounded-full bg-[#F2F1ED] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.18)]" />
            </div>
            <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 min-w-0">
              <Terminal className="w-3.5 h-3.5 text-[#D8D8D5]" aria-hidden="true" />
              <span className="text-[11px] font-medium tracking-wide text-[#D8D8D5] whitespace-nowrap">naero — unified bootstrap</span>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono text-[#666A73] shrink-0 tabular-nums">
              <span>v{data.version || '1.0.0'}</span>
              {data.checksum && <span className="hidden sm:inline">· {data.checksum.slice(0, 8)}</span>}
            </div>
          </div>

          {/* Interactive Code Stage */}
          <div className="relative p-5 sm:p-6 space-y-5">
            <div
              className={cn(
                'group relative rounded-xl bg-[#08090B] border px-4 py-4 sm:px-5 sm:py-5 transition-all duration-200',
                copiedCode
                  ? 'border-[#383B42] shadow-[0_0_28px_-10px_rgba(0,0,0,0.65)]'
                  : 'border-[#24262B] hover:border-[#383B42]'
              )}
            >
              <div className="flex items-center justify-between gap-3 mb-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#666A73]">
                  <Terminal className="w-3.5 h-3.5 text-[#D8D8D5]" aria-hidden="true" />
                  <span>luau</span>
                </span>
                <span className="text-[11px] font-mono text-[#666A73]">
                  Press <kbd className="text-[#F2F1ED]">C</kbd> to copy
                </span>
              </div>

              {loading ? (
                <div className="space-y-2 py-1">
                  <NaeroSkeleton variant="text" lines={1} className="w-4/5" />
                </div>
              ) : (
                <div
                  onClick={() => void copyLoadstring()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void copyLoadstring();
                    }
                  }}
                  aria-label="Copy Naero loadstring to clipboard"
                  className="font-mono text-xs sm:text-[13px] leading-relaxed break-all select-all cursor-pointer focus-visible:outline-none"
                >
                  <span className="text-white font-medium">loadstring</span>
                  <span className="text-[#666A73]">(</span>
                  <span className="text-[#F2F1ED]">game</span>
                  <span className="text-[#666A73]">:</span>
                  <span className="text-white">HttpGet</span>
                  <span className="text-[#666A73]">(</span>
                  <span className="text-[#F2F1ED]">&quot;{fullHttpsUrl}&quot;</span>
                  <span className="text-[#666A73]">))()</span>
                </div>
              )}
            </div>

            {/* Clean Bottom Endpoint & Action Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="w-3.5 h-3.5 text-[#666A73] shrink-0" aria-hidden="true" />
                <span className="font-mono text-xs text-[#D8D8D5] truncate">{data.url}</span>
                <button
                  type="button"
                  onClick={() => void copyEndpointUrl()}
                  aria-label="Copy endpoint URL"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#666A73] hover:text-white hover:bg-[#24262B] transition-colors cursor-pointer shrink-0"
                >
                  {copiedUrl ? (
                    <Check className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <Button
                variant="premium"
                size="md"
                disabled={loading}
                onClick={() => void copyLoadstring()}
                className="w-full sm:w-auto"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copiedCode ? (
                    <motion.span
                      key="copied"
                      initial={shouldReduce ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex items-center gap-2"
                    >
                      <Check className="w-4 h-4 text-[#F2F1ED]" aria-hidden="true" />
                      <span>Copied Loadstring</span>
                    </motion.span>
                  ) : (
                    <motion.span
                      key="copy"
                      initial={shouldReduce ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex items-center gap-2"
                    >
                      <Copy className="w-4 h-4" aria-hidden="true" />
                      <span>Copy Loadstring</span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </Button>
            </div>
          </div>
        </div>

        {/* Quiet Single-Line Workflow & Action Links */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-1 text-xs text-[#666A73]">
          <p className="text-center sm:text-left">
            01. Copy loadstring <span aria-hidden="true">·</span> 02. Execute in client{' '}
            <span aria-hidden="true">·</span> 03. Enter key when prompted
          </p>

          {onNavigate && (
            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('get-access')}
                className="inline-flex items-center gap-1.5 text-[#F2F1ED] hover:text-white transition-colors cursor-pointer"
              >
                <span>Get Access Key</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('status')}
                className="text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => onNavigate('games')}
                className="text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
              >
                Supported Games
              </button>
            </div>
          )}
        </div>

        {/* Embedded FAQ & Troubleshooting directly under the Loader */}
        <div className="pt-8 space-y-4">
          <div className="flex items-baseline justify-between gap-4 px-1">
            <h2 className="font-display text-base font-semibold text-white">
              Quick Troubleshooting
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('faq')}
                className="text-xs text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
              >
                Full FAQ
              </button>
            )}
          </div>
          <FaqAccordion items={NAERO_FAQ_ITEMS.slice(0, 5)} compact />
        </div>
      </motion.div>
    </section>
  );
}
