import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, CheckCircle2, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab } from '../../types/naero';
import { ShatterLogo } from '../brand/ShatterLogo';
import { Button } from '../ui/Button';
import { NaeroPremiumLoader } from '../ui/NaeroFeedback';
import { useToast } from '../ui/Toast';

interface ClaimViewProps {
  onNavigate: (tab: AppTab) => void;
}

interface ClaimResult {
  ok: boolean;
  alreadyClaimed?: boolean;
  key?: string;
  keyPreview?: string;
  planName?: string;
  expiresAt?: string;
  error?: string;
}

export function ClaimView({ onNavigate }: ClaimViewProps) {
  const [loading, setLoading] = useState(true);
  const [claim, setClaim] = useState<ClaimResult | null>(null);
  const [copied, setCopied] = useState(false);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  useEffect(() => {
    let active = true;
    const executeClaim = async () => {
      setLoading(true);
      const res = await apiFetch<ClaimResult>('/api/keys/claim', {
        method: 'POST',
      });
      if (!active) return;
      setClaim(res.data);
      setLoading(false);
    };
    void executeClaim();
    return () => {
      active = false;
    };
  }, []);

  const handleCopy = async () => {
    if (!claim?.key) return;
    try {
      await navigator.clipboard.writeText(claim.key);
      setCopied(true);
      toast({
        type: 'success',
        title: 'Access Key Copied',
        description: 'Ready to paste inside the Naero Loader.',
      });
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast({ type: 'error', title: 'Copy Failed', description: 'Select the key manually.' });
    }
  };

  return (
    <div className="min-h-[calc(100vh-9rem)] flex items-center justify-center px-4 py-12">
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: NAERO_TOKENS.ease }}
        className="pb-panel w-full max-w-md rounded-2xl p-6 sm:p-7"
      >
        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center text-center gap-3">
            <NaeroPremiumLoader size={38} label="Validating verification session" />
            <p className="text-sm font-medium text-white">Validating verification session...</p>
            <p className="text-xs text-[#666A73]">
              Confirming checkpoint completion with the server.
            </p>
          </div>
        ) : claim?.ok && claim.key ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F2F1ED]/10 border border-[#B51F32]/30 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-[#F2F1ED]" />
                </div>
                <div>
                  <h1 className="font-display text-base font-semibold text-white">
                    Access Key Claimed
                  </h1>
                  <p className="text-[11px] text-[#D8D8D5]">
                    {claim.planName} ·{' '}
                    {claim.alreadyClaimed ? 'Existing session receipt' : 'Issued'}
                  </p>
                </div>
              </div>
              <ShatterLogo size="sm" interactive={false} />
            </div>

            <div className="rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3.5">
              <p className="text-[10px] font-mono text-[#666A73] mb-1">LICENSE KEY</p>
              <code className="block font-mono text-sm font-semibold text-white select-all break-all">
                {claim.key}
              </code>
            </div>

            <div className="flex items-center justify-between gap-3 text-xs text-[#D8D8D5]">
              <span>
                Expires:{' '}
                <strong className="text-white">
                  {claim.expiresAt ? new Date(claim.expiresAt).toLocaleString() : '—'}
                </strong>
              </span>
              <Button variant="primary" size="sm" onClick={() => void handleCopy()}>
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Key</span>
                  </>
                )}
              </Button>
            </div>

            <div className="pt-3 border-t border-[#24262B] flex items-center justify-between">
              <Button variant="ghost" size="sm" onClick={() => onNavigate('loader')}>
                <KeyRound className="w-3.5 h-3.5" />
                <span>Open Loader</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('keys')}>
                <span>Key Portal</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-center py-2">
            <div className="w-11 h-11 rounded-xl bg-[#B51F32]/12 border border-[#B51F32]/35 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-5 h-5 text-[#B51F32]" />
            </div>
            <div>
              <h1 className="font-display text-lg font-semibold text-white">Access Denied</h1>
              <p className="mt-2 text-xs text-[#D8D8D5] leading-relaxed">
                {claim?.error ||
                  'Verification must be completed through the checkpoint flow before claiming an access key.'}
              </p>
            </div>
            <div className="pt-2 flex items-center justify-center gap-2.5">
              <Button variant="premium" size="md" onClick={() => onNavigate('get-access')}>
                <span>Return to Get Access</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
