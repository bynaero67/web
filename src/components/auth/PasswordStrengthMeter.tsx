import { useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Shield } from 'lucide-react';
import zxcvbn from 'zxcvbn';
import { NAERO_TOKENS } from '../../lib/designSystem';

interface PasswordStrengthMeterProps {
  password: string;
  userInputs?: string[];
}

const LEVELS = [
  { label: 'Very Weak', color: '#B51F32', textClass: 'text-[#B51F32]' },
  { label: 'Weak', color: '#801C2B', textClass: 'text-[#D8D8D5]' },
  { label: 'Medium', color: '#666A73', textClass: 'text-[#92949A]' },
  { label: 'Strong', color: '#A8ABB2', textClass: 'text-[#D8D8D5]' },
  { label: 'Very Strong', color: '#F2F1ED', textClass: 'text-[#F2F1ED]' },
] as const;

export function PasswordStrengthMeter({ password, userInputs = [] }: PasswordStrengthMeterProps) {
  const shouldReduce = useReducedMotion();

  const analysis = useMemo(() => {
    const meetsLength = password.length >= 8;
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasNumber = /\d/.test(password);
    const hasSpecial = /[^A-Za-z0-9]/.test(password);

    const checks = [
      { id: 'len', label: 'At least 8 characters', passed: meetsLength },
      { id: 'upper', label: 'Uppercase letter', passed: hasUpper },
      { id: 'lower', label: 'Lowercase letter', passed: hasLower },
      { id: 'num', label: 'Number', passed: hasNumber },
      { id: 'special', label: 'Special character', passed: hasSpecial },
    ];

    if (!password) {
      return {
        isEmpty: true,
        label: 'Empty',
        color: '#24262B',
        textClass: 'text-[#666A73]',
        activeSegments: 0,
        checks,
        crackTime: '—',
        tip: 'Use a strong mix of letters, numbers, and symbols.',
      };
    }

    const res = zxcvbn(password, userInputs);
    const rulesPassed = checks.filter((c) => c.passed).length;

    let score: number = res.score;
    if (!meetsLength) {
      score = 0;
    } else if (rulesPassed <= 2) {
      score = Math.min(score, 1);
    } else if (rulesPassed === 3 || rulesPassed === 4) {
      score = Math.min(Math.max(score, 2), 3);
    } else if (rulesPassed === 5 && res.score >= 3) {
      score = 4;
    }

    const level = LEVELS[Math.max(0, Math.min(4, score))] ?? LEVELS[0];
    const crackTime = String(
      res.crack_times_display.offline_slow_hashing_1e4_per_second || 'instant'
    );

    const tip = !meetsLength
      ? 'Add at least 8 characters to continue.'
      : rulesPassed < 5
        ? 'Complete the remaining requirements for stronger protection.'
        : res.feedback.warning || 'Strong password ready for your account.';

    return {
      isEmpty: false,
      label: level.label,
      color: level.color,
      textClass: level.textClass,
      activeSegments: score + 1,
      checks,
      crackTime,
      tip,
    };
  }, [password, userInputs]);

  if (analysis.isEmpty) {
    return null;
  }

  return (
    <motion.div
      initial={shouldReduce ? false : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: NAERO_TOKENS.ease }}
      aria-live="polite"
      className="mt-2 bg-[#0D0E10] border border-[#24262B] p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className={`w-3.5 h-3.5 ${analysis.textClass}`} aria-hidden="true" />
          <AnimatePresence mode="wait">
            <motion.span
              key={analysis.label}
              initial={shouldReduce ? false : { opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.14 }}
              className={`font-mono text-[10px] uppercase tracking-[0.18em] ${analysis.textClass}`}
            >
              {analysis.label}
            </motion.span>
          </AnimatePresence>
        </div>

        <span className="text-[10px] font-mono text-[#666A73] tabular-nums">
          Est. {analysis.crackTime}
        </span>
      </div>

      {/* Minimal hairline strength rail */}
      <div
        className="grid grid-cols-5 gap-1.5"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuetext={analysis.label}
        aria-valuenow={analysis.activeSegments}
        aria-label={`Password strength: ${analysis.label}`}
      >
        {Array.from({ length: 5 }).map((_, idx) => {
          const filled = idx < analysis.activeSegments;
          return (
            <div key={idx} className="h-1 bg-[#1B1D21] overflow-hidden">
              <motion.div
                className="h-full w-full origin-left"
                initial={false}
                animate={{
                  scaleX: filled ? 1 : 0,
                  backgroundColor: filled ? analysis.color : '#24262B',
                }}
                transition={{ duration: shouldReduce ? 0 : 0.22, delay: idx * 0.025, ease: NAERO_TOKENS.ease }}
              />
            </div>
          );
        })}
      </div>

      {/* 5-rule live checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 pt-0.5">
        {analysis.checks.map((chk) => (
          <div
            key={chk.id}
            className={`flex items-center gap-2 font-mono text-[10px] transition-colors duration-150 ${
              chk.passed ? 'text-[#F2F1ED]' : 'text-[#666A73]'
            }`}
          >
            <motion.span
              animate={{ scale: chk.passed ? [0.85, 1.08, 1] : 1 }}
              transition={{ duration: 0.2 }}
              className={`w-3.5 h-3.5 border flex items-center justify-center shrink-0 transition-colors duration-150 ${
                chk.passed
                  ? 'bg-[#F2F1ED] border-[#F2F1ED] text-[#08090B]'
                  : 'bg-[#141518] border-[#24262B] text-transparent'
              }`}
            >
              <Check className="w-2.5 h-2.5" strokeWidth={2.5} aria-hidden="true" />
            </motion.span>
            <span className="truncate">{chk.label}</span>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-[#92949A] leading-relaxed border-t border-[#24262B] pt-2.5 font-light">
        {analysis.tip}
      </p>
    </motion.div>
  );
}
