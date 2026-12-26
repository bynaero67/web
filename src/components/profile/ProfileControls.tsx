import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import {
  getFontDef,
  PROFILE_FONT_CATEGORIES,
  PROFILE_FONTS,
  type CustomSliderStyle,
} from '../../lib/profileCustomization';
import { cn } from '../../lib/designSystem';
import { CustomSlider } from './ProfileUI';

interface SearchableFontPickerProps {
  label: string;
  selectedFontId: string;
  weight: number;
  letterSpacing: number;
  fontSize?: number;
  minSize?: number;
  maxSize?: number;
  sampleText: string;
  sliderStyle?: CustomSliderStyle;
  accentColor?: string;
  onSelectFont: (fontId: string, weight: number) => void;
  onChangeWeight: (weight: number) => void;
  onChangeLetterSpacing: (spacing: number) => void;
  onChangeFontSize?: (size: number) => void;
}

export function SearchableFontPicker({
  label,
  selectedFontId,
  weight,
  letterSpacing,
  fontSize,
  minSize = 11,
  maxSize = 34,
  sampleText,
  sliderStyle = 'phantom',
  accentColor = '#D8D8D5',
  onSelectFont,
  onChangeWeight,
  onChangeLetterSpacing,
  onChangeFontSize,
}: SearchableFontPickerProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');

  const selectedDef = getFontDef(selectedFontId);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PROFILE_FONTS.filter((f) => {
      const catMatch = activeCategory === 'All' || f.category === activeCategory;
      const qMatch =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q);
      return catMatch && qMatch;
    });
  }, [query, activeCategory]);

  return (
    <div className="rounded-2xl bg-[#08090B]/80 border border-[#24262B] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#F2F1ED]">{label}</span>
        <span className="text-[11px] font-mono text-[#666A73]">{selectedDef.name}</span>
      </div>

      {/* Live Preview */}
      <div className="rounded-xl bg-[#141518] border border-[#24262B] px-3 py-2.5 overflow-hidden">
        <p
          className="text-[#F2F1ED] truncate"
          style={{
            fontFamily: selectedDef.family,
            fontWeight: weight,
            letterSpacing: `${letterSpacing}px`,
            fontSize: fontSize ? `${Math.min(26, fontSize)}px` : '14px',
          }}
        >
          {sampleText}
        </p>
      </div>

      {/* Search + Category Pills */}
      <div className="space-y-2">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[#666A73] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search fonts..."
            className="w-full h-8 rounded-lg bg-[#24262B] border border-[#383B42] pl-8 pr-3 text-xs text-[#F2F1ED] placeholder:text-[#666A73] focus:outline-none focus:border-[#D8D8D5]"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {['All', ...PROFILE_FONT_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[10.5px] font-medium border transition-colors cursor-pointer',
                activeCategory === cat
                  ? 'bg-[#D8D8D5] text-[#08090B] border-[#D8D8D5]'
                  : 'bg-[#141518] text-[#666A73] border-[#24262B] hover:text-[#F2F1ED] hover:border-[#383B42]'
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Font Options Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
        {filtered.map((font) => {
          const active = font.id === selectedDef.id;
          return (
            <button
              key={font.id}
              type="button"
              onClick={() => onSelectFont(font.id, font.recommendedWeight)}
              className={cn(
                'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer',
                active
                  ? 'bg-[#24262B] border-[#D8D8D5] text-[#F2F1ED]'
                  : 'bg-[#141518] border-[#24262B] hover:border-[#383B42] text-[#D8D8D5]'
              )}
            >
              <div className="min-w-0">
                <p
                  className="text-xs text-[#F2F1ED] truncate leading-snug"
                  style={{ fontFamily: font.family }}
                >
                  {font.name}
                </p>
                <p className="text-[10px] text-[#666A73]">{font.category}</p>
              </div>
              {active && <Check className="w-3.5 h-3.5 text-[#D8D8D5] shrink-0" />}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="col-span-full text-center text-xs text-[#666A73] py-4">
            No matching fonts found.
          </p>
        )}
      </div>

      {/* Weight, Letter Spacing & Font Size */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1.5 border-t border-[#24262B]">
        <div className="space-y-1.5">
          <span className="text-xs text-[#D8D8D5] font-medium block">Weight</span>
          <div className="flex flex-wrap gap-1">
            {selectedDef.weights.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onChangeWeight(w)}
                className={cn(
                  'px-2 py-1 rounded-md text-[10.5px] font-mono border cursor-pointer transition-colors',
                  weight === w
                    ? 'bg-[#D8D8D5] text-[#08090B] border-[#D8D8D5]'
                    : 'bg-[#141518] text-[#666A73] border-[#24262B] hover:text-[#F2F1ED]'
                )}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
        <CustomSlider
          label="Letter Spacing"
          value={letterSpacing}
          min={-1}
          max={4}
          step={0.1}
          suffix="px"
          styleVariant={sliderStyle}
          accentColor={accentColor}
          onChange={onChangeLetterSpacing}
        />
      </div>

      {typeof fontSize === 'number' && onChangeFontSize && (
        <CustomSlider
          label="Font Size"
          value={fontSize}
          min={minSize}
          max={maxSize}
          step={1}
          suffix="px"
          styleVariant={sliderStyle}
          accentColor={accentColor}
          onChange={onChangeFontSize}
        />
      )}
    </div>
  );
}
