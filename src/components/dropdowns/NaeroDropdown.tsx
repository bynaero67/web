import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useKeyboardNavigation } from '../../hooks/useKeyboardNavigation';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import type { NaeroDropdownOption } from '../../types/ui-system';

export interface NaeroDropdownProps {
  options: NaeroDropdownOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, option: NaeroDropdownOption) => void;
  label?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
}

export function NaeroDropdown({
  options,
  value,
  defaultValue,
  onChange,
  label,
  placeholder = 'Select option...',
  searchPlaceholder = 'Filter options...',
  searchable = false,
  emptyMessage = 'No matching options',
  disabled = false,
  className,
}: NaeroDropdownProps) {
  const [internal, setInternal] = useState(defaultValue ?? '');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const outsideRefs = useMemo(() => [containerRef, menuRef], []);
  const id = useId();
  const shouldReduce = useReducedMotion();

  const currentValue = value !== undefined ? value : internal;
  const selectedOption = useMemo(
    () => options.find((o) => o.value === currentValue) ?? null,
    [currentValue, options]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.description?.toLowerCase().includes(q) ||
        o.group?.toLowerCase().includes(q)
    );
  }, [options, query]);

  const { activeIndex, setActiveIndex, moveNext, movePrev, moveFirst, moveLast } =
    useKeyboardNavigation(filteredOptions.length, (idx) => Boolean(filteredOptions[idx]?.disabled));

  const closeMenu = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActiveIndex(-1);
  }, [setActiveIndex]);

  useOutsideClick(outsideRefs, open, closeMenu);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const searchExtra = searchable ? 50 : 0;
    const desiredHeight = Math.min(240 + searchExtra, 310);
    const openUp = spaceBelow < Math.min(180, desiredHeight) && spaceAbove > spaceBelow;
    const availableHeight = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(240, availableHeight - searchExtra));
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));

    setMenuCoords(
      openUp
        ? {
            bottom: window.innerHeight - rect.top + gap,
            left,
            width,
            maxHeight,
            openUp: true,
          }
        : {
            top: rect.bottom + gap,
            left,
            width,
            maxHeight,
            openUp: false,
          }
    );
  }, [searchable]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition, filteredOptions.length]);

  // Smoothly scroll highlighted option into view during keyboard navigation
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const selectOption = (opt: NaeroDropdownOption) => {
    if (opt.disabled) return;
    if (value === undefined) setInternal(opt.value);
    onChange?.(opt.value, opt);
    closeMenu();
  };

  const openMenu = () => {
    if (disabled) return;
    updatePosition();
    setOpen(true);
    const idx = filteredOptions.findIndex((o) => o.value === currentValue && !o.disabled);
    setActiveIndex(idx >= 0 ? idx : 0);
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 30);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveNext();
        break;
      case 'ArrowUp':
        e.preventDefault();
        movePrev();
        break;
      case 'Home':
        e.preventDefault();
        moveFirst();
        break;
      case 'End':
        e.preventDefault();
        moveLast();
        break;
      case 'Enter':
        e.preventDefault();
        if (activeIndex >= 0 && filteredOptions[activeIndex]) {
          selectOption(filteredOptions[activeIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
        break;
    }
  };

  // Group options preserving encounter order
  const grouped = useMemo(() => {
    const groups: Array<{
      name: string | null;
      items: Array<{ opt: NaeroDropdownOption; flatIndex: number }>;
    }> = [];
    const byName = new Map<string, number>();

    filteredOptions.forEach((opt, flatIndex) => {
      const groupKey = opt.group || '';
      if (!byName.has(groupKey)) {
        byName.set(groupKey, groups.length);
        groups.push({ name: opt.group || null, items: [] });
      }
      groups[byName.get(groupKey)!].items.push({ opt, flatIndex });
    });
    return groups;
  }, [filteredOptions]);

  const menuStyle: CSSProperties | undefined = menuCoords
    ? {
        position: 'fixed',
        top: menuCoords.top,
        bottom: menuCoords.bottom,
        left: menuCoords.left,
        width: menuCoords.width,
        zIndex: 9999,
      }
    : undefined;

  const menuContent = (
    <AnimatePresence>
      {open && menuCoords && (
        <motion.div
          ref={menuRef}
          role="listbox"
          onKeyDown={handleKeyDown}
          style={menuStyle}
          initial={
            shouldReduce
              ? { opacity: 0 }
              : { opacity: 0, y: menuCoords.openUp ? 6 : -6, scale: 0.98 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            shouldReduce
              ? { opacity: 0 }
              : { opacity: 0, y: menuCoords.openUp ? 4 : -4, scale: 0.985 }
          }
          transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
          className={cn(
            'relative rounded-[2px] border border-[#383B42] bg-[#141518]/98 backdrop-blur-xl shadow-[0_28px_72px_-16px_rgba(0,0,0,0.95),0_0_0_1px_rgba(242,241,237,0.04)] overflow-hidden',
            menuCoords.openUp ? 'origin-bottom' : 'origin-top'
          )}
        >
          {searchable && (
            <div className="p-2 border-b border-[#24262B] bg-[#0D0E10]">
              <div className="ed-input-wrap relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#666A73] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={searchPlaceholder}
                  className="naero-ui-control w-full h-8 pl-8 pr-7 rounded-[1px] bg-[#08090B] border border-[#24262B] text-xs text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#B51F32] transition-colors"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setQuery('')}
                    className="absolute right-2 text-[#666A73] hover:text-[#F2F1ED] cursor-pointer transition-colors"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div
            style={{ maxHeight: menuCoords.maxHeight }}
            className="overflow-y-auto naero-ui-scroll p-1.5 space-y-1"
          >
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-[#666A73]">{emptyMessage}</div>
            ) : (
              grouped.map((group) => (
                <div key={group.name || '__ungrouped'} className="space-y-0.5">
                  {group.name && (
                    <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-[#666A73]">
                      {group.name}
                    </div>
                  )}
                  {group.items.map(({ opt, flatIndex }) => {
                    const isSelected = opt.value === currentValue;
                    const isFocused = flatIndex === activeIndex && !opt.disabled;
                    return (
                      <button
                        key={opt.value}
                        ref={(el) => {
                          optionRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onMouseEnter={() => {
                          if (!opt.disabled) setActiveIndex(flatIndex);
                        }}
                        onClick={() => selectOption(opt)}
                        className={cn(
                          'naero-ui-control relative w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[1px] text-left transition-colors duration-150',
                          opt.disabled
                            ? 'opacity-35 cursor-not-allowed text-[#666A73]'
                            : isSelected
                              ? 'text-[#F2F1ED] font-medium cursor-pointer'
                              : isFocused
                                ? 'text-[#F2F1ED] cursor-pointer'
                                : 'text-[#92949A] hover:text-[#F2F1ED] cursor-pointer'
                        )}
                      >
                        {isFocused && !isSelected && (
                          <motion.span
                            layoutId={shouldReduce ? undefined : `${id}-focus-bg`}
                            transition={NAERO_TOKENS.spring.snappy}
                            className="pointer-events-none absolute inset-0 rounded-[1px] bg-[#1B1D21] border-l border-[#383B42]"
                          />
                        )}

                        {isSelected && (
                          <motion.span
                            layoutId={shouldReduce ? undefined : `${id}-selected-bg`}
                            transition={NAERO_TOKENS.spring.snappy}
                            className="pointer-events-none absolute inset-0 rounded-[1px] bg-[#1B1D21] border-l-2 border-[#B51F32]"
                          />
                        )}

                        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                          {opt.icon && (
                            <span
                              className={cn(
                                'w-6 h-6 rounded-[2px] flex items-center justify-center shrink-0 transition-colors',
                                isSelected
                                  ? 'bg-[#B51F32]/15 text-[#F2F1ED]'
                                  : isFocused
                                    ? 'bg-[#24262B] text-[#F2F1ED]'
                                    : 'bg-[#0D0E10] text-[#92949A]'
                              )}
                            >
                              {opt.icon}
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs truncate">{opt.label}</p>
                            {opt.description && (
                              <p
                                className={cn(
                                  'text-[10px] truncate mt-0.5',
                                  isSelected ? 'text-[#92949A]' : 'text-[#666A73]'
                                )}
                              >
                                {opt.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <motion.span
                            initial={shouldReduce ? false : { scale: 0.6, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ duration: 0.14 }}
                            className="relative z-10 shrink-0 text-[#B51F32]"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </motion.span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={containerRef} className={cn('relative w-full', className)} onKeyDown={handleKeyDown}>
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-[#D8D8D5] mb-1.5">
          {label}
        </label>
      )}

      <motion.button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        whileTap={shouldReduce || disabled ? undefined : { scale: 0.992 }}
        transition={{ duration: 0.1 }}
        onClick={() => (open ? closeMenu() : openMenu())}
        className={cn(
          'naero-ui-control naero-ui-focus w-full h-10 px-3.5 rounded-[2px] border flex items-center justify-between gap-2 text-left text-[13px]',
          'transition-[background-color,border-color,box-shadow,color] duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
          'disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer',
          open
            ? 'bg-[#141518] border-[#B51F32] text-[#F2F1ED] shadow-[inset_0_1px_0_rgba(242,241,237,0.05),0_0_0_1px_rgba(181,31,50,0.18)]'
            : 'bg-[#0D0E10] border-[#24262B] text-[#F2F1ED] shadow-[inset_0_1px_3px_rgba(0,0,0,0.55)] hover:border-[#383B42] hover:bg-[#141518]'
        )}
      >
        <span className="flex items-center gap-2.5 min-w-0 truncate">
          {selectedOption?.icon && (
            <span className="shrink-0 text-[#D8D8D5]">{selectedOption.icon}</span>
          )}
          <span className={cn('truncate', !selectedOption && 'text-[#666A73]')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: open ? 180 : 0 }}
          transition={shouldReduce ? { duration: 0 } : { duration: 0.22, ease: NAERO_TOKENS.ease }}
          className="inline-flex shrink-0"
        >
          <ChevronDown
            className={cn('w-4 h-4 transition-colors duration-150', open ? 'text-[#B51F32]' : 'text-[#666A73]')}
          />
        </motion.span>
      </motion.button>

      {typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
    </div>
  );
}
