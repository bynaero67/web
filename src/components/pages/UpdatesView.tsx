import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';

type UpdateCategory = 'All' | 'Platform' | 'Scripts' | 'Security' | 'Discord';

interface UpdateEntry {
  id: string;
  version: string;
  date: string;
  category: Exclude<UpdateCategory, 'All'>;
  title: string;
  summary: string;
  changes: string[];
}

const UPDATES: UpdateEntry[] = [
  {
    id: '2026-12-status-executors',
    version: 'v2.4.0',
    date: 'December 22, 2026',
    category: 'Platform',
    title: 'Status page, Changelog, FAQ & Delta / Arceus X Neo support',
    summary:
      'Added full transparency pages across Naero, expanded supported executor compatibility, and refreshed the protected loader screen.',
    changes: [
      'Launched /status with live API, database, loader, key system, and Discord bot probes.',
      'Added Delta, Arceus X Neo, Wave, Codex, Synapse Z, Potassium, Volt, Velocity, Xeno, and Solara compatibility list.',
      'Added /updates patch notes, /faq troubleshooting (also embedded on /loader), and /terms & /privacy pages.',
      'Replaced the /api/loader protected browser view with the Naero Cipher Core vault emblem.',
      'Upgraded the Fortress admin console with Ctrl+K quick jump and smoother navigation animations.',
    ],
  },
  {
    id: '2026-12-404-recovery',
    version: 'v2.3.2',
    date: 'December 22, 2026',
    category: 'Platform',
    title: 'Custom 404 page & crash recovery fallback',
    summary:
      'Unknown URLs now land on a dedicated 404 screen instead of silently redirecting, and unexpected UI errors are caught cleanly.',
    changes: [
      'Added orbital Naero 404 page showing the attempted path and quick navigation links.',
      'Wrapped the app shell, public routes, and Fortress admin console in a React Error Boundary with copyable crash details.',
    ],
  },
  {
    id: '2026-12-brand-media',
    version: 'v2.3.0',
    date: 'December 22, 2026',
    category: 'Platform',
    title: 'Updated Naero brand mark across Media Host',
    summary:
      'Synced the new Naero mark into Media Host brand kit assets and added automatic cache-busting for previews.',
    changes: [
      'Regenerated white-background, black-background, and transparent PNG logo assets from the vector mark.',
      'Updated the brand seed migration so existing Postgres and Supabase Storage deployments refresh automatically.',
    ],
  },
  {
    id: '2026-12-discord-panels',
    version: 'v2.2.1',
    date: 'December 21, 2026',
    category: 'Discord',
    title: 'Simplified Discord bot panels & upgraded banners',
    summary:
      'Streamlined every server panel down to a single clean embed with icons and redesigned obsidian 16:9 banners.',
    changes: [
      'Reorganized server rebuilder into 7 ordered categories with divider styling and live stat counters.',
      'Upgraded Rules, Verify, Key Access, Loaders, Support, and Goodbye banners.',
      'Removed cluttered multi-embed layouts and footers in favor of short titles with icons.',
    ],
  },
  {
    id: '2026-12-turnstile',
    version: 'v2.2.0',
    date: 'December 20, 2026',
    category: 'Security',
    title: 'Cloudflare Turnstile browser check & auth protection',
    summary:
      'Integrated server-verified Cloudflare Turnstile Managed mode into the entry browser check and protected authentication flows.',
    changes: [
      'Added signed HttpOnly browser-check session cookie verified against Cloudflare Siteverify.',
      'Protected login, registration, password reset, and OTP verification endpoints from automated abuse.',
    ],
  },
  {
    id: '2026-12-scripts-mm2',
    version: 'v2.1.4',
    date: 'December 18, 2026',
    category: 'Scripts',
    title: 'Loader stability & mobile touch layout updates',
    summary:
      'Improved compatibility across mobile executors and smoothed out key prompt handling across all 4 flagship games.',
    changes: [
      'Verified Murder Mystery 2, 99 Nights in the Forest, Brookhaven RP, and [FPS] Flick loaders on Delta and Arceus X Neo.',
      'Reduced initial loader overhead and improved error recovery if HTTP fetch times out.',
    ],
  },
];

const CATEGORIES: UpdateCategory[] = ['All', 'Platform', 'Scripts', 'Security', 'Discord'];

interface UpdatesViewProps {
  onNavigate: (tab: AppTab) => void;
}

export function UpdatesView({ onNavigate }: UpdatesViewProps) {
  const [category, setCategory] = useState<UpdateCategory>('All');
  const shouldReduce = useReducedMotion();

  const visible = useMemo(
    () => (category === 'All' ? UPDATES : UPDATES.filter((u) => u.category === category)),
    [category]
  );

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
        className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between border-b border-[#24262B] pb-8"
      >
        <div className="space-y-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#666A73]">
            Release Notes
          </p>
          <h1
            className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-[#F2F1ED]"
            style={{ textWrap: 'balance' }}
          >
            Changelog &amp; Updates
          </h1>
          <p className="pb-editorial-body text-sm sm:text-[15px] text-[#92949A] max-w-lg leading-relaxed">
            Script fixes, platform improvements, and security updates shipped to Naero.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('status')}
          className="text-xs font-medium text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors whitespace-nowrap shrink-0 cursor-pointer text-left sm:text-right"
        >
          Check live status
        </button>
      </motion.div>

      {/* Filter Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#24262B] bg-[#16171E] p-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              category === cat
                ? 'bg-[#D8D8D5] text-[#08090B]'
                : 'text-[#D8D8D5] hover:text-[#F2F1ED]'
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Editorial Timeline */}
      <div className="space-y-0 divide-y divide-[#24262B]">
        {visible.map((entry, idx) => (
          <motion.article
            key={entry.id}
            initial={shouldReduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: Math.min(idx * 0.04, 0.2), ease: NAERO_TOKENS.ease }}
            className="grid grid-cols-1 gap-4 py-8 sm:grid-cols-[170px_1fr] sm:gap-8 first:pt-2"
          >
            <div className="space-y-1 text-xs">
              <p className="font-mono font-semibold text-[#F2F1ED] tabular-nums">{entry.version}</p>
              <p className="text-[#666A73]">{entry.date}</p>
              <p className="text-[#D8D8D5] pt-1">{entry.category}</p>
            </div>

            <div className="space-y-3 min-w-0">
              <h2 className="font-display text-lg font-semibold text-[#F2F1ED] tracking-tight">
                {entry.title}
              </h2>
              <p className="text-sm text-[#D8D8D5] leading-relaxed">{entry.summary}</p>
              <ul className="space-y-2 pt-1 text-sm text-[#D8D8D5]">
                {entry.changes.map((line) => (
                  <li key={line} className="flex items-start gap-2.5 leading-relaxed">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1 w-1 rounded-full bg-[#666A73] shrink-0"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.article>
        ))}
      </div>
    </div>
  );
}
