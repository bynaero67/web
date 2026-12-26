import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, CheckCircle2, HelpCircle, X, XCircle } from 'lucide-react';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import { NaeroButton } from '../buttons/NaeroButton';

export interface NaeroModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closeOnBackdrop?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
}

const SIZE_MAP = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-xl',
  xl: 'max-w-3xl',
};

export function NaeroModal({
  open,
  onClose,
  title,
  description,
  icon,
  size = 'md',
  closeOnBackdrop = true,
  footer,
  children,
}: NaeroModalProps) {
  const shouldReduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="naero-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduce ? 0 : 0.2, ease: NAERO_TOKENS.ease }}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#08090B]/76 backdrop-blur-md"
          onMouseDown={(e) => {
            if (closeOnBackdrop && e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: shouldReduce ? 0 : NAERO_TOKENS.timing.modal, ease: NAERO_TOKENS.easing.enter }}
            className={cn(
              'relative w-full max-h-[calc(100dvh-2rem)] flex flex-col rounded-[16px] border border-[#24262B] bg-gradient-to-b from-[#23252C] to-[#171920] shadow-[0_32px_84px_-18px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(241, 239, 233,0.07)] overflow-hidden',
              SIZE_MAP[size]
            )}
          >
            <div className="px-5 py-4 border-b border-[#24262B] flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                {icon && (
                  <div className="w-9 h-9 rounded-[10px] border border-[#24262B] bg-[#171920] flex items-center justify-center shrink-0">
                    {icon}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-[#F2F1ED] tracking-tight">{title}</h3>
                  {description && <p className="mt-1 text-xs text-[#D8D8D5] leading-relaxed">{description}</p>}
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={shouldReduce ? undefined : { scale: 0.9 }}
                onClick={onClose}
                aria-label="Close modal"
                className="naero-ui-control naero-ui-focus p-1.5 rounded-[8px] text-[#D8D8D5] hover:text-[#F2F1ED] hover:bg-[#24262B] cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            {children && (
              <div className="p-5 text-xs text-[#D8D8D5] leading-relaxed overflow-y-auto naero-ui-scroll">
                {children}
              </div>
            )}

            {footer && (
              <div className="px-5 py-3.5 border-t border-[#24262B] bg-[#141518]/90 flex items-center justify-end gap-2.5 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface SemanticModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  loading?: boolean;
  destructive?: boolean;
  children?: ReactNode;
}

export function ConfirmationModal({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  loading = false,
  destructive = false,
  children,
}: SemanticModalProps) {
  return (
    <NaeroModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      icon={
        destructive ? (
          <AlertTriangle className="w-4 h-4 text-[#B51F32]" />
        ) : (
          <HelpCircle className="w-4 h-4 text-[#A8ABB2]" />
        )
      }
      footer={
        <>
          <NaeroButton variant="secondary" size="sm" onClick={onClose}>
            {cancelLabel}
          </NaeroButton>
          <NaeroButton
            variant={destructive ? 'danger' : 'primary'}
            size="sm"
            loading={loading}
            onClick={() => {
              onConfirm?.();
              onClose();
            }}
          >
            {confirmLabel}
          </NaeroButton>
        </>
      }
    >
      {children}
    </NaeroModal>
  );
}

export function WarningModal({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Proceed Anyway',
  cancelLabel = 'Cancel',
  onConfirm,
  children,
}: SemanticModalProps) {
  return (
    <NaeroModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      icon={<AlertTriangle className="w-4 h-4 text-[#92949A]" />}
      footer={
        <>
          <NaeroButton variant="secondary" size="sm" onClick={onClose}>
            {cancelLabel}
          </NaeroButton>
          <NaeroButton
            variant="danger"
            size="sm"
            onClick={() => {
              onConfirm?.();
              onClose();
            }}
          >
            {confirmLabel}
          </NaeroButton>
        </>
      }
    >
      {children}
    </NaeroModal>
  );
}

export function SuccessModal({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Done',
  children,
}: SemanticModalProps) {
  return (
    <NaeroModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      icon={<CheckCircle2 className="w-4 h-4 text-[#F2F1ED]" />}
      footer={
        <NaeroButton variant="success" size="sm" onClick={onClose}>
          {confirmLabel}
        </NaeroButton>
      }
    >
      {children}
    </NaeroModal>
  );
}

export function ErrorModal({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Dismiss',
  children,
}: SemanticModalProps) {
  return (
    <NaeroModal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      icon={<XCircle className="w-4 h-4 text-[#B51F32]" />}
      footer={
        <NaeroButton variant="danger" size="sm" onClick={onClose}>
          {confirmLabel}
        </NaeroButton>
      }
    >
      {children}
    </NaeroModal>
  );
}

export interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'left' | 'right';
  children: ReactNode;
  footer?: ReactNode;
}

export function SideDrawer({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  children,
  footer,
}: SideDrawerProps) {
  const shouldReduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="naero-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduce ? 0.12 : 0.2, ease: NAERO_TOKENS.easing.standard }}
          className={cn(
            'fixed inset-0 z-50 flex bg-[#08090B]/75 backdrop-blur-sm',
            side === 'right' ? 'justify-end' : 'justify-start'
          )}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.aside
            key="naero-drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={shouldReduce ? { opacity: 0 } : { opacity: 0.92, x: side === 'right' ? '100%' : '-100%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={shouldReduce ? { opacity: 0 } : { opacity: 0.85, x: side === 'right' ? '100%' : '-100%' }}
            transition={{ duration: shouldReduce ? 0.12 : 0.28, ease: NAERO_TOKENS.easing.enter }}
            className={cn(
              'w-full max-w-md h-full bg-[#141518] border-[#24262B] flex flex-col shadow-[0_0_64px_rgba(0,0,0,0.7)]',
              side === 'right' ? 'border-l' : 'border-r'
            )}
          >
            <div className="px-5 py-4 border-b border-[#24262B] flex items-center justify-between gap-3 bg-[#141518]">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#F2F1ED] truncate">{title}</h3>
                {subtitle && <p className="text-xs text-[#D8D8D5] truncate mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="naero-ui-control naero-ui-focus p-1.5 rounded-[8px] text-[#D8D8D5] hover:text-[#F2F1ED] hover:bg-[#24262B] cursor-pointer transition-colors active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto naero-ui-scroll p-5">{children}</div>
            {footer && (
              <div className="px-5 py-4 border-t border-[#24262B] bg-[#141518] flex items-center justify-end gap-2">
                {footer}
              </div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
