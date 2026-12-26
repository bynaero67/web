import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const NAERO_FAQ_ITEMS: FaqItem[] = [
  {
    id: 'how-to-run',
    question: 'How do I run the Naero loader?',
    answer:
      'Copy the single loadstring line from the Loader page, open a supported executor (Delta, Arceus X Neo, Wave, Codex, Synapse Z, Potassium, Volt, Velocity, Xeno, or Solara), join a supported game, paste the line, and execute. Paste your active key when prompted.',
  },
  {
    id: 'executors',
    question: 'Which executors are supported?',
    answer:
      'Naero supports Delta, Arceus X Neo, Wave, Codex, Synapse Z, Potassium, Volt, Velocity, Xeno, and Solara. Note: executors can get you banned — I am not responsible for your executor or any account bans. Use it at your own risk.',
  },
  {
    id: 'key-expired',
    question: 'My key says invalid or expired — what should I do?',
    answer:
      'Double-check there are no extra spaces before or after your key. Free keys expire after their active duration; visit Get Access to complete a fresh check and claim a new key, or check your active keys in the Keys page.',
  },
  {
    id: 'hwid-mismatch',
    question: 'I switched devices or got an HWID mismatch error.',
    answer:
      'Keys bind to your device/account after first use to prevent sharing. If you changed PC or phone, open a key help ticket in our Discord server so staff can reset your key binding.',
  },
  {
    id: 'browser-check',
    question: 'The browser check or Turnstile verification is stuck.',
    answer:
      'Try disabling aggressive ad-blockers or strict script blockers for naero.cyou, refresh the page, or switch to a standard browser (Chrome, Safari, Firefox, Edge). If you are on a VPN, briefly turning it off usually resolves Turnstile challenges.',
  },
  {
    id: 'roblox-update',
    question: 'The script stopped working after a Roblox update.',
    answer:
      'After Roblox patches, both executors and scripts may briefly need updates. Check the Status page to confirm whether your executor and game are operational, and check Updates for the latest patch notes.',
  },
  {
    id: 'browser-loader',
    question: 'Why does opening /api/loader in a browser show a protected screen?',
    answer:
      'The loader endpoint intentionally hides the script payload from normal browser requests to prevent scraping. It only returns the Luau payload when requested from inside a Roblox executor via HttpGet.',
  },
];

export function FaqAccordion({ items = NAERO_FAQ_ITEMS, compact = false }: { items?: FaqItem[]; compact?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);
  const shouldReduce = useReducedMotion();

  return (
    <div className="pb-panel divide-y divide-[#24262B] rounded-2xl overflow-hidden">
      {items.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div key={item.id}>
            <button
              type="button"
              onClick={() => setOpenId(isOpen ? null : item.id)}
              aria-expanded={isOpen}
              className={cn(
                'flex w-full items-center justify-between gap-4 text-left transition-colors hover:bg-[#1C1D25] cursor-pointer',
                compact ? 'px-4 py-3.5' : 'px-5 py-4'
              )}
            >
              <span className={cn('font-medium text-[#F2F1ED]', compact ? 'text-xs sm:text-sm' : 'text-sm')}>
                {item.question}
              </span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 shrink-0 text-[#666A73] transition-transform duration-200',
                  isOpen && 'rotate-180 text-[#F2F1ED]'
                )}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={shouldReduce ? { opacity: 1 } : { height: 0, opacity: 0 }}
                  animate={shouldReduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
                  exit={shouldReduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
                  className="overflow-hidden"
                >
                  <p
                    className={cn(
                      'text-[#D8D8D5] leading-relaxed',
                      compact ? 'px-4 pb-4 text-xs sm:text-[13px]' : 'px-5 pb-5 text-sm'
                    )}
                  >
                    {item.answer}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

interface FaqViewProps {
  onNavigate: (tab: AppTab) => void;
}

export function FaqView({ onNavigate }: FaqViewProps) {
  const shouldReduce = useReducedMotion();

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: NAERO_TOKENS.ease }}
        className="space-y-2.5 border-b border-[#24262B] pb-8"
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#666A73]">
          Support Center
        </p>
        <h1
          className="pb-editorial-heading text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-[#F2F1ED]"
          style={{ textWrap: 'balance' }}
        >
          FAQ &amp; Troubleshooting
        </h1>
        <p className="pb-editorial-body text-sm sm:text-[15px] text-[#92949A] max-w-xl leading-relaxed">
          Quick answers for keys, HWID resets, browser checks, executor compatibility, and loader
          errors.
        </p>
      </motion.div>

      <FaqAccordion />

      <div className="pb-panel flex flex-col gap-3 rounded-2xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#F2F1ED]">Still stuck?</p>
          <p className="text-xs text-[#D8D8D5] mt-1">
            Check live service health or open a support ticket in our Discord server.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-medium shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('status')}
            className="text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            View Status
          </button>
          <button
            type="button"
            onClick={() => onNavigate('discord')}
            className="text-[#F2F1ED] hover:text-[#D8D8D5] transition-colors cursor-pointer"
          >
            Join Discord
          </button>
        </div>
      </div>
    </div>
  );
}
