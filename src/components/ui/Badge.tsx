import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/designSystem';

export type BadgeVariant = 'minimal' | 'neutral' | 'outlined' | 'filled' | 'accent';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  children: ReactNode;
}

const BADGE_VARIANT_CLASSES: Record<BadgeVariant, string> = {
  minimal: 'text-[#666A73] bg-transparent border-transparent px-0',
  neutral: 'text-[#D8D8D5] bg-[#1B1D21] border-[#24262B]',
  outlined: 'text-[#92949A] bg-transparent border-[#383B42]',
  filled: 'text-[#08090B] bg-[#F2F1ED] border-[#F2F1ED] font-medium',
  accent: 'text-[#F2F1ED] bg-[#B51F32] border-[#B51F32] font-medium',
};

const BADGE_SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: 'h-5 px-2 text-[9.5px] rounded-[2px]',
  md: 'h-6 px-2.5 text-[10px] rounded-[2px]',
};

export function Badge({
  variant = 'neutral',
  size = 'sm',
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center gap-1 border font-mono uppercase tracking-[0.14em] whitespace-nowrap shrink-0 leading-none select-none',
        BADGE_SIZE_CLASSES[size],
        BADGE_VARIANT_CLASSES[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}
