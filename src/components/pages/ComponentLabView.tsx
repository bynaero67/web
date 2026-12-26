import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowUpRight,
  Bell,
  Check,
  Code2,
  Copy,
  HardDrive,
  KeyRound,
  Layers,
  Monitor,
  RotateCcw,
  Shield,
  Sliders,
  Smartphone,
  Tablet,
  Terminal,
} from 'lucide-react';
import { NAERO_TOKENS, cn } from '../../lib/designSystem';
import {
  ButtonsShowcase,
  DropdownsShowcase,
  InputsShowcase,
  ModalsTooltipsPanelsShowcase,
  PanelsSectionCard,
  SlidersShowcase,
  TogglesShowcase,
} from '../../examples/NaeroUiShowcaseExamples';
import { NaeroButton } from '../buttons';
import { NaeroDropdown } from '../dropdowns';
import { NaeroInput } from '../inputs';
import { StandardSlider } from '../sliders';
import { NaeroToggle } from '../toggles';
import { Button } from '../ui/Button';
import { Card, type CardVariant } from '../ui/Card';
import { useToast, type ToastPosition, type ToastType } from '../ui/Toast';
import {
  KEY_CARD_VARIANTS,
  KeyCard,
  type KeyCardData,
  type KeyCardVariant,
} from '../keys/KeyCard';

type SectionId =
  | 'all'
  | 'buttons'
  | 'inputs'
  | 'selection'
  | 'feedback'
  | 'containers'
  | 'key-cards';

type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

const TABS: Array<{ id: SectionId; label: string; icon: typeof Layers; keywords: string }> = [
  { id: 'all', label: 'All Components', icon: Layers, keywords: 'all overview showcase' },
  { id: 'buttons', label: 'Buttons', icon: ArrowUpRight, keywords: 'button ripple primary secondary danger ghost loading split toggle' },
  { id: 'inputs', label: 'Inputs', icon: Terminal, keywords: 'input textarea search password copyable url number' },
  { id: 'selection', label: 'Selection', icon: Sliders, keywords: 'toggle switch slider dropdown menu select' },
  { id: 'feedback', label: 'Feedback', icon: Bell, keywords: 'toast notification modal drawer tooltip popover alert' },
  { id: 'containers', label: 'Containers', icon: HardDrive, keywords: 'card panel surface glass phantom obsidian elevated editorial' },
  { id: 'key-cards', label: 'Key Cards', icon: KeyRound, keywords: 'key card license token minimal premium compact detailed gaming glass phantom horizontal' },
];

const CARD_VARIANTS: Array<{ id: CardVariant; label: string; note: string }> = [
  { id: 'elevated', label: 'Elevated', note: 'Raised depth shadow container' },
  { id: 'minimal', label: 'Minimal', note: 'Subtle flat hairline surface' },
  { id: 'showcase', label: 'Showcase', note: 'Feature spotlight container' },
  { id: 'image', label: 'Image', note: 'Media framing surface' },
  { id: 'editorial', label: 'Editorial', note: 'Top-rule minimalist presentation' },
  { id: 'compact', label: 'Compact', note: 'Dense utility surface' },
  { id: 'promo', label: 'Promo', note: 'Diagonal highlight hero card' },
];

const TOAST_TYPES: ToastType[] = [
  'success',
  'error',
  'warning',
  'info',
  'loading',
  'system',
  'security',
  'key',
  'account',
  'admin',
];

const TOAST_POSITIONS: Array<{ value: ToastPosition; label: string }> = [
  { value: 'bottom-right', label: 'Bottom Right' },
  { value: 'bottom-center', label: 'Bottom Center' },
  { value: 'top-right', label: 'Top Right' },
  { value: 'top-center', label: 'Top Center' },
];

const PREVIEW_KEY_BASE: KeyCardData = {
  id: 'preview-key-1',
  keyPreview: 'NR-7F4A-••••-92C1',
  tier: 'Fortress Pro',
  status: 'active',
  maxUses: 10,
  usageCount: 3,
  username: 'preview_user',
  notes: 'Sample visual preview only (not a real license key).',
  allowedLoaderVersion: '2.4.0',
  createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
  expiresAt: new Date(Date.now() + 18 * 86400000).toISOString(),
};

const DEVICE_MAX_WIDTH: Record<PreviewDevice, string> = {
  desktop: 'w-full naero-lab-canvas rounded-2xl border border-[#24262B]/70 p-4 sm:p-6 bg-[#0C0D12]/65',
  tablet: 'max-w-[768px] mx-auto naero-lab-canvas border border-[#24262B] px-4 sm:px-5 py-5 rounded-2xl bg-[#0C0D12]/80 shadow-[0_24px_56px_-24px_rgba(0,0,0,0.9)]',
  mobile: 'max-w-[390px] mx-auto naero-lab-canvas border border-[#24262B] px-3.5 py-5 rounded-[24px] bg-[#0C0D12]/88 shadow-[0_24px_56px_-24px_rgba(0,0,0,0.92)]',
};

export function ComponentLabView({ embedded = false }: { embedded?: boolean }) {
  const { toast, position, setPosition } = useToast();
  const shouldReduce = useReducedMotion();

  const [filter, setFilter] = useState<SectionId>('all');
  const [search, setSearch] = useState('');
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [showCode, setShowCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Live Interactive Controls
  const [previewRadius, setPreviewRadius] = useState(14);
  const [previewPadding, setPreviewPadding] = useState(20);
  const [previewInteractive, setPreviewInteractive] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDisabled, setPreviewDisabled] = useState(false);
  const [activeKeyVariant, setActiveKeyVariant] = useState<KeyCardVariant>('phantom');
  const [activeKeyStatus, setActiveKeyStatus] = useState<string>('active');
  const [activeToastType, setActiveToastType] = useState<ToastType>('system');

  const visibleTabs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return TABS;
    return TABS.filter(
      (t) =>
        t.id === 'all' ||
        t.label.toLowerCase().includes(q) ||
        t.keywords.includes(q)
    );
  }, [search]);

  const show = (id: Exclude<SectionId, 'all'>) => {
    if (filter !== 'all' && filter !== id) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const meta = TABS.find((t) => t.id === id);
    return meta ? meta.label.toLowerCase().includes(q) || meta.keywords.includes(q) : true;
  };

  const resetConfig = () => {
    setFilter('all');
    setSearch('');
    setDevice('desktop');
    setPreviewRadius(14);
    setPreviewPadding(20);
    setPreviewInteractive(true);
    setPreviewLoading(false);
    setPreviewDisabled(false);
    setActiveKeyVariant('phantom');
    setActiveKeyStatus('active');
    setActiveToastType('system');
    setPosition('bottom-right');
  };

  const codeSnippet = useMemo(() => {
    if (filter === 'key-cards') {
      return `<KeyCard\n  variant="${activeKeyVariant}"\n  data={{\n    id: "key-id",\n    keyPreview: "NR-7F4A-••••-92C1",\n    tier: "Fortress Pro",\n    status: "${activeKeyStatus}",\n    maxUses: 10,\n    usageCount: 3,\n    createdAt: "...",\n    expiresAt: "...",\n  }}\n/>`;
    }
    if (filter === 'feedback') {
      return `const { toast, setPosition } = useToast();\nsetPosition("${position}");\ntoast({\n  type: "${activeToastType}",\n  title: "System update",\n  description: "Action completed smoothly.",\n});`;
    }
    if (filter === 'containers') {
      return `<Card\n  variant="phantom"\n  interactive={${previewInteractive}}\n  style={{ borderRadius: ${previewRadius}, padding: ${previewPadding} }}\n>\n  ...\n</Card>`;
    }
    return `<Button\n  variant="primary"\n  size="md"\n  loading={${previewLoading}}\n  disabled={${previewDisabled}}\n>\n  Continue\n</Button>`;
  }, [
    filter,
    activeKeyVariant,
    activeKeyStatus,
    position,
    activeToastType,
    previewInteractive,
    previewRadius,
    previewPadding,
    previewLoading,
    previewDisabled,
  ]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(codeSnippet);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className={embedded ? 'text-white' : 'min-h-screen bg-[#08090B] text-white'}>
      <div
        className={
          embedded
            ? 'space-y-6'
            : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8'
        }
      >
        {/* Header */}
        <div
          className={cn(
            'flex flex-col lg:flex-row lg:items-end justify-between gap-5 border-b border-[#24262B]/90',
            embedded ? 'pb-5' : 'pb-7'
          )}
        >
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#666A73] mb-2">
              NAERO V4 DESIGN SYSTEM · INTERACTIVE WORKBENCH
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Component Lab
            </h1>
            <p className="mt-2 text-sm text-[#9BA3B1] max-w-2xl leading-relaxed">
              Live testing workbench for production primitives, motion curves, toast positioning,
              all 7 card surfaces, and all 8 Key Card variants.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Responsive Frame Switcher */}
            <div className="inline-flex items-center p-0.5 rounded-[10px] border border-[#24262B] bg-[#16181F]">
              {(
                [
                  { id: 'desktop', label: 'Desktop', icon: Monitor },
                  { id: 'tablet', label: 'Tablet', icon: Tablet },
                  { id: 'mobile', label: 'Mobile', icon: Smartphone },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDevice(id)}
                  title={`${label} preview`}
                  aria-label={`${label} preview`}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium transition-all cursor-pointer',
                    device === id
                      ? 'bg-[#24262B] text-[#F2F1ED]'
                      : 'text-[#666A73] hover:text-[#D8D8D5]'
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowCode((v) => !v)}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>{showCode ? 'Hide Code' : 'Code'}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={resetConfig}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </Button>
          </div>
        </div>

        {/* Search + Category Tabs */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="w-full sm:w-72">
              <NaeroInput
                variant="search"
                placeholder="Search buttons, cards, key cards, toast..."
                value={search}
                onValueChange={setSearch}
              />
            </div>
            <div className="flex items-center gap-2 ml-auto text-[11px] font-mono text-[#666A73]">
              <span className="px-2 py-1 rounded-[7px] bg-[#16181F] border border-[#24262B]">
                Viewport: <strong className="text-[#F2F1ED] capitalize">{device}</strong>
              </span>
              <span className="px-2 py-1 rounded-[7px] bg-[#16181F] border border-[#24262B]">
                Toast: <strong className="text-[#F2F1ED]">{position}</strong>
              </span>
            </div>
          </div>

          <div
            className={cn(
              'sticky z-30 rounded-2xl border border-[#24262B]/90 bg-[#101218]/92 backdrop-blur-2xl p-1.5 flex items-center gap-1 overflow-x-auto naero-ui-scroll shadow-[0_14px_34px_-22px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)]',
              embedded ? 'top-20' : 'top-3'
            )}
          >
            {visibleTabs.map((tab) => {
              const active = filter === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'naero-ui-control relative px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                    active ? 'text-[#08090B]' : 'text-[#9BA3B1] hover:text-white'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={shouldReduce ? undefined : 'component-lab-tab'}
                      transition={NAERO_TOKENS.spring.snappy}
                      className="absolute inset-0 rounded-xl bg-gradient-to-b from-[#F2F1ED] to-[#CFD5DE] shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_6px_18px_-10px_rgba(0,0,0,0.7)]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Code Preview */}
        {showCode && (
          <div className="rounded-2xl border border-[#24262B] bg-gradient-to-b from-[#12131A] to-[#0B0C11] overflow-hidden shadow-[0_20px_48px_-26px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.05)]">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#24262B]/85 bg-[#141518]">
              <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#92949A]">
                <Code2 className="w-3.5 h-3.5 text-[#666A73]" />
                <span>Live Snippet</span>
              </span>
              <button
                type="button"
                onClick={() => void copyCode()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#21232A] border border-[#24262B] hover:border-[#383B42] text-[11px] text-[#C7CDD8] hover:text-white cursor-pointer transition-colors"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-[#F2F1ED] overflow-x-auto naero-ui-scroll leading-relaxed">
              <code>{codeSnippet}</code>
            </pre>
          </div>
        )}

        {/* Interactive Config Bar */}
        <Card variant="elevated" className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-center">
            <StandardSlider
              label={`Card Radius (${previewRadius}px)`}
              min={6}
              max={24}
              value={previewRadius}
              onChange={(v) => setPreviewRadius(v)}
            />
            <StandardSlider
              label={`Card Padding (${previewPadding}px)`}
              min={12}
              max={32}
              value={previewPadding}
              onChange={(v) => setPreviewPadding(v)}
            />
            <div className="flex flex-wrap items-center gap-4">
              <NaeroToggle
                checked={previewInteractive}
                onCheckedChange={setPreviewInteractive}
                label="Interactive"
              />
              <NaeroToggle
                checked={previewLoading}
                onCheckedChange={setPreviewLoading}
                label="Loading"
              />
              <NaeroToggle
                checked={previewDisabled}
                onCheckedChange={setPreviewDisabled}
                label="Disabled"
              />
            </div>
            <NaeroDropdown
              label="Toast Position"
              value={position}
              options={TOAST_POSITIONS}
              onChange={(v) => setPosition(v as ToastPosition)}
            />
          </div>
        </Card>

        {/* Responsive Preview Frame */}
        <div className={cn('transition-all duration-300 space-y-12', DEVICE_MAX_WIDTH[device])}>
          {show('buttons') && (
            <section id="buttons" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold text-white">01 · Buttons & Ripple System</h2>
                  <p className="text-xs text-[#D8D8D5]">
                    Unified click ripple, press/release spring, loading crossfade, and split menus.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={previewLoading}
                    disabled={previewDisabled}
                    onClick={() => toast({ type: 'success', title: 'Primary ripple triggered' })}
                  >
                    Test Primary
                  </Button>
                  <NaeroButton
                    variant="secondary"
                    size="sm"
                    loading={previewLoading}
                    disabled={previewDisabled}
                  >
                    Test NaeroButton
                  </NaeroButton>
                </div>
              </div>
              <ButtonsShowcase />
            </section>
          )}

          {show('inputs') && (
            <section id="inputs" className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-white">02 · Input System</h2>
                <p className="text-xs text-[#D8D8D5]">
                  Smooth focus glow, animated validation copy, clear/copy/password micro-feedback.
                </p>
              </div>
              <InputsShowcase />
            </section>
          )}

          {show('selection') && (
            <section id="selection" className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-white">03 · Toggles, Sliders & Dropdowns</h2>
                <p className="text-xs text-[#D8D8D5]">
                  Spring toggles, keyboard-accessible sliders, and portaled searchable dropdowns.
                </p>
              </div>
              <TogglesShowcase />
              <SlidersShowcase />
              <DropdownsShowcase />
            </section>
          )}

          {show('feedback') && (
            <section id="feedback" className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-white">04 · Notifications, Toasts & Overlays</h2>
                <p className="text-xs text-[#D8D8D5]">
                  Trigger any toast category live and test screen placement with the Toast Position selector above.
                </p>
              </div>

              <Card variant="elevated" className="p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {TOAST_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setActiveToastType(t);
                        toast({
                          type: t,
                          title: `${t.charAt(0).toUpperCase() + t.slice(1)} notification`,
                          description: `Live preview positioned at ${position}.`,
                          duration: t === 'loading' ? 2200 : 3800,
                        });
                      }}
                      className={cn(
                        'px-3 py-1.5 rounded-[8px] border text-xs font-medium capitalize transition-all cursor-pointer active:scale-95',
                        activeToastType === t
                          ? 'bg-[#24262B] border-[#666A73] text-[#F2F1ED]'
                          : 'bg-[#171920] border-[#24262B] text-[#D8D8D5] hover:text-[#F2F1ED] hover:border-[#383B42]'
                      )}
                    >
                      Trigger {t}
                    </button>
                  ))}
                </div>
              </Card>

              <ModalsTooltipsPanelsShowcase />
            </section>
          )}

          {show('containers') && (
            <section id="containers" className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-white">05 · Card Surfaces (All 7 Variants)</h2>
                <p className="text-xs text-[#D8D8D5]">
                  Adjust border radius, padding, and interactive ripple controls above to test surfaces live.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {CARD_VARIANTS.map((v) => (
                  <Card
                    key={v.id}
                    variant={v.id}
                    interactive={previewInteractive}
                    style={{ borderRadius: `${previewRadius}px`, padding: `${previewPadding}px` }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-semibold text-[#F2F1ED]">{v.label}</span>
                      <span className="text-[10px] font-mono text-[#666A73] uppercase">{v.id}</span>
                    </div>
                    <p className="text-xs text-[#D8D8D5] leading-relaxed">{v.note}</p>
                    <div className="mt-4 flex items-center gap-2 text-[10px] font-mono text-[#666A73]">
                      <Activity className="w-3 h-3" />
                      <span>
                        r:{previewRadius}px · p:{previewPadding}px
                      </span>
                    </div>
                  </Card>
                ))}
              </div>
              <PanelsSectionCard />
            </section>
          )}

          {show('key-cards') && (
            <section id="key-cards" className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">06 · Key Cards (All 8 Variants)</h2>
                  <p className="text-xs text-[#D8D8D5]">
                    Production-ready masked key cards with status badges, usage bars, expandable details, and actions.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-40">
                    <NaeroDropdown
                      label="Preview Status"
                      value={activeKeyStatus}
                      onChange={(v) => setActiveKeyStatus(String(v))}
                      options={[
                        { value: 'active', label: 'Active' },
                        { value: 'unclaimed', label: 'Unclaimed' },
                        { value: 'expired', label: 'Expired' },
                        { value: 'revoked', label: 'Revoked' },
                        { value: 'suspended', label: 'Suspended' },
                        { value: 'invalid', label: 'Invalid' },
                      ]}
                    />
                  </div>
                  <div className="w-40">
                    <NaeroDropdown
                      label="Snippet Variant"
                      value={activeKeyVariant}
                      onChange={(v) => setActiveKeyVariant(v as KeyCardVariant)}
                      options={KEY_CARD_VARIANTS.map((v) => ({ value: v.id, label: v.label }))}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {KEY_CARD_VARIANTS.filter((v) => v.id !== 'horizontal').map((v) => (
                  <div key={v.id} className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#F2F1ED]">{v.label}</span>
                      <span className="text-[#666A73]">{v.description}</span>
                    </div>
                    <KeyCard
                      variant={v.id}
                      data={{ ...PREVIEW_KEY_BASE, id: `preview-${v.id}`, status: activeKeyStatus }}
                      onRevoke={() =>
                        toast({
                          type: 'security',
                          title: `Revoke hook (${v.label})`,
                          description: 'Preview only — no real key was modified.',
                        })
                      }
                      onRefresh={() =>
                        toast({
                          type: 'info',
                          title: `Refresh hook (${v.label})`,
                          description: 'Preview status re-synced.',
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#F2F1ED]">Horizontal</span>
                  <span className="text-[#666A73]">Wide single-row ledger card</span>
                </div>
                <KeyCard
                  variant="horizontal"
                  data={{ ...PREVIEW_KEY_BASE, id: 'preview-horizontal', status: activeKeyStatus }}
                  onRevoke={() =>
                    toast({
                      type: 'security',
                      title: 'Revoke hook (Horizontal)',
                      description: 'Preview only — no real key was modified.',
                    })
                  }
                />
              </div>
            </section>
          )}
        </div>

        {/* Footer note */}
        <div className="pt-4 border-t border-[#24262B] flex items-center justify-between text-[11px] font-mono text-[#666A73]">
          <span className="inline-flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            Sample key card data is preview-only.
          </span>
          <span>Phantom Black & Ghost White · V3</span>
        </div>
      </div>
    </div>
  );
}
