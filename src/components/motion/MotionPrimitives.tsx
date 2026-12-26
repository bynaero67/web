import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const NAERO_EASE = [0.22, 1, 0.36, 1] as const;

interface WordRevealProps {
  text: string;
  className?: string;
  delay?: number;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  staggerMs?: number;
}

export function WordReveal({
  text,
  className,
  delay = 0,
  as = 'h2',
  staggerMs = 48,
}: WordRevealProps) {
  const shouldReduce = useReducedMotion();
  const words = text.split(' ');
  const Tag = as;

  if (shouldReduce) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={className}>
      {words.map((word, index) => (
        <span key={`${word}-${index}`} className="inline-block overflow-hidden align-top">
          <motion.span
            className="inline-block will-change-[transform,opacity,filter]"
            initial={{ opacity: 0, y: '115%', filter: 'blur(6px)' }}
            whileInView={{ opacity: 1, y: '0%', filter: 'blur(0px)' }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{
              duration: 0.56,
              delay: delay + (index * staggerMs) / 1000,
              ease: NAERO_EASE,
            }}
          >
            {word}
            {index < words.length - 1 ? '\u00A0' : ''}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

interface CharRevealProps {
  text: string;
  className?: string;
  delay?: number;
}

export function CharReveal({ text, className, delay = 0 }: CharRevealProps) {
  const shouldReduce = useReducedMotion();
  const words = text.split(' ');

  if (shouldReduce) {
    return <span className={className}>{text}</span>;
  }

  let charCounter = 0;

  return (
    <span className={className} aria-label={text}>
      {words.map((word, wordIdx) => (
        <span key={`w-${wordIdx}`} className="inline-block whitespace-nowrap" aria-hidden="true">
          {word.split('').map((char, charIdx) => {
            const idx = charCounter++;
            return (
              <motion.span
                key={`c-${wordIdx}-${charIdx}`}
                className="inline-block will-change-transform"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.42,
                  delay: delay + idx * 0.018,
                  ease: NAERO_EASE,
                }}
              >
                {char}
              </motion.span>
            );
          })}
          {wordIdx < words.length - 1 ? '\u00A0' : ''}
        </span>
      ))}
    </span>
  );
}

interface ScrollSectionProps extends HTMLMotionProps<'section'> {
  children: ReactNode;
  delay?: number;
}

export function ScrollSection({ children, className, delay = 0, ...rest }: ScrollSectionProps) {
  const shouldReduce = useReducedMotion();

  if (shouldReduce) {
    return <section className={className}>{children}</section>;
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 36, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: 0.62, delay, ease: NAERO_EASE }}
      className={className}
      {...rest}
    >
      {children}
    </motion.section>
  );
}

interface NaeroButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  children: ReactNode;
}

export function NaeroButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  ...props
}: NaeroButtonProps) {
  const shouldReduce = useReducedMotion();

  const variantClasses = {
    primary:
      'bg-[#D8D8D5] text-[#08090B] border border-[#383B42] hover:bg-[#F2F1ED] hover:shadow-[0_0_24px_rgba(0,0,0,0.65)]',
    secondary:
      'bg-[#141518] text-white border border-[#24262B] hover:bg-[#24262B] hover:border-[#383B42]',
    ghost:
      'bg-transparent text-[#F2F1ED] border border-transparent hover:text-white hover:bg-[#141518]',
  }[variant];

  const sizeClasses = {
    sm: 'px-3.5 py-2 text-xs',
    md: 'px-5 py-2.5 text-sm',
    lg: 'px-6 py-3 text-sm',
  }[size];

  return (
    <motion.button
      whileHover={shouldReduce || disabled || loading ? undefined : { scale: 1.02 }}
      whileTap={shouldReduce || disabled || loading ? undefined : { scale: 0.98 }}
      transition={{ duration: 0.16, ease: NAERO_EASE }}
      disabled={disabled || loading}
      className={cn(
        'group inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
        variantClasses,
        sizeClasses,
        className
      )}
      {...(props as HTMLMotionProps<'button'>)}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </motion.button>
  );
}
