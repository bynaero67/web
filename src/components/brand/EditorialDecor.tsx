import { cn } from '../../lib/designSystem';

/** Meaningful vertical Japanese editorial caption (used sparingly on magazine rails) */
export function VerticalJpCaption({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'jp-vertical select-none pointer-events-none text-[11px] font-light text-[#666A73] leading-none',
        className
      )}
    >
      {text}
    </span>
  );
}

/** Minimal editorial metadata row with tiny crimson square indicator */
export function EditorialKicker({
  children,
  jp,
  accent = false,
  className,
}: {
  children: React.ReactNode;
  jp?: string;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.22em] text-[#92949A]',
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn('inline-block w-1.5 h-1.5 shrink-0', accent ? 'bg-[#B51F32]' : 'bg-[#666A73]')}
      />
      <span>{children}</span>
      {jp && (
        <>
          <span aria-hidden="true" className="text-[#383B42]">/</span>
          <span className="font-jp tracking-[0.14em] text-[#666A73]">{jp}</span>
        </>
      )}
    </div>
  );
}

/** Whisper-quiet horizontal editorial ticker divider */
export function EditorialTicker({
  items = [
    'NAERO / EST. 2026',
    'SCRIPT EXECUTION PLATFORM',
    'RUNTIME v1.0',
    'UNIVERSAL LOADER',
    'KEY VERIFIED ACCESS',
  ],
  className,
}: {
  items?: string[];
  className?: string;
}) {
  const row = [...items, ...items, ...items];
  return (
    <div
      aria-hidden="true"
      className={cn(
        'w-full overflow-hidden border-y border-[#24262B] bg-[#0D0E10] py-3 select-none',
        className
      )}
    >
      <div className="ed-marquee-track flex items-center gap-12">
        {row.map((item, idx) => (
          <span
            key={`${item}-${idx}`}
            className="inline-flex items-center gap-12 font-mono text-[10px] uppercase tracking-[0.24em] text-[#666A73] whitespace-nowrap"
          >
            <span>{item}</span>
            <span className="w-1 h-1 bg-[#B51F32]" />
          </span>
        ))}
      </div>
    </div>
  );
}

/** Hairline horizontal editorial divider with optional index number */
export function EditorialRule({
  label,
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-4', className)}>
      {label && (
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#666A73] shrink-0">
          {label}
        </span>
      )}
      <div className="h-px flex-1 bg-[#24262B]" />
    </div>
  );
}
