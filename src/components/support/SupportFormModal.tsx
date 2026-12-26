import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Gamepad2,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Loader2,
  Mail,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  User,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroUser } from '../../types/naero';
import { useToast } from '../ui/Toast';

interface SupportFormModalProps {
  open: boolean;
  onClose: () => void;
  user: NaeroUser | null;
}

interface PresetProblem {
  id: string;
  label: string;
  category: 'script-support' | 'key-help' | 'game-request' | 'support';
  description: string;
  icon: typeof Bug;
}

const PRESET_PROBLEMS: PresetProblem[] = [
  {
    id: 'loader-error',
    label: 'Script or loader error',
    category: 'script-support',
    description: 'Crash, error code, or script not loading in executor.',
    icon: Bug,
  },
  {
    id: 'key-issue',
    label: 'Key or checkpoint issue',
    category: 'key-help',
    description: 'Invalid key, expired token, or verification stuck.',
    icon: KeyRound,
  },
  {
    id: 'account-auth',
    label: 'Account, login, or OTP',
    category: 'support',
    description: 'Trouble signing in, resetting password, or verifying email.',
    icon: ShieldAlert,
  },
  {
    id: 'game-request',
    label: 'Game request or update',
    category: 'game-request',
    description: 'Request a new Roblox game or report a patched module.',
    icon: Gamepad2,
  },
  {
    id: 'discord-bot',
    label: 'Discord or bot issue',
    category: 'support',
    description: 'Verification role, ticket, or server sync problem.',
    icon: HelpCircle,
  },
  {
    id: 'custom',
    label: 'Other / custom problem',
    category: 'support',
    description: 'Describe your own topic in your own words.',
    icon: MessageSquarePlus,
  },
];

export function SupportFormModal({ open, onClose, user }: SupportFormModalProps) {
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const [selectedPresetId, setSelectedPresetId] = useState<string>('loader-error');
  const [customProblem, setCustomProblem] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [name, setName] = useState(user?.username || '');
  const [discordHandle, setDiscordHandle] = useState(user?.discord?.username || '');
  const [gameOrScript, setGameOrScript] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketCode: string;
    emailDelivered: boolean;
    targetEmail: string;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setEmail((prev) => prev || user?.email || '');
      setName((prev) => prev || user?.username || '');
      setDiscordHandle((prev) => prev || user?.discord?.username || '');
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const selectedPreset =
    PRESET_PROBLEMS.find((p) => p.id === selectedPresetId) ?? PRESET_PROBLEMS[0];
  const isCustom = selectedPresetId === 'custom';

  const resetAndClose = () => {
    setSubmittedTicket(null);
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanDetails = details.trim();
    const cleanCustom = customProblem.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address so our team can respond.');
      return;
    }
    if (isCustom && cleanCustom.length < 3) {
      setError('Please enter a short title for your problem.');
      return;
    }
    if (cleanDetails.length < 10) {
      setError('Please describe your issue in at least 10 characters.');
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{
      ok?: boolean;
      ticketCode?: string;
      emailDelivered?: boolean;
      targetEmail?: string;
      message?: string;
      error?: string;
    }>('/api/support/report', {
      method: 'POST',
      body: JSON.stringify({
        email: cleanEmail,
        name: name.trim(),
        discordHandle: discordHandle.trim(),
        gameOrScript: gameOrScript.trim(),
        category: selectedPreset.category,
        problemPreset: selectedPreset.label,
        customProblem: isCustom ? cleanCustom : '',
        details: cleanDetails,
      }),
    });

    setSubmitting(false);

    if (res.ok && res.data.ok && res.data.ticketCode) {
      setSubmittedTicket({
        ticketCode: res.data.ticketCode,
        emailDelivered: Boolean(res.data.emailDelivered),
        targetEmail: res.data.targetEmail || 'support@naero.cyou',
      });
      setDetails('');
      setCustomProblem('');
      setGameOrScript('');
      toast({
        type: 'success',
        title: `Report submitted · ${res.data.ticketCode}`,
        description: res.data.emailDelivered
          ? `Sent to ${res.data.targetEmail || 'support@naero.cyou'} and added to our support queue.`
          : `Saved in our support queue for ${res.data.targetEmail || 'support@naero.cyou'}.`,
        dedupeKey: 'support-report-sent',
      });
    } else {
      const msg = res.data?.error || 'Could not submit your support report. Please try again.';
      setError(msg);
      toast({
        type: 'error',
        title: 'Submission failed',
        description: msg,
        dedupeKey: 'support-report-error',
      });
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="naero-support-backdrop"
          initial={shouldReduce ? { opacity: 0 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={resetAndClose}
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 sm:p-6 bg-[#07080C]/82 backdrop-blur-md overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="naero-support-title"
        >
          <motion.div
            key="naero-support-panel"
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: shouldReduce ? 0.12 : 0.24, ease: NAERO_TOKENS.ease }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl rounded-2xl bg-[#08090B] border border-[#24262B] shadow-[0_32px_90px_-16px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden my-auto"
          >
            {/* Subtle top hairline sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#D8D8D5]/40 to-transparent"
            />

            {/* Header */}
            <div className="px-6 py-5 border-b border-[#24262B] flex items-start justify-between gap-4 bg-[#08090B]/70">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#141518] border border-[#24262B] flex items-center justify-center shrink-0">
                  <LifeBuoy className="w-5 h-5 text-[#F2F1ED]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="naero-support-title"
                    className="font-display text-lg font-semibold text-white tracking-tight"
                  >
                    Contact NAERO Support
                  </h2>
                  <p className="text-xs text-[#D8D8D5] mt-0.5 leading-relaxed">
                    Choose a topic or write your own report. Delivered directly to{' '}
                    <span className="font-mono text-[#F2F1ED]">support@naero.cyou</span> and our team inbox.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={resetAndClose}
                aria-label="Close support form"
                className="w-8 h-8 rounded-lg text-[#666A73] hover:text-white hover:bg-[#141518] border border-transparent hover:border-[#24262B] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submittedTicket ? (
              <motion.div
                initial={shouldReduce ? false : { opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
                className="px-6 py-12 text-center space-y-5"
              >
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F2F1ED]/15 border border-[#B51F32]/30 flex items-center justify-center">
                  <CheckCircle2 className="w-7 h-7 text-[#F2F1ED]" aria-hidden="true" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-display text-xl font-semibold text-white">
                    Report received
                  </h3>
                  <p className="text-sm text-[#D8D8D5] leading-relaxed">
                    Reference code{' '}
                    <span className="font-mono text-white font-semibold select-all">
                      {submittedTicket.ticketCode}
                    </span>{' '}
                    has been routed to{' '}
                    <span className="font-mono text-[#F2F1ED]">{submittedTicket.targetEmail}</span>.
                  </p>
                  <p className="text-xs text-[#666A73] pt-1">
                    {submittedTicket.emailDelivered
                      ? 'Email copy delivered. Our team will reply directly to your email address.'
                      : 'Your report is saved in our admin support queue. Our team will respond as soon as possible.'}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSubmittedTicket(null)}
                    className="h-10 px-4 rounded-xl bg-[#141518] hover:bg-[#24262B] border border-[#24262B] text-xs font-medium text-[#F2F1ED] transition-colors cursor-pointer"
                  >
                    Send another report
                  </button>
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="h-10 px-5 rounded-xl bg-[#F2F1ED] hover:bg-white text-[#08090B] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </motion.div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="px-6 py-5 space-y-5 max-h-[80vh] overflow-y-auto">
                {/* Preset problem selector */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-medium text-[#F2F1ED]">
                    What do you need help with?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PRESET_PROBLEMS.map((preset) => {
                      const Icon = preset.icon;
                      const active = selectedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setSelectedPresetId(preset.id);
                            setError(null);
                          }}
                          className={cn(
                            'group text-left rounded-xl p-3 border transition-all duration-150 cursor-pointer flex items-start gap-3',
                            active
                              ? 'bg-[#141518] border-[#666A73] shadow-[0_0_0_1px_rgba(163,171,184,0.2)]'
                              : 'bg-[#14151B] border-[#24262B] hover:border-[#383B42] hover:bg-[#191B22]'
                          )}
                        >
                          <div
                            className={cn(
                              'w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 transition-colors',
                              active
                                ? 'bg-[#24262B] border-[#666A73] text-white'
                                : 'bg-[#08090B] border-[#24262B] text-[#666A73] group-hover:text-[#D8D8D5]'
                            )}
                          >
                            <Icon className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className={cn('text-xs font-medium', active ? 'text-white' : 'text-[#F2F1ED]')}>
                              {preset.label}
                            </p>
                            <p className="text-[11px] text-[#666A73] leading-snug mt-0.5">
                              {preset.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom problem subject when selected */}
                <AnimatePresence initial={false}>
                  {isCustom && (
                    <motion.div
                      initial={shouldReduce ? false : { opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={shouldReduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
                      className="overflow-hidden"
                    >
                      <div className="pt-0.5">
                        <label
                          htmlFor="support-custom-problem"
                          className="block text-xs font-medium text-[#F2F1ED] mb-1.5"
                        >
                          Your problem title
                        </label>
                        <input
                          id="support-custom-problem"
                          type="text"
                          value={customProblem}
                          onChange={(e) => setCustomProblem(e.target.value)}
                          maxLength={140}
                          placeholder="Brief summary of the issue"
                          className="w-full h-11 rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 px-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all"
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Contact fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="support-email" className="block text-xs font-medium text-[#F2F1ED] mb-1.5">
                      Email address <span className="text-[#B51F32]">*</span>
                    </label>
                    <div className="relative group">
                      <Mail
                        className="w-4 h-4 text-[#666A73] group-focus-within:text-[#F2F1ED] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="support-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full h-11 rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 pl-10 pr-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="support-name" className="block text-xs font-medium text-[#F2F1ED] mb-1.5">
                      Name or username
                    </label>
                    <div className="relative group">
                      <User
                        className="w-4 h-4 text-[#666A73] group-focus-within:text-[#F2F1ED] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="support-name"
                        type="text"
                        maxLength={64}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Optional"
                        className="w-full h-11 rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 pl-10 pr-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="support-discord" className="block text-xs font-medium text-[#F2F1ED] mb-1.5">
                      Discord handle <span className="text-[#666A73] font-normal">(optional)</span>
                    </label>
                    <input
                      id="support-discord"
                      type="text"
                      maxLength={64}
                      value={discordHandle}
                      onChange={(e) => setDiscordHandle(e.target.value)}
                      placeholder="@username"
                      className="w-full h-11 rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 px-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label htmlFor="support-game" className="block text-xs font-medium text-[#F2F1ED] mb-1.5">
                      Game / Executor <span className="text-[#666A73] font-normal">(optional)</span>
                    </label>
                    <input
                      id="support-game"
                      type="text"
                      maxLength={120}
                      value={gameOrScript}
                      onChange={(e) => setGameOrScript(e.target.value)}
                      placeholder="e.g. Blox Fruits · Wave"
                      className="w-full h-11 rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 px-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Details */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="support-details" className="block text-xs font-medium text-[#F2F1ED]">
                      Describe the issue <span className="text-[#B51F32]">*</span>
                    </label>
                    <span className="text-[11px] font-mono text-[#666A73] tabular-nums">
                      {details.length}/3000
                    </span>
                  </div>
                  <textarea
                    id="support-details"
                    required
                    rows={4}
                    maxLength={3000}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder="Share what happened, any error messages, or steps we can follow to help faster..."
                    className="w-full rounded-xl bg-[#14151B] border border-[#24262B] hover:border-[#383B42] focus:border-[#666A73] focus:ring-2 focus:ring-[#383B42]/50 p-3.5 text-sm text-white placeholder:text-[#666A73] focus:outline-none transition-all resize-none leading-relaxed"
                  />
                </div>

                <AnimatePresence initial={false}>
                  {error && (
                    <motion.div
                      initial={shouldReduce ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#F5B4B9]"
                      role="alert"
                    >
                      <AlertCircle className="w-4 h-4 text-[#B51F32] shrink-0" aria-hidden="true" />
                      <span>{error}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#24262B]">
                  <span className="text-[11px] text-[#666A73]">
                    Routed to <span className="font-mono text-[#D8D8D5]">support@naero.cyou</span>
                  </span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={resetAndClose}
                      className="h-10 px-4 rounded-xl bg-transparent hover:bg-[#141518] border border-[#24262B] text-xs font-medium text-[#D8D8D5] hover:text-white transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="h-10 px-5 rounded-xl bg-[#F2F1ED] hover:bg-white disabled:opacity-60 text-[#08090B] text-xs font-semibold transition-all active:scale-[0.98] inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Send Report</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
