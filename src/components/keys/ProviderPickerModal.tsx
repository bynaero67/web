import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Layers, Loader2 } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type {
  AccessPlanDto,
  VerificationProvider,
  VerificationProviderSummary,
} from '../../types/naero';
import { Dialog } from '../ui/Overlay';
import { Button } from '../ui/Button';

export const DEFAULT_VERIFICATION_PROVIDERS: VerificationProviderSummary[] = [
  {
    id: 'lootlabs',
    label: 'LootLabs',
    iconUrl: '/assets/providers/lootlabs.png',
    description: 'Dynamic content locker tasks with anti-bypass protection.',
    enabled: false,
    configured: false,
  },
  {
    id: 'linkvertise',
    label: 'Linkvertise',
    iconUrl: '/assets/providers/linkvertise.png',
    description: 'Full Script API links with anti-bypass key token.',
    enabled: false,
    configured: false,
  },
  {
    id: 'workink',
    label: 'Work.ink',
    iconUrl: '/assets/providers/workink.png',
    description: 'Fast checkpoint verification with Work.ink API.',
    enabled: false,
    configured: false,
  },
];

interface ProviderPickerModalProps {
  open: boolean;
  plan: AccessPlanDto | null;
  providers: VerificationProviderSummary[];
  preferredProvider?: VerificationProvider | null;
  busyProvider?: VerificationProvider | null;
  error?: string | null;
  onClose: () => void;
  onSelectProvider: (provider: VerificationProvider) => void;
  onDirectGenerate?: (durationHours: number) => void;
  directBusy?: boolean;
}

export function ProviderPickerModal({
  open,
  plan,
  providers,
  preferredProvider = null,
  busyProvider = null,
  error = null,
  onClose,
  onSelectProvider,
  onDirectGenerate,
  directBusy = false,
}: ProviderPickerModalProps) {
  const shouldReduce = useReducedMotion();
  const list = providers.length > 0 ? providers : DEFAULT_VERIFICATION_PROVIDERS;
  const anyEnabled = list.some((p) => p.enabled);
  const checkpointLabel = plan
    ? `${plan.checkpointCount} ${plan.checkpointCount === 1 ? 'Checkpoint' : 'Checkpoints'}`
    : '';
  const segmentCount = plan ? Math.max(1, Math.min(plan.checkpointCount, 8)) : 1;

  return (
    <Dialog
      open={open && Boolean(plan)}
      onClose={busyProvider || directBusy ? () => undefined : onClose}
      title="Choose your preferred provider"
      subtitle="Pick the verification link provider you want to use for this key."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Selected Key Summary Strip */}
        {plan && (
          <div className="relative rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3.5 overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-6 right-6 h-px bg-gradient-to-r from-transparent via-[#D8D8D5]/45 to-transparent"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-2xl font-semibold tracking-tight text-white tabular-nums">
                  {plan.durationHours}
                </span>
                <span className="text-xs font-medium text-[#92949A]">hours access</span>
                <span className="text-[#383B42]" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F2F1ED] tabular-nums">
                  <Layers className="w-3.5 h-3.5 text-[#92949A]" aria-hidden="true" />
                  <span>{checkpointLabel}</span>
                </span>
              </div>

              <div
                className="flex items-center gap-1.5 w-full sm:w-36"
                aria-hidden="true"
              >
                {Array.from({ length: segmentCount }).map((_, idx) => (
                  <span
                    key={idx}
                    className="h-1.5 flex-1 rounded-full bg-[#F2F1ED]/70"
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[#B51F32]/45 bg-[rgba(181, 31, 50,0.08)] px-4 py-3 text-xs text-[#B51F32]"
          >
            {error}
          </div>
        )}

        {/* 3-Column Provider Selection Grid */}
        <div
          className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-stretch"
          role="list"
          aria-label="Verification providers"
        >
          {list.map((prov, idx) => {
            const isBusy = busyProvider === prov.id;
            const isDisabled = !prov.enabled || Boolean(busyProvider) || directBusy;
            const isLastUsed = preferredProvider === prov.id;

            return (
              <motion.button
                key={prov.id}
                type="button"
                role="listitem"
                disabled={isDisabled}
                initial={shouldReduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.04, ease: NAERO_TOKENS.ease }}
                whileHover={shouldReduce || isDisabled ? undefined : { y: -4 }}
                whileTap={shouldReduce || isDisabled ? undefined : { scale: 0.985 }}
                onClick={() => onSelectProvider(prov.id)}
                className={cn(
                  'group relative text-left rounded-2xl border p-5 flex flex-col justify-between h-full overflow-hidden transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#666A73]',
                  isBusy
                    ? 'bg-[#141518] border-[#F2F1ED]/65 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.85)]'
                    : !prov.enabled
                      ? 'bg-[#18191E]/60 border-[#24262B] opacity-55 cursor-not-allowed'
                      : isLastUsed
                        ? 'bg-[#141518] border-[#525866] hover:border-[#D8D8D5] shadow-[0_18px_38px_-24px_rgba(0,0,0,0.75)] cursor-pointer'
                        : 'bg-[#141518]/85 border-[#24262B] hover:bg-[#141518] hover:border-[#525866] cursor-pointer'
                )}
              >
                {/* Specular top beam on hover / busy / preferred */}
                {(prov.enabled || isBusy) && (
                  <div
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute top-0 left-5 right-5 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#F2F1ED]/75 to-transparent transition-opacity duration-200',
                      isBusy ? 'opacity-100' : isLastUsed ? 'opacity-70 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}
                  />
                )}

                {/* Subtle ambient top glow */}
                {prov.enabled && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-2xl bg-[radial-gradient(ellipse_at_top,rgba(241, 239, 233,0.08),transparent_65%)] opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                  />
                )}

                <div className="relative z-10 flex flex-col flex-1">
                  {/* Top row: availability text & preferred marker */}
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span
                      className={cn(
                        'text-[11px] font-medium whitespace-nowrap',
                        prov.enabled ? 'text-[#F2F1ED]' : 'text-[#666A73]'
                      )}
                    >
                      {isBusy ? 'Launching...' : prov.enabled ? 'Available' : 'Paused'}
                    </span>
                    {isLastUsed && prov.enabled && !isBusy && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#D8D8D5] whitespace-nowrap">
                        <Check className="w-3 h-3 text-[#F2F1ED]" aria-hidden="true" />
                        <span>Preferred</span>
                      </span>
                    )}
                  </div>

                  {/* Logo pedestal */}
                  <div className="w-14 h-14 rounded-2xl bg-[#08090B] border border-[#24262B] group-hover:border-[#525866] flex items-center justify-center mb-4 transition-colors duration-200">
                    <img
                      src={prov.iconUrl}
                      alt={`${prov.label} logo`}
                      className="w-9 h-9 object-contain select-none transition-transform duration-200 group-hover:scale-105"
                      draggable={false}
                    />
                  </div>

                  <h3 className="font-display text-base font-semibold text-white tracking-tight">
                    {prov.label}
                  </h3>
                  <p className="mt-1.5 text-xs text-[#92949A] leading-relaxed">
                    {prov.description}
                  </p>
                </div>

                {/* Action Footer */}
                <div className="relative z-10 mt-5 pt-3.5 border-t border-[#24262B]/80 flex items-center justify-between gap-2 text-xs font-medium">
                  <span
                    className={cn(
                      'truncate transition-colors',
                      isBusy
                        ? 'text-white'
                        : prov.enabled
                          ? 'text-[#D6DCE6] group-hover:text-white'
                          : 'text-[#666A73]'
                    )}
                  >
                    {isBusy
                      ? `Opening ${prov.label}...`
                      : prov.enabled
                        ? `Use ${prov.label}`
                        : 'Unavailable'}
                  </span>
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white shrink-0" aria-hidden="true" />
                  ) : (
                    <ArrowRight
                      className={cn(
                        'w-3.5 h-3.5 shrink-0 transition-transform duration-200',
                        prov.enabled
                          ? 'text-[#92949A] group-hover:text-white group-hover:translate-x-0.5'
                          : 'text-[#666A73]'
                      )}
                      aria-hidden="true"
                    />
                  )}
                </div>
              </motion.button>
            );
          })}
        </div>

        {!anyEnabled && (
          <div className="rounded-xl border border-[#24262B] bg-[#08090B]/80 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#D8D8D5]">
            <span>All three providers are currently paused by an admin.</span>
            {onDirectGenerate && plan && (
              <Button
                type="button"
                variant="premium"
                size="sm"
                loading={directBusy}
                loadingText="Generating..."
                onClick={() => onDirectGenerate(plan.durationHours)}
                className="shrink-0"
              >
                <span>Get {plan.durationHours}h Key Directly</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-[#666A73]">
            Your choice is remembered and used on the verification page.
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={Boolean(busyProvider) || directBusy}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
