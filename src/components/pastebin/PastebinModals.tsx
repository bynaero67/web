import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, Eye, EyeOff, Flag, Globe, Link2, Lock, X } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import {
  PASTE_MAX_TITLE_LENGTH,
  PASTE_VISIBILITIES,
  type PasteLanguageId,
  type PasteVisibility,
} from '../../lib/pastebin';
import { Button } from '../ui/Button';
import { PasteCodeEditor } from './CodeEditor';

function ModalFrame({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-md',
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
}) {
  const shouldReduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#08090B]/85 backdrop-blur-sm"
          />
          <motion.div
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
            className={cn(
              'relative z-10 w-full bg-[#141518] border border-[#383B42] rounded-xl shadow-[0_28px_80px_rgba(0,0,0,0.92)] overflow-hidden',
              maxWidthClass
            )}
          >
            <div className="px-5 py-4 border-b border-[#24262B] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-medium tracking-tight text-[#F2F1ED] truncate">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-xs text-[#92949A]">{subtitle}</p>
                )}
              </div>
              <Button
                variant="icon"
                size="sm"
                onClick={onClose}
                aria-label="Close modal"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function DeletePasteModal({
  open,
  title,
  deleting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalFrame
      open={open}
      title="Delete Paste"
      subtitle="This action permanently removes the paste and disables its raw link."
      onClose={deleting ? () => {} : onClose}
    >
      <div className="flex items-start gap-3 p-3.5 bg-[#0D0E10] border border-[#801C2B]/60 rounded-lg mb-5">
        <AlertTriangle className="w-4 h-4 text-[#B51F32] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 text-xs text-[#D8D8D5] leading-relaxed">
          Are you sure you want to delete{' '}
          <span className="font-medium text-[#F2F1ED] break-all">{title}</span>? Anyone using its
          URL or raw endpoint will immediately receive a 404 error.
        </div>
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onClose} disabled={deleting}>
          Cancel
        </Button>
        <Button
          variant="danger"
          size="sm"
          loading={deleting}
          loadingText="Deleting..."
          onClick={onConfirm}
        >
          Delete Paste
        </Button>
      </div>
    </ModalFrame>
  );
}

export function RenamePasteModal({
  open,
  initialTitle,
  saving,
  onClose,
  onConfirm,
}: {
  open: boolean;
  initialTitle: string;
  saving: boolean;
  onClose: () => void;
  onConfirm: (nextTitle: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);

  useEffect(() => {
    if (open) setTitle(initialTitle);
  }, [open, initialTitle]);

  return (
    <ModalFrame
      open={open}
      title="Rename Paste"
      subtitle="Update the display title shown in your library and public explorer."
      onClose={saving ? () => {} : onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(title.trim());
        }}
        className="space-y-4"
      >
        <div>
          <label
            htmlFor="naero-rename-paste"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-2"
          >
            Paste Title
          </label>
          <input
            id="naero-rename-paste"
            type="text"
            autoFocus
            maxLength={PASTE_MAX_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Untitled paste"
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-lg text-sm text-[#F2F1ED] placeholder-[#666A73] outline-none transition-colors"
          />
          <p className="mt-1.5 font-mono text-[10px] text-[#666A73]">
            Leave empty to auto-generate a timestamped title.
          </p>
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={saving}
            loadingText="Saving..."
          >
            Save Title
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}

const VIS_ICON: Record<PasteVisibility, typeof Globe> = {
  public: Globe,
  unlisted: Link2,
  private: Lock,
};

export function VisibilityPasteModal({
  open,
  currentVisibility,
  saving,
  onClose,
  onConfirm,
}: {
  open: boolean;
  currentVisibility: PasteVisibility;
  saving: boolean;
  onClose: () => void;
  onConfirm: (nextVisibility: PasteVisibility) => void;
}) {
  const [selected, setSelected] = useState<PasteVisibility>(currentVisibility);

  useEffect(() => {
    if (open) setSelected(currentVisibility);
  }, [open, currentVisibility]);

  return (
    <ModalFrame
      open={open}
      title="Change Visibility"
      subtitle="Control who can discover and read this paste and its raw link."
      onClose={saving ? () => {} : onClose}
    >
      <div className="space-y-2 mb-5">
        {PASTE_VISIBILITIES.map((opt) => {
          const Icon = VIS_ICON[opt.id];
          const active = selected === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSelected(opt.id)}
              className={cn(
                'w-full flex items-start gap-3 p-3.5 text-left rounded-lg border transition-colors cursor-pointer',
                active
                  ? 'bg-[#1B1D21] border-[#B51F32]'
                  : 'bg-[#0D0E10] border-[#24262B] hover:border-[#383B42]'
              )}
            >
              <Icon
                className={cn('w-4 h-4 mt-0.5 shrink-0', active ? 'text-[#B51F32]' : 'text-[#92949A]')}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#F2F1ED]">
                  {opt.label}
                </p>
                <p className="text-xs text-[#92949A] mt-0.5">{opt.description}</p>
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          loadingText="Updating..."
          disabled={selected === currentVisibility}
          onClick={() => onConfirm(selected)}
        >
          Update Visibility
        </Button>
      </div>
    </ModalFrame>
  );
}

const REPORT_REASONS = [
  'Malware or malicious code',
  'Phishing or credential theft',
  'Doxxing or private information',
  'Spam or abusive content',
  'Copyright or stolen script',
  'Other',
];

export function ReportPasteModal({
  open,
  title,
  submitting,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (reason: string, details: string) => void;
}) {
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');

  useEffect(() => {
    if (open) {
      setReason(REPORT_REASONS[0]);
      setDetails('');
    }
  }, [open]);

  return (
    <ModalFrame
      open={open}
      title="Report Paste"
      subtitle={`Flag "${title}" for moderation review.`}
      onClose={submitting ? () => {} : onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(reason, details.trim());
        }}
        className="space-y-4"
      >
        <div>
          <label
            htmlFor="naero-report-reason"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-2"
          >
            Reason
          </label>
          <select
            id="naero-report-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full h-10 px-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-lg text-sm text-[#F2F1ED] outline-none"
          >
            {REPORT_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="naero-report-details"
            className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A] mb-2"
          >
            Additional Details (Optional)
          </label>
          <textarea
            id="naero-report-details"
            rows={4}
            maxLength={1000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Share context so our team can review this quickly..."
            className="w-full p-3 bg-[#08090B] border border-[#383B42] focus:border-[#B51F32] rounded-lg text-xs text-[#F2F1ED] placeholder-[#666A73] outline-none resize-none"
          />
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger"
            size="sm"
            loading={submitting}
            loadingText="Submitting..."
          >
            <Flag className="w-3.5 h-3.5" aria-hidden="true" />
            Submit Report
          </Button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function PreviewPasteModal({
  open,
  title,
  language,
  visibility,
  content,
  onClose,
}: {
  open: boolean;
  title: string;
  language: PasteLanguageId;
  visibility: PasteVisibility;
  content: string;
  onClose: () => void;
}) {
  const VisIcon = visibility === 'public' ? Globe : visibility === 'unlisted' ? EyeOff : Eye;
  return (
    <ModalFrame
      open={open}
      title={title || 'Untitled Paste Preview'}
      subtitle={`Read-only preview · ${visibility.toUpperCase()}`}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#92949A]">
        <VisIcon className="w-3.5 h-3.5 text-[#D8D8D5]" aria-hidden="true" />
        <span>Preview mode — unsaved changes are not published yet</span>
      </div>
      <PasteCodeEditor
        mode="view"
        value={content}
        language={language}
        heightClass="h-[58vh]"
        filename={title || undefined}
        showClear={false}
        compactToolbar
      />
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close Preview
        </Button>
      </div>
    </ModalFrame>
  );
}
