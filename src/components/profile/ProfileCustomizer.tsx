import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Image as ImageIcon,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';
import {
  BANNER_PRESETS,
  customizationsEqual,
  DEFAULT_PROFILE_CUSTOMIZATION,
  getDisplayNameEffectStyle,
  NAME_EFFECT_OPTIONS,
  NITRO_COLOR_PRESETS,
  type ProfileCustomization,
} from '../../lib/profileCustomization';
import type { DiscordProfileSummary } from '../../types/naero';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { ProfileCardPreview } from './ProfileCardPreview';
import { SearchableFontPicker } from './ProfileControls';
import {
  CustomColorPicker,
  CustomSlider,
  CustomToggle,
  CustomUploadButton,
} from './ProfileUI';

type SectionId = 'banner' | 'font' | 'style';

const SECTIONS: Array<{ id: SectionId; label: string; icon: typeof ImageIcon }> = [
  { id: 'banner', label: 'Banner', icon: ImageIcon },
  { id: 'font', label: 'Font', icon: Type },
  { id: 'style', label: 'Name Style', icon: Sparkles },
];

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

interface ProfileCustomizerProps {
  savedCustomization: ProfileCustomization;
  displayName: string;
  usernameHandle: string;
  joinedLabel: string;
  provider: 'discord' | 'email';
  emailVerified: boolean;
  discordProfile: DiscordProfileSummary | null;
  onSaved: (next: ProfileCustomization) => void;
  onClose: () => void;
}

export function ProfileCustomizer({
  savedCustomization,
  displayName,
  usernameHandle,
  joinedLabel,
  provider,
  emailVerified,
  discordProfile,
  onSaved,
  onClose,
}: ProfileCustomizerProps) {
  const [section, setSection] = useState<SectionId>('style');
  const [draft, setDraft] = useState<ProfileCustomization>(savedCustomization);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const shouldReduce = useReducedMotion();
  const { toast } = useToast();

  const hasUnsaved = !customizationsEqual(draft, savedCustomization);

  const update = useCallback(
    <K extends keyof ProfileCustomization>(key: K, value: ProfileCustomization[K]) => {
      setDraft((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const resetSection = (target: SectionId) => {
    const d = DEFAULT_PROFILE_CUSTOMIZATION;
    setDraft((prev) => {
      if (target === 'banner') {
        return {
          ...prev,
          bannerPreset: d.bannerPreset,
          customBannerUrl: d.customBannerUrl,
          bannerZoom: d.bannerZoom,
          bannerOffsetX: d.bannerOffsetX,
          bannerOffsetY: d.bannerOffsetY,
          bannerHeight: d.bannerHeight,
          bannerRounded: d.bannerRounded,
          bannerOverlayOpacity: d.bannerOverlayOpacity,
          bannerBlur: d.bannerBlur,
        };
      }
      if (target === 'font') {
        return {
          ...prev,
          usernameFont: d.usernameFont,
          usernameWeight: d.usernameWeight,
          usernameLetterSpacing: d.usernameLetterSpacing,
          usernameSize: d.usernameSize,
        };
      }
      return {
        ...prev,
        nameEffect: d.nameEffect,
        usernameColor: d.usernameColor,
        nameSecondaryColor: d.nameSecondaryColor,
        nameGradientAngle: d.nameGradientAngle,
        nameGradientAnimated: d.nameGradientAnimated,
      };
    });
  };

  const handleUploadBanner = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast({ type: 'error', title: 'Unsupported File', description: 'Upload a JPG, PNG, WebP, or GIF image.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ type: 'error', title: 'File Too Large', description: 'Maximum banner size is 5 MB.' });
      return;
    }

    setUploadingBanner(true);
    try {
      const response = await fetch('/api/account/profile-media?kind=banner', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      const data = (await response.json().catch(() => ({}))) as { url?: string; animated?: boolean; error?: string };
      if (!response.ok || !data.url) {
        toast({ type: 'error', title: 'Upload Failed', description: data.error || 'Could not upload banner.' });
      } else {
        setDraft((prev) => ({
          ...prev,
          customBannerUrl: data.url!,
          bannerPreset: 'custom',
          bannerOffsetX: 50,
          bannerOffsetY: 50,
          bannerZoom: 1,
        }));
        toast({
          type: 'success',
          title: 'Banner Uploaded',
          description: data.animated ? 'Animated banner ready. Click Save Changes.' : 'Click Save Changes to keep it.',
        });
      }
    } catch {
      toast({ type: 'error', title: 'Upload Error', description: 'Network error while uploading banner.' });
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    const res = await apiFetch<{ customization?: ProfileCustomization; error?: string }>(
      '/api/account/profile-customization',
      {
        method: 'PUT',
        body: JSON.stringify({ customization: draft }),
      }
    );
    if (res.ok && res.data.customization) {
      setDraft(res.data.customization);
      onSaved(res.data.customization);
      toast({ type: 'success', title: 'Profile Saved', description: 'Your banner, font, and name style are live.' });
    } else {
      toast({ type: 'error', title: 'Save Failed', description: res.data?.error || 'Could not save profile style.' });
    }
    setSaving(false);
  };

  const handleResetAll = async () => {
    setResetting(true);
    const res = await apiFetch<{ customization?: ProfileCustomization; error?: string }>(
      '/api/account/profile-customization',
      { method: 'DELETE' }
    );
    if (res.ok && res.data.customization) {
      setDraft(res.data.customization);
      onSaved(res.data.customization);
      toast({ type: 'success', title: 'Style Reset', description: 'Restored default Naero profile style.' });
    } else {
      toast({ type: 'error', title: 'Reset Failed', description: res.data?.error || 'Could not reset profile style.' });
    }
    setResetting(false);
  };

  const previewName = getDisplayNameEffectStyle(draft);

  return (
    <motion.section
      initial={shouldReduce ? { opacity: 1 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
      transition={{ duration: 0.22, ease: NAERO_TOKENS.ease }}
      className="rounded-3xl bg-[#141518] border border-[#24262B] shadow-[0_28px_70px_-24px_rgba(0,0,0,0.92)]"
    >
      <input
        ref={bannerInputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(',')}
        className="hidden"
        onChange={(e) => void handleUploadBanner(e)}
      />

      {/* Toolbar */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 rounded-t-3xl border-b border-[#24262B] bg-[#18191D]">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-semibold text-[#F2F1ED] tracking-tight">Profile Style</h2>
            {hasUnsaved && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D8D8D5]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D8D8D5]" />
                Unsaved
              </span>
            )}
          </div>
          <p className="text-xs text-[#666A73] mt-0.5 truncate">
            Banner, display font &amp; Nitro-style name effects
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {hasUnsaved && (
            <Button variant="ghost" size="sm" onClick={() => setDraft(savedCustomization)}>
              Discard
            </Button>
          )}
          <Button variant="secondary" size="sm" loading={resetting} onClick={() => void handleResetAll()} className="gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </Button>
          <Button variant="primary" size="sm" loading={saving} disabled={!hasUnsaved} onClick={() => void handleSave()} className="gap-1.5">
            <Save className="w-3.5 h-3.5" />
            Save Changes
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Profile Style"
            className="w-9 h-9 rounded-xl bg-[#24262B] hover:bg-[#24262B] border border-[#383B42] text-[#D8D8D5] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Controls */}
        <div className="lg:col-span-7 p-4 sm:p-6 space-y-5">
          {/* 3-Tab Switcher: Banner / Font / Name Style */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex gap-1 p-1 rounded-xl bg-[#08090B] border border-[#24262B]">
              {SECTIONS.map((s) => {
                const Icon = s.icon;
                const active = section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSection(s.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                      active
                        ? 'bg-[#24262B] text-[#F2F1ED]'
                        : 'text-[#666A73] hover:text-[#F2F1ED]'
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {s.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => resetSection(section)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#666A73] hover:text-[#F2F1ED] cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset tab
            </button>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={shouldReduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={shouldReduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: NAERO_TOKENS.ease }}
              className="space-y-4"
            >
              {/* -------------------- NAME STYLE (Nitro Effects) -------------------- */}
              {section === 'style' && (
                <>
                  {/* Effect Mode Cards */}
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#F2F1ED] block">Effect</span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {NAME_EFFECT_OPTIONS.map((opt) => {
                        const active = draft.nameEffect === opt.id;
                        const sample = getDisplayNameEffectStyle({
                          ...draft,
                          nameEffect: opt.id,
                          usernameSize: 17,
                        });
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => update('nameEffect', opt.id)}
                            className={cn(
                              'flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl border text-center transition-all cursor-pointer',
                              active
                                ? 'bg-[#24262B] border-[#D8D8D5]'
                                : 'bg-[#08090B]/80 border-[#24262B] hover:border-[#383B42]'
                            )}
                          >
                            <span className={cn('truncate max-w-full', sample.className)} style={sample.style}>
                              Aa
                            </span>
                            <span className="text-[11px] font-medium text-[#F2F1ED]">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Nitro Color Combos */}
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#F2F1ED] block">Color Presets</span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {NITRO_COLOR_PRESETS.map((preset) => {
                        const active =
                          draft.usernameColor.toUpperCase() === preset.primary.toUpperCase() &&
                          draft.nameSecondaryColor.toUpperCase() === preset.secondary.toUpperCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                usernameColor: preset.primary,
                                nameSecondaryColor: preset.secondary,
                              }))
                            }
                            className={cn(
                              'flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer',
                              active
                                ? 'bg-[#24262B] border-[#D8D8D5]'
                                : 'bg-[#08090B]/80 border-[#24262B] hover:border-[#383B42]'
                            )}
                          >
                            <span
                              className="w-5 h-5 rounded-full border border-white/15 shrink-0"
                              style={{
                                background: `linear-gradient(135deg, ${preset.primary}, ${preset.secondary})`,
                              }}
                            />
                            <span className="text-[11px] font-medium text-[#F2F1ED] truncate">{preset.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Primary / Secondary Color Pickers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    <CustomColorPicker
                      label={draft.nameEffect === 'solid' ? 'Font Color' : 'Primary Color'}
                      value={draft.usernameColor}
                      onChange={(hex) => update('usernameColor', hex)}
                    />
                    {draft.nameEffect !== 'solid' && (
                      <CustomColorPicker
                        label={
                          draft.nameEffect === 'gradient'
                            ? 'Gradient Color'
                            : draft.nameEffect === 'toon'
                              ? 'Outline & Shadow'
                              : draft.nameEffect === 'pop'
                                ? 'Pop Shadow'
                                : 'Glow Color'
                        }
                        value={draft.nameSecondaryColor}
                        onChange={(hex) => update('nameSecondaryColor', hex)}
                      />
                    )}
                  </div>

                  {draft.nameEffect === 'gradient' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <CustomSlider
                        label="Gradient Angle"
                        value={draft.nameGradientAngle}
                        min={0}
                        max={360}
                        step={5}
                        suffix="°"
                        onChange={(v) => update('nameGradientAngle', v)}
                      />
                      <CustomToggle
                        label="Animated Shimmer"
                        description="Smoothly shifts gradient colors"
                        checked={draft.nameGradientAnimated}
                        onChange={(v) => update('nameGradientAnimated', v)}
                      />
                    </div>
                  )}

                  {/* Focused live text swatch */}
                  <div className="rounded-2xl bg-[#08090B]/85 border border-[#24262B] px-4 py-4 text-center overflow-hidden">
                    <p className={cn('truncate', previewName.className)} style={previewName.style}>
                      {displayName}
                    </p>
                  </div>
                </>
              )}

              {/* -------------------- FONT -------------------- */}
              {section === 'font' && (
                <SearchableFontPicker
                  label="Display Name Font"
                  selectedFontId={draft.usernameFont}
                  weight={draft.usernameWeight}
                  letterSpacing={draft.usernameLetterSpacing}
                  fontSize={draft.usernameSize}
                  minSize={16}
                  maxSize={36}
                  sampleText={displayName}
                  onSelectFont={(fontId, recWeight) =>
                    setDraft((prev) => ({
                      ...prev,
                      usernameFont: fontId,
                      usernameWeight: recWeight,
                    }))
                  }
                  onChangeWeight={(w) => update('usernameWeight', w)}
                  onChangeLetterSpacing={(s) => update('usernameLetterSpacing', s)}
                  onChangeFontSize={(sz) => update('usernameSize', sz)}
                />
              )}

              {/* -------------------- BANNER -------------------- */}
              {section === 'banner' && (
                <>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <CustomUploadButton
                      label="Upload Banner (JPG/PNG/WebP/GIF)"
                      loading={uploadingBanner}
                      onClick={() => bannerInputRef.current?.click()}
                    />
                    {draft.customBannerUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            customBannerUrl: null,
                            bannerPreset: prev.bannerPreset === 'custom' ? 'phantom-black' : prev.bannerPreset,
                          }))
                        }
                        className="inline-flex items-center gap-1.5 h-[38px] px-3 rounded-xl bg-[#08090B] border border-[#383B42] text-xs text-[#D8D8D5] hover:text-white cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove Custom
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#F2F1ED] block">Banner Presets</span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {BANNER_PRESETS.map((preset) => {
                        const active = draft.bannerPreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => update('bannerPreset', preset.id)}
                            className={cn(
                              'group relative h-14 rounded-xl overflow-hidden border text-left transition-all cursor-pointer',
                              active
                                ? 'border-[#D8D8D5] ring-1 ring-[#D8D8D5]/40'
                                : 'border-[#24262B] hover:border-[#383B42]'
                            )}
                          >
                            <span
                              className="absolute inset-0"
                              style={{ background: preset.background, backgroundSize: preset.backgroundSize }}
                            />
                            <span className="absolute inset-0 bg-gradient-to-t from-[#08090B]/85 via-transparent to-transparent" />
                            <span className="relative z-10 flex items-end h-full p-2 text-[11px] font-medium text-[#F2F1ED] truncate">
                              {preset.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <CustomSlider
                      label="Banner Height"
                      value={draft.bannerHeight}
                      min={100}
                      max={240}
                      step={2}
                      suffix="px"
                      onChange={(v) => update('bannerHeight', v)}
                    />
                    <CustomSlider
                      label="Dark Overlay"
                      value={draft.bannerOverlayOpacity}
                      min={0}
                      max={0.85}
                      step={0.05}
                      onChange={(v) => update('bannerOverlayOpacity', v)}
                    />
                    {draft.bannerPreset === 'custom' && draft.customBannerUrl && (
                      <>
                        <CustomSlider
                          label="Image Zoom"
                          value={draft.bannerZoom}
                          min={1}
                          max={2.5}
                          step={0.05}
                          suffix="x"
                          onChange={(v) => update('bannerZoom', v)}
                        />
                        <CustomSlider
                          label="Blur"
                          value={draft.bannerBlur}
                          min={0}
                          max={16}
                          suffix="px"
                          onChange={(v) => update('bannerBlur', v)}
                        />
                      </>
                    )}
                    <CustomToggle
                      label="Rounded Banner"
                      checked={draft.bannerRounded}
                      onChange={(v) => update('bannerRounded', v)}
                    />
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Live Preview */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-b-3xl lg:rounded-bl-none lg:rounded-br-3xl bg-[#08090B]/75 border-t lg:border-t-0 lg:border-l border-[#24262B] space-y-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#666A73] block">
            Live Preview
          </span>
          <ProfileCardPreview
            customization={draft}
            displayName={displayName}
            usernameHandle={usernameHandle}
            joinedLabel={joinedLabel}
            provider={provider}
            emailVerified={emailVerified}
            discordProfile={discordProfile}
            draggableBanner={section === 'banner'}
            onBannerOffsetChange={(x, y) =>
              setDraft((prev) => ({ ...prev, bannerOffsetX: x, bannerOffsetY: y }))
            }
          />
          {section === 'banner' && draft.bannerPreset === 'custom' && draft.customBannerUrl && (
            <p className="text-[11px] text-[#666A73] text-center">
              Drag the banner image directly to reframe
            </p>
          )}
        </div>
      </div>
    </motion.section>
  );
}
