import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Check,
  ChevronDown,
  Clock,
  Copy,
  KeyRound,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { RippleLayer, useRipple } from '../motion/Ripple';

export type KeyCardVariant =
  | 'minimal'
  | 'premium'
  | 'compact'
  | 'detailed'
  | 'gaming'
  | 'dark-glass'
  | 'phantom'
  | 'horizontal';

export const KEY_CARD_VARIANTS: Array<{
  id: KeyCardVariant;
  label: string;
  description: string;
}> = [
  { id: 'minimal', label: 'Minimal', description: 'Clean monochrome metadata layout' },
  { id: 'premium', label: 'Premium', description: 'Brushed silver crest & depth lighting' },
  { id: 'compact', label: 'Compact', description: 'Dense high-volume grid layout' },
  { id: 'detailed', label: 'Detailed', description: 'Full usage bar, dates, and inline notes' },
  { id: 'gaming', label: 'Gaming', description: 'Sharp angled rail & tier emblem' },
  { id: 'dark-glass', label: 'Dark Glass', description: 'Translucent layered surface depth' },
  { id: 'phantom', label: 'Phantom', description: 'Deep obsidian signature Naero aesthetic' },
  { id: 'horizontal', label: 'Horizontal', description: 'Wide single-row ledger card' },
];

export type KeyStatus = 'active' | 'unclaimed' | 'expired' | 'revoked' | 'suspended' | 'invalid';

export interface KeyCardData {
  id: string;
  keyPreview: string;
  tier: string;
  status: string;
  maxUses: number;
  usageCount: number;
  username?: string | null;
  redeemedUsername?: string | null;
  notes?: string | null;
  allowedLoaderVersion?: string | null;
  createdAt: string;
  expiresAt: string;
  redeemedAt?: string | null;
  lastValidatedAt?: string | null;
}

const STATUS_STYLES: Record<
  KeyStatus,
  { label: string; dot: string; text: string; bg: string; border: string }
> = {
  active: {
    label: 'Active',
    dot: 'bg-[#F2F1ED]',
    text: 'text-[#F2F1ED]',
    bg: 'bg-[#F2F1ED]/10',
    border: 'border-[#B51F32]/30',
  },
  unclaimed: {
    label: 'Unclaimed',
    dot: 'bg-[#A8ABB2]',
    text: 'text-[#A8ABB2]',
    bg: 'bg-[#A8ABB2]/10',
    border: 'border-[#A8ABB2]/30',
  },
  expired: {
    label: 'Expired',
    dot: 'bg-[#92949A]',
    text: 'text-[#92949A]',
    bg: 'bg-[#92949A]/10',
    border: 'border-[#92949A]/30',
  },
  revoked: {
    label: 'Revoked',
    dot: 'bg-[#B51F32]',
    text: 'text-[#B51F32]',
    bg: 'bg-[#B51F32]/10',
    border: 'border-[#B51F32]/30',
  },
  suspended: {
    label: 'Suspended',
    dot: 'bg-[#92949A]',
    text: 'text-[#92949A]',
    bg: 'bg-[#92949A]/10',
    border: 'border-[#92949A]/30',
  },
  invalid: {
    label: 'Invalid',
    dot: 'bg-[#B51F32]',
    text: 'text-[#B51F32]',
    bg: 'bg-[#B51F32]/10',
    border: 'border-[#B51F32]/30',
  },
};

function resolveStatus(raw: string): KeyStatus {
  const clean = raw.trim().toLowerCase();
  if (clean in STATUS_STYLES) return clean as KeyStatus;
  return 'invalid';
}

export function isLifetimeExpiry(expiresIso?: string | null): boolean {
  if (!expiresIso) return true;
  const d = new Date(expiresIso);
  if (Number.isNaN(d.getTime())) return false;
  return d.getUTCFullYear() >= 9000;
}

export function formatRemainingTime(expiresIso: string): string {
  if (isLifetimeExpiry(expiresIso)) return 'Lifetime (∞)';
  const target = new Date(expiresIso).getTime();
  if (!Number.isFinite(target)) return 'Unknown';
  const diff = target - Date.now();
  if (diff <= 0) return 'Expired';
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(hours / 24);
  if (days >= 365) return `${Math.floor(days / 365)}y+ left`;
  if (days >= 2) return `${days}d left`;
  if (hours >= 1) return `${hours}h left`;
  const mins = Math.max(1, Math.floor(diff / 60000));
  return `${mins}m left`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso || isLifetimeExpiry(iso)) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export interface KeyCardProps {
  data: KeyCardData;
  variant?: KeyCardVariant;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onInspect?: (data: KeyCardData) => void;
  onRevoke?: (data: KeyCardData) => void;
  onDelete?: (data: KeyCardData) => void;
  onRefresh?: (data: KeyCardData) => void;
  className?: string;
}

export function KeyCard({
  data,
  variant = 'phantom',
  selected = false,
  onToggleSelect,
  onInspect,
  onRevoke,
  onDelete,
  onRefresh,
  className,
}: KeyCardProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { ripples, triggerRipple } = useRipple(false);

  const statusKey = resolveStatus(data.status);
  const statusMeta = STATUS_STYLES[statusKey];
  const owner = data.redeemedUsername || data.username || null;
  const isUnlimited = data.maxUses === 0;
  const usagePct = isUnlimited
    ? 0
    : Math.min(100, Math.round((data.usageCount / Math.max(1, data.maxUses)) * 100));
  const canRevoke = statusKey !== 'revoked' && statusKey !== 'expired' && statusKey !== 'invalid';

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    triggerRipple(e);
    try {
      await navigator.clipboard.writeText(data.keyPreview);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const StatusBadge = (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] border text-[10px] font-medium tracking-wide uppercase shrink-0',
        statusMeta.bg,
        statusMeta.border,
        statusMeta.text
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', statusMeta.dot)} />
      {statusMeta.label}
    </span>
  );

  const ActionsRow = (compact = false) => (
    <div className={cn('flex items-center gap-1.5', compact && 'gap-1')}>
      <button
        type="button"
        onClick={(e) => void handleCopy(e)}
        title="Copy masked key preview"
        aria-label="Copy masked key preview"
        className={cn(
          'relative overflow-hidden inline-flex items-center gap-1 rounded-[7px] border border-[#24262B] bg-[#141518]/90 hover:bg-[#24262B] hover:border-[#4D5058] text-[#D8D8D5] hover:text-[#F2F1ED] transition-all cursor-pointer active:scale-95',
          compact ? 'p-1.5' : 'px-2.5 py-1.5 text-[11px] font-medium'
        )}
      >
        <RippleLayer ripples={ripples} tone="light" />
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[#F2F1ED] relative z-[1]" />
        ) : (
          <Copy className="w-3.5 h-3.5 relative z-[1]" />
        )}
        {!compact && <span className="relative z-[1]">{copied ? 'Copied' : 'Copy'}</span>}
      </button>

      {onRefresh && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRefresh(data);
          }}
          title="Refresh key status"
          aria-label="Refresh key status"
          className="p-1.5 rounded-[7px] border border-[#24262B] bg-[#141518]/90 hover:bg-[#24262B] text-[#D8D8D5] hover:text-[#F2F1ED] transition-all cursor-pointer active:scale-95"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      )}

      {onRevoke && canRevoke && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRevoke(data);
          }}
          title="Revoke key"
          aria-label="Revoke key"
          className={cn(
            'inline-flex items-center gap-1 rounded-[7px] border border-[#B51F32]/28 bg-[#B51F32]/10 hover:bg-[#B51F32]/18 text-[#B51F32] transition-all cursor-pointer active:scale-95',
            compact ? 'p-1.5' : 'px-2.5 py-1.5 text-[11px] font-medium'
          )}
        >
          <Ban className="w-3.5 h-3.5" />
          {!compact && <span>Revoke</span>}
        </button>
      )}

      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(data);
          }}
          title="Delete key"
          aria-label="Delete key"
          className="p-1.5 rounded-[7px] border border-[#24262B] hover:border-[#B51F32]/35 hover:bg-[#B51F32]/10 text-[#666A73] hover:text-[#B51F32] transition-all cursor-pointer active:scale-95"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  const surfaceClasses: Record<KeyCardVariant, string> = {
    minimal:
      'bg-[#171920] border-[#24262B] hover:border-[#383B42] rounded-[12px] p-4',
    premium:
      'bg-gradient-to-br from-[#23252C] via-[#181A22] to-[#08090B] border-[#383B42] hover:border-[#666A73] rounded-[14px] p-5 shadow-[inset_0_1px_0_rgba(241, 239, 233,0.12),0_18px_36px_-18px_rgba(0,0,0,0.85)]',
    compact:
      'bg-[#191B22] border-[#24262B] hover:border-[#383B42] rounded-[10px] p-3',
    detailed:
      'bg-gradient-to-b from-[#141518] to-[#16181F] border-[#24262B] hover:border-[#666A73] rounded-[14px] p-5',
    gaming:
      'bg-gradient-to-br from-[#1C1E26] via-[#13151B] to-[#08090B] border-[#24262B] hover:border-[#D8D8D5]/60 rounded-[10px] p-4 pl-5',
    'dark-glass':
      'bg-[#141518]/55 backdrop-blur-xl border-[#F2F1ED]/12 hover:border-[#F2F1ED]/24 rounded-[14px] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
    phantom:
      'bg-gradient-to-b from-[#17181E] to-[#08090B] border-[#24262B] hover:border-[#4D5058] rounded-[14px] p-5 shadow-[0_14px_30px_-18px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(241, 239, 233,0.04)]',
    horizontal:
      'bg-[#141518] border-[#24262B] hover:border-[#383B42] rounded-[12px] px-4 py-3.5',
  };

  if (variant === 'horizontal') {
    return (
      <div
        onClick={() => onInspect?.(data)}
        className={cn(
          'group relative border transition-all duration-200 flex flex-col md:flex-row md:items-center justify-between gap-3 overflow-hidden',
          onInspect && 'cursor-pointer',
          selected && 'ring-1 ring-[#D8D8D5] border-[#666A73]',
          surfaceClasses.horizontal,
          className
        )}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {onToggleSelect && (
            <input
              type="checkbox"
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(data.id)}
              aria-label={`Select key ${data.keyPreview}`}
              className="w-4 h-4 rounded accent-[#D8D8D5] cursor-pointer shrink-0"
            />
          )}
          <div className="w-9 h-9 rounded-[9px] bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4 text-[#D8D8D5]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-semibold text-[#F2F1ED] tracking-wider">
                {data.keyPreview}
              </span>
              {StatusBadge}
              <span className="px-1.5 py-0.5 rounded bg-[#1B1D21] border border-[#24262B] text-[10px] font-mono text-[#D8D8D5]">
                {data.tier}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-[11px] text-[#666A73] flex-wrap">
              <span className="inline-flex items-center gap-1">
                <UserIcon className="w-3 h-3" />
                {owner || 'Unassigned'}
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock className="w-3 h-3" />
                {formatRemainingTime(data.expiresAt)}
              </span>
              <span className="font-mono tabular-nums">
                {data.usageCount}/{isUnlimited ? '∞' : data.maxUses} uses
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 shrink-0">{ActionsRow(true)}</div>
      </div>
    );
  }

  return (
    <div
      onClick={() => onInspect?.(data)}
      className={cn(
        'group relative border transition-all duration-200 flex flex-col overflow-hidden hover:-translate-y-[1px]',
        onInspect && 'cursor-pointer',
        selected && 'ring-1 ring-[#D8D8D5] border-[#666A73]',
        surfaceClasses[variant],
        className
      )}
    >
      {/* Variant signature visual accents */}
      {variant === 'gaming' && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute left-0 top-0 bottom-0 w-[3px]',
            statusKey === 'active'
              ? 'bg-[#F2F1ED]'
              : statusKey === 'revoked' || statusKey === 'invalid'
                ? 'bg-[#B51F32]'
                : statusKey === 'expired' || statusKey === 'suspended'
                  ? 'bg-[#92949A]'
                  : 'bg-[#A8ABB2]'
          )}
        />
      )}
      {variant === 'premium' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 w-32 h-32 rounded-full bg-[radial-gradient(circle,rgba(241, 239, 233,0.12)_0%,transparent_70%)]"
        />
      )}
      {variant === 'phantom' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#D8D8D5]/40 to-transparent opacity-60 group-hover:opacity-100 transition-opacity"
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {onToggleSelect && (
            <input
              type="checkbox"
              checked={selected}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(data.id)}
              aria-label={`Select key ${data.keyPreview}`}
              className="w-4 h-4 rounded accent-[#D8D8D5] cursor-pointer shrink-0"
            />
          )}
          {variant !== 'compact' && variant !== 'minimal' && (
            <div
              className={cn(
                'w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0 transition-colors',
                variant === 'premium'
                  ? 'bg-gradient-to-b from-[#24262B] to-[#141518] border-[#666A73]/60'
                  : 'bg-[#141518] border-[#24262B]'
              )}
            >
              {variant === 'premium' ? (
                <Sparkles className="w-4 h-4 text-[#F2F1ED]" />
              ) : variant === 'gaming' ? (
                <Shield className="w-4 h-4 text-[#D8D8D5]" />
              ) : (
                <KeyRound className="w-4 h-4 text-[#D8D8D5]" />
              )}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#666A73] truncate">
              {data.tier || 'Access Key'}
            </p>
            <p
              className={cn(
                'font-mono font-semibold text-[#F2F1ED] tracking-wider truncate',
                variant === 'compact' ? 'text-xs mt-0.5' : 'text-[13px] mt-0.5'
              )}
            >
              {data.keyPreview}
            </p>
          </div>
        </div>
        {StatusBadge}
      </div>

      {/* Meta section */}
      {variant === 'compact' ? (
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-[#666A73]">
          <span className="font-mono tabular-nums truncate">
            {formatRemainingTime(data.expiresAt)}
          </span>
          <span className="font-mono tabular-nums">
            {data.usageCount}/{isUnlimited ? '∞' : data.maxUses}
          </span>
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-2 gap-2.5 text-[11px]">
          <div className="rounded-[8px] border border-[#24262B]/80 bg-[#08090B]/45 px-2.5 py-2">
            <span className="block text-[9px] uppercase tracking-[0.12em] font-mono text-[#666A73]">
              Owner
            </span>
            <span className="block text-[#F2F1ED] font-medium truncate mt-0.5">
              {owner || 'Unassigned'}
            </span>
          </div>
          <div className="rounded-[8px] border border-[#24262B]/80 bg-[#08090B]/45 px-2.5 py-2">
            <span className="block text-[9px] uppercase tracking-[0.12em] font-mono text-[#666A73]">
              Remaining
            </span>
            <span className="block text-[#F2F1ED] font-mono tabular-nums truncate mt-0.5">
              {formatRemainingTime(data.expiresAt)}
            </span>
          </div>
        </div>
      )}

      {/* Usage bar for detailed, premium, phantom */}
      {(variant === 'detailed' || variant === 'premium' || variant === 'phantom' || variant === 'dark-glass') && (
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono text-[#666A73]">
            <span>Usage</span>
            <span className="tabular-nums text-[#D8D8D5]">
              {data.usageCount} / {isUnlimited ? '∞' : data.maxUses}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[#24262B]/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#666A73] to-[#D8D8D5] transition-all duration-300"
              style={{ width: isUnlimited ? '18%' : `${usagePct}%` }}
            />
          </div>
        </div>
      )}

      {/* Detailed dates & expandable metadata */}
      {variant === 'detailed' && (
        <div className="mt-3 pt-3 border-t border-[#24262B]/70 space-y-1.5 text-[11px] text-[#666A73]">
          <div className="flex items-center justify-between">
            <span>Created</span>
            <span className="font-mono text-[#D8D8D5]">{formatShortDate(data.createdAt)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Expires</span>
            <span className="font-mono text-[#D8D8D5]">{formatShortDate(data.expiresAt)}</span>
          </div>
          {data.notes && (
            <p className="pt-1.5 text-[11px] text-[#D8D8D5] italic truncate">{data.notes}</p>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {expanded && variant !== 'detailed' && (
          <motion.div
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: NAERO_TOKENS.easing.standard }}
            className="overflow-hidden"
          >
            <div className="mt-3 pt-3 border-t border-[#24262B]/70 space-y-1.5 text-[11px] text-[#666A73]">
              <div className="flex items-center justify-between">
                <span>Created</span>
                <span className="font-mono text-[#D8D8D5]">{formatShortDate(data.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Expires</span>
                <span className="font-mono text-[#D8D8D5]">{formatShortDate(data.expiresAt)}</span>
              </div>
              {data.allowedLoaderVersion && (
                <div className="flex items-center justify-between">
                  <span>Loader</span>
                  <span className="font-mono text-[#D8D8D5]">{data.allowedLoaderVersion}</span>
                </div>
              )}
              {data.notes && (
                <p className="pt-1 text-[#D8D8D5] break-words">{data.notes}</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer actions */}
      <div className={cn('mt-auto pt-3 flex items-center justify-between gap-2', variant === 'compact' && 'pt-2.5')}>
        {variant !== 'detailed' && variant !== 'compact' ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            className="inline-flex items-center gap-1 text-[11px] text-[#666A73] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            <span>{expanded ? 'Less' : 'Details'}</span>
            <ChevronDown
              className={cn('w-3 h-3 transition-transform duration-150', expanded && 'rotate-180')}
            />
          </button>
        ) : (
          <span className="text-[10px] font-mono text-[#666A73]">
            {formatShortDate(data.createdAt)}
          </span>
        )}
        {ActionsRow(variant === 'compact' || variant === 'minimal')}
      </div>
    </div>
  );
}
