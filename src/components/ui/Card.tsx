import type { HTMLAttributes, MouseEvent, ReactNode } from 'react';
import { cn } from '../../lib/designSystem';
import { RippleLayer, useRipple } from '../motion/Ripple';

export type CardVariant =
  | 'elevated'
  | 'minimal'
  | 'showcase'
  | 'image'
  | 'editorial'
  | 'compact'
  | 'promo';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  interactive?: boolean;
  selected?: boolean;
  children: ReactNode;
}

const CARD_VARIANT_CLASSES: Record<CardVariant, string> = {
  elevated: 'relative overflow-hidden rounded-[2px] bg-[#141518] border border-[#24262B] p-6',
  minimal: 'relative overflow-hidden rounded-[2px] bg-[#0D0E10] border border-[#24262B] p-5',
  showcase: 'relative overflow-hidden rounded-[2px] bg-[#141518] border border-[#383B42] p-7',
  image: 'relative overflow-hidden rounded-[2px] bg-[#141518] border border-[#24262B]',
  editorial: 'border-t border-[#24262B] pt-6 pb-2 bg-transparent',
  compact: 'relative overflow-hidden rounded-[2px] bg-[#141518] border border-[#24262B] px-4 py-3',
  promo: 'relative overflow-hidden rounded-[2px] bg-[#141518] border border-[#383B42] p-7',
};

export function Card({
  variant = 'elevated',
  interactive = false,
  selected = false,
  className,
  children,
  onClick,
  ...props
}: CardProps) {
  const { ripples, triggerRipple } = useRipple(!interactive);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (interactive) triggerRipple(e);
    onClick?.(e);
  };

  return (
    <div
      onClick={handleClick}
      className={cn(
        'group',
        CARD_VARIANT_CLASSES[variant],
        interactive &&
          'transition-colors duration-200 hover:border-[#B51F32]/70 hover:bg-[#1B1D21] cursor-pointer',
        selected && 'border-[#B51F32]',
        className
      )}
      {...props}
    >
      {interactive && variant !== 'editorial' && <RippleLayer ripples={ripples} />}
      {children}
    </div>
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5', className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn('font-display text-lg font-medium tracking-[-0.02em] text-[#F2F1ED]', className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm leading-relaxed text-[#92949A]', className)} {...props} />;
}
