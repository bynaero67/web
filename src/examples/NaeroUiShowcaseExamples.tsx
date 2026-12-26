import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Bot,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Palette,
  Play,
  RefreshCw,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import {
  NaeroButton,
  NaeroSplitButton,
  NaeroToggleButton,
} from '../components/buttons';
import { NaeroDropdown } from '../components/dropdowns';
import { NaeroInput, NaeroTextarea } from '../components/inputs';
import {
  ConfirmationModal,
  ErrorModal,
  SideDrawer,
  SuccessModal,
  WarningModal,
} from '../components/modals';
import { NaeroContextMenu, NaeroPanel, NaeroPopover } from '../components/panels';
import {
  MultiValueSlider,
  PercentageSlider,
  RangeSlider,
  StandardSlider,
  VolumeSlider,
} from '../components/sliders';
import { NaeroToggle } from '../components/toggles';
import { NaeroTooltip } from '../components/tooltips';
import type { NaeroDropdownOption } from '../types/ui-system';

const DROPDOWN_OPTIONS: NaeroDropdownOption[] = [
  {
    value: 'luau-obf',
    label: 'Luau Cipher VM',
    description: 'Polymorphic bytecode + anti-tamper',
    group: 'Protection',
    icon: <Shield className="w-3.5 h-3.5" />,
  },
  {
    value: 'luau-lite',
    label: 'Luau Fast Minify',
    description: 'Lightweight strip & symbol scramble',
    group: 'Protection',
    icon: <Zap className="w-3.5 h-3.5" />,
  },
  {
    value: 'edge-cdn',
    label: 'Global Edge CDN',
    description: 'Low-latency cached delivery',
    group: 'Hosting',
    icon: <Globe className="w-3.5 h-3.5" />,
  },
  {
    value: 'node-host',
    label: 'Dedicated Bot Host',
    description: 'Persistent gateway process',
    group: 'Hosting',
    icon: <Bot className="w-3.5 h-3.5" />,
  },
  {
    value: 'legacy-vm',
    label: 'Legacy Executor Bridge (Deprecated)',
    description: 'Scheduled for removal',
    group: 'Archive',
    icon: <Cpu className="w-3.5 h-3.5" />,
    disabled: true,
  },
];

function ShowcaseCard({
  name,
  description,
  valueReadout,
  children,
}: {
  name: string;
  description: string;
  valueReadout?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[12px] border border-[#2C2F35] bg-[#0F1016] p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{name}</h3>
          <p className="mt-1 text-xs text-[#A3ABB8] leading-relaxed">{description}</p>
        </div>
        {valueReadout !== undefined && (
          <code className="shrink-0 rounded-[6px] border border-[#2C2F35] bg-[#212224] px-2 py-1 font-mono text-[11px] text-white tabular-nums">
            {valueReadout}
          </code>
        )}
      </div>
      <div className="pt-1">{children}</div>
    </div>
  );
}

export function ButtonsShowcase() {
  const [togglePressed, setTogglePressed] = useState(true);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [lastAction, setLastAction] = useState('Idle');

  const triggerLoading = () => {
    setLoadingDemo(true);
    setLastAction('Async Loading');
    window.setTimeout(() => {
      setLoadingDemo(false);
      setLastAction('Completed');
    }, 1400);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Core & Semantic Variants"
        description="Primary, Secondary, Outline, Ghost, Danger, and Success buttons with hover lift and tactile click feedback."
        valueReadout={`Last: ${lastAction}`}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <NaeroButton variant="primary" onClick={() => setLastAction('Primary')}>
            Primary
          </NaeroButton>
          <NaeroButton variant="secondary" onClick={() => setLastAction('Secondary')}>
            Secondary
          </NaeroButton>
          <NaeroButton variant="outline" onClick={() => setLastAction('Outline')}>
            Outline
          </NaeroButton>
          <NaeroButton variant="ghost" onClick={() => setLastAction('Ghost')}>
            Ghost
          </NaeroButton>
          <NaeroButton variant="danger" leftIcon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setLastAction('Danger')}>
            Danger
          </NaeroButton>
          <NaeroButton variant="success" leftIcon={<Check className="w-3.5 h-3.5" />} onClick={() => setLastAction('Success')}>
            Success
          </NaeroButton>
        </div>
      </ShowcaseCard>

      <ShowcaseCard
        name="Icon, Loading, Toggle & Split Buttons"
        description="Icon buttons with tooltips, interactive loading states, aria-pressed toggle buttons, and split dropdown actions."
        valueReadout={`Toggle: ${togglePressed ? 'ON' : 'OFF'}`}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <NaeroButton
            variant="icon"
            tooltip="Execute Pipeline"
            aria-label="Run command"
            onClick={() => setLastAction('Icon Run')}
          >
            <Play className="w-4 h-4" />
          </NaeroButton>

          <NaeroButton
            variant="loading"
            loading={loadingDemo}
            loadingText="Deploying..."
            onClick={triggerLoading}
          >
            {loadingDemo ? 'Deploying...' : 'Click to Load'}
          </NaeroButton>

          <NaeroToggleButton
            pressed={togglePressed}
            onPressedChange={(v) => {
              setTogglePressed(v);
              setLastAction(`Toggle ${v ? 'ON' : 'OFF'}`);
            }}
            icon={<Sparkles className="w-3.5 h-3.5" />}
          >
            Turbo Mode
          </NaeroToggleButton>

          <NaeroSplitButton
            label="Export Build"
            variant="secondary"
            leftIcon={<Download className="w-3.5 h-3.5" />}
            onPrimaryClick={() => setLastAction('Export Default')}
            actions={[
              { id: 'zip', label: 'Export as .zip', icon: <FolderOpen className="w-3.5 h-3.5" />, onSelect: () => setLastAction('Export ZIP') },
              { id: 'lua', label: 'Export as .luau', icon: <FileCode2 className="w-3.5 h-3.5" />, onSelect: () => setLastAction('Export Luau') },
              { id: 'json', label: 'Export Manifest (Disabled)', disabled: true, onSelect: () => {} },
            ]}
          />
        </div>
      </ShowcaseCard>

      <ShowcaseCard
        name="Sizes & Disabled States"
        description="Consistent vertical rhythm across XS, SM, MD, and LG plus locked disabled interactions."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <NaeroButton size="xs" variant="secondary">XS Button</NaeroButton>
          <NaeroButton size="sm" variant="secondary">SM Button</NaeroButton>
          <NaeroButton size="md" variant="primary">MD Button</NaeroButton>
          <NaeroButton size="lg" variant="outline">LG Button</NaeroButton>
          <NaeroButton size="md" variant="primary" disabled>Disabled Primary</NaeroButton>
          <NaeroButton size="md" variant="secondary" disabled>Disabled Secondary</NaeroButton>
        </div>
      </ShowcaseCard>
    </div>
  );
}

export function TogglesShowcase() {
  const [compact, setCompact] = useState(false);
  const [standard, setStandard] = useState(true);
  const [large, setLarge] = useState(false);
  const [iconOn, setIconOn] = useState(true);
  const [persistedSetting, setPersistedSetting] = useState(true);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Compact, Standard, Large & Icon Toggles"
        description="Smooth spring-driven thumb travel from scratch without native checkboxes."
        valueReadout={`${[compact, standard, large, iconOn].filter(Boolean).length}/4 ON`}
      >
        <div className="flex flex-wrap items-center gap-6 py-2">
          <NaeroToggle variant="compact" checked={compact} onCheckedChange={setCompact} label="Compact" />
          <NaeroToggle variant="standard" checked={standard} onCheckedChange={setStandard} label="Standard" />
          <NaeroToggle variant="large" checked={large} onCheckedChange={setLarge} label="Large" />
          <NaeroToggle
            variant="icon"
            checked={iconOn}
            onCheckedChange={setIconOn}
            onIcon={<Zap className="w-3 h-3" />}
            offIcon={<Lock className="w-3 h-3" />}
            label="Icon Track"
          />
          <NaeroToggle variant="standard" checked={true} disabled label="Disabled" />
        </div>
      </ShowcaseCard>

      <ShowcaseCard
        name="Settings Toggle (With Description & Persistence)"
        description="Row-level clickable switch persisted via localStorage key across sessions."
        valueReadout={persistedSetting ? 'ENABLED' : 'PAUSED'}
      >
        <div className="space-y-3">
          <NaeroToggle
            variant="settings"
            persistKey="lab_auto_obfuscate"
            defaultChecked={persistedSetting}
            onCheckedChange={setPersistedSetting}
            label="Automatic Cipher Protection"
            description="Wrap published Lua payloads through VM obfuscation automatically."
          />
          <NaeroToggle
            variant="settings"
            checked={false}
            disabled
            label="Read-Only Lockdown"
            description="Disabled toggle row example."
          />
        </div>
      </ShowcaseCard>
    </div>
  );
}

export function SlidersShowcase() {
  const [standard, setStandard] = useState(42);
  const [range, setRange] = useState<[number, number]>([20, 75]);
  const [volume, setVolume] = useState(68);
  const [percent, setPercent] = useState(85);
  const [multi, setMulti] = useState([15, 50, 88]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Standard & Percentage Sliders"
        description="Custom pointer-capture rails with keyboard arrow stepping, marks, and hover tooltips."
        valueReadout={`${standard}px · ${percent}%`}
      >
        <div className="space-y-5">
          <StandardSlider
            label="Blur Radius"
            value={standard}
            onChange={setStandard}
            min={0}
            max={100}
            step={2}
            unit="px"
            marks={[
              { value: 0, label: '0' },
              { value: 50, label: '50' },
              { value: 100, label: '100' },
            ]}
          />
          <PercentageSlider label="Compression Quality" value={percent} onChange={setPercent} />
        </div>
      </ShowcaseCard>

      <ShowcaseCard
        name="Range, Volume & Multi-Value Sliders"
        description="Multi-handle synchronized bounds, mute-clickable speaker control, and 3-point allocation."
        valueReadout={`${range[0]}–${range[1]} · Vol ${volume}%`}
      >
        <div className="space-y-5">
          <RangeSlider label="Session Window (Hours)" value={range} onChange={setRange} min={0} max={100} unit="h" />
          <VolumeSlider label="Monitor Audio" value={volume} onChange={setVolume} />
          <MultiValueSlider
            label="Bandwidth Tier Thresholds"
            values={multi}
            onChange={setMulti}
            unit="MB"
            thumbLabels={['Warm', 'Peak', 'Cap']}
          />
          <StandardSlider label="Disabled Slider" defaultValue={35} disabled />
        </div>
      </ShowcaseCard>
    </div>
  );
}

export function DropdownsShowcase() {
  const [moduleChoice, setModuleChoice] = useState('luau-obf');
  const [plainChoice, setPlainChoice] = useState('edge-cdn');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Searchable Grouped Dropdown"
        description="Custom combobox menu with filter input, grouped headers, icons, disabled option, and arrow-key navigation."
        valueReadout={moduleChoice}
      >
        <NaeroDropdown
          label="Execution Pipeline"
          searchable
          options={DROPDOWN_OPTIONS}
          value={moduleChoice}
          onChange={setModuleChoice}
          searchPlaceholder="Search modules..."
        />
      </ShowcaseCard>

      <ShowcaseCard
        name="Standard & Disabled Dropdowns"
        description="Compact selector with animated checkmark highlight and locked disabled showcase."
        valueReadout={plainChoice}
      >
        <div className="space-y-4">
          <NaeroDropdown
            label="Delivery Node"
            options={DROPDOWN_OPTIONS.filter((o) => !o.disabled)}
            value={plainChoice}
            onChange={setPlainChoice}
          />
          <NaeroDropdown
            label="Locked Environment"
            options={DROPDOWN_OPTIONS}
            value="luau-obf"
            disabled
          />
        </div>
      </ShowcaseCard>
    </div>
  );
}

export function InputsShowcase() {
  const [textVal, setTextVal] = useState('Naero Operator');
  const [pwdVal, setPwdVal] = useState('sk_live_naero_7781');
  const [searchVal, setSearchVal] = useState('');
  const [numVal, setNumVal] = useState('1920');
  const [urlVal, setUrlVal] = useState('https://naero.cyou/api/keys/validate');
  const [areaVal, setAreaVal] = useState('loadstring(game:HttpGet("https://naero.cyou/api/loader"))()');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Text, Password, Search & Number Steppers"
        description="Floating labels, eye visibility toggle, instant clear action, and custom stepper buttons."
        valueReadout={`Width: ${numVal}`}
      >
        <div className="space-y-4">
          <NaeroInput
            label="Floating Operator Name"
            floatingLabel
            value={textVal}
            onValueChange={setTextVal}
            showCount
            maxLength={32}
          />
          <NaeroInput
            label="Secret Token (Password)"
            variant="password"
            value={pwdVal}
            onValueChange={setPwdVal}
            helperText="Click the eye icon to inspect value."
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NaeroInput
              label="Search Input"
              variant="search"
              placeholder="Filter logs..."
              value={searchVal}
              onValueChange={setSearchVal}
            />
            <NaeroInput
              label="Resolution Width"
              variant="number"
              value={numVal}
              onValueChange={setNumVal}
              min={64}
              max={4096}
              step={64}
            />
          </div>
        </div>
      </ShowcaseCard>

      <ShowcaseCard
        name="URL, Copyable, Icon, Validation & Textarea"
        description="Live URL validation, one-click clipboard copy, validation states, and multiline character counter."
      >
        <div className="space-y-4">
          <NaeroInput
            label="Validator Endpoint (URL)"
            variant="url"
            value={urlVal}
            onValueChange={setUrlVal}
          />
          <NaeroInput
            label="Copyable Public URL"
            variant="copyable"
            readOnly
            value="https://naero.cyou/api/media/naero-preview"
            leftIcon={<Terminal className="w-4 h-4" />}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NaeroInput
              label="Error Feedback"
              defaultValue="invalid_key_00"
              errorMessage="Key signature rejected."
            />
            <NaeroInput
              label="Disabled Input"
              defaultValue="Read-only locked field"
              disabled
            />
          </div>
          <NaeroTextarea
            label="Multiline Snippet"
            value={areaVal}
            onValueChange={setAreaVal}
            maxLength={240}
            copyable
            rows={2}
          />
        </div>
      </ShowcaseCard>
    </div>
  );
}

export function ModalsTooltipsPanelsShowcase() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [warningOpen, setWarningOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [contextEvent, setContextEvent] = useState('Right-click inside the surface below');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ShowcaseCard
        name="Modals & Side Drawer"
        description="Backdrop-blurred overlays with Escape key support, outside-click closing, and subtle scale/slide transitions."
      >
        <div className="flex flex-wrap gap-2.5">
          <NaeroButton variant="secondary" size="sm" onClick={() => setConfirmOpen(true)}>
            Confirmation Modal
          </NaeroButton>
          <NaeroButton variant="outline" size="sm" onClick={() => setWarningOpen(true)}>
            Warning Modal
          </NaeroButton>
          <NaeroButton variant="success" size="sm" onClick={() => setSuccessOpen(true)}>
            Success Modal
          </NaeroButton>
          <NaeroButton variant="danger" size="sm" onClick={() => setErrorOpen(true)}>
            Error Modal
          </NaeroButton>
          <NaeroButton variant="primary" size="sm" onClick={() => setDrawerOpen(true)}>
            Open Side Drawer
          </NaeroButton>
        </div>

        <ConfirmationModal
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title="Deploy New Build?"
          description="This action promotes v2.4.0 to all connected loader clients."
          confirmLabel="Deploy Build"
        >
          Clients polling <code className="font-mono text-white">/api/loader</code> will immediately receive the updated bytecode bundle.
        </ConfirmationModal>

        <WarningModal
          open={warningOpen}
          onClose={() => setWarningOpen(false)}
          title="Revoke All Session Keys"
          description="Active executions relying on current tokens will terminate on next heartbeat."
          confirmLabel="Revoke Sessions"
        />

        <SuccessModal
          open={successOpen}
          onClose={() => setSuccessOpen(false)}
          title="Verification Passed"
          description="Your Lua validation handshake succeeded cleanly in 18ms."
        />

        <ErrorModal
          open={errorOpen}
          onClose={() => setErrorOpen(false)}
          title="Upstream Timeout"
          description="Unable to reach Discord Gateway within 5 seconds. Check your bot token."
        />

        <SideDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title="Inspector Drawer"
          subtitle="Sliding side panel with Escape & overlay support"
          footer={
            <NaeroButton variant="primary" size="sm" onClick={() => setDrawerOpen(false)}>
              Close Drawer
            </NaeroButton>
          }
        >
          <div className="space-y-4">
            <NaeroPanel title="Runtime Telemetry" subtitle="Live drawer embed">
              <div className="space-y-2 text-xs text-[#A3ABB8] font-mono tabular-nums">
                <div className="flex justify-between"><span>Gateway Latency</span><span className="text-white">24ms</span></div>
                <div className="flex justify-between"><span>Cipher Entropy</span><span className="text-white">256-bit</span></div>
                <div className="flex justify-between"><span>Media Budget</span><span className="text-white">100 MB</span></div>
              </div>
            </NaeroPanel>
          </div>
        </SideDrawer>
      </ShowcaseCard>

      <ShowcaseCard
        name="Tooltips, Popover & Context Menu"
        description="Directional tooltips, click-anchored floating popover, and right-click context menu."
        valueReadout={contextEvent}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <NaeroTooltip content="Tooltip Top" placement="top">
              <NaeroButton size="sm" variant="secondary">Top</NaeroButton>
            </NaeroTooltip>
            <NaeroTooltip content="Tooltip Bottom" placement="bottom">
              <NaeroButton size="sm" variant="secondary">Bottom</NaeroButton>
            </NaeroTooltip>
            <NaeroTooltip content="Tooltip Left" placement="left">
              <NaeroButton size="sm" variant="secondary">Left</NaeroButton>
            </NaeroTooltip>
            <NaeroTooltip content="Tooltip Right" placement="right">
              <NaeroButton size="sm" variant="secondary">Right</NaeroButton>
            </NaeroTooltip>

            <NaeroPopover
              trigger={
                <NaeroButton size="sm" variant="outline" leftIcon={<Bell className="w-3.5 h-3.5" />}>
                  Open Popover
                </NaeroButton>
              }
            >
              <div className="space-y-2">
                <p className="text-xs font-semibold text-white">Quick Status Popover</p>
                <p className="text-[11px] text-[#A3ABB8]">All Naero endpoints operational.</p>
              </div>
            </NaeroPopover>
          </div>

          <NaeroContextMenu
            items={[
              {
                id: 'copy',
                label: 'Copy Artifact ID',
                icon: <Copy className="w-3.5 h-3.5" />,
                shortcut: '⌘C',
                onSelect: () => setContextEvent('Copied Artifact'),
              },
              {
                id: 'refresh',
                label: 'Revalidate Key',
                icon: <RefreshCw className="w-3.5 h-3.5" />,
                shortcut: '⌘R',
                onSelect: () => setContextEvent('Revalidated'),
              },
              {
                id: 'delete',
                label: 'Purge Asset',
                icon: <Trash2 className="w-3.5 h-3.5" />,
                danger: true,
                dividerBefore: true,
                onSelect: () => setContextEvent('Purged Asset'),
              },
            ]}
          >
            <div className="rounded-[10px] border border-dashed border-[#2C2F35] bg-[#0F1016] px-4 py-5 text-center text-xs text-[#A3ABB8] select-none cursor-context-menu hover:border-[#41474C] transition-colors">
              Right-click anywhere inside this Naero context surface
            </div>
          </NaeroContextMenu>
        </div>
      </ShowcaseCard>
    </div>
  );
}

export const SHOWCASE_SECTIONS = [
  { id: 'buttons', label: 'Buttons', icon: Layers },
  { id: 'toggles', label: 'Toggles', icon: Sliders },
  { id: 'sliders', label: 'Sliders', icon: Activity },
  { id: 'dropdowns', label: 'Dropdowns', icon: Code2 },
  { id: 'inputs', label: 'Inputs', icon: Terminal },
  { id: 'modals', label: 'Modals & Drawers', icon: Shield },
  { id: 'tooltips', label: 'Tooltips & Popovers', icon: AlertTriangle },
  { id: 'panels', label: 'Panels & Menus', icon: HardDrive },
] as const;

export function PanelsSectionCard() {
  return (
    <NaeroPanel
      title="Naero Panel Container"
      subtitle="Pure charcoal container with subtle top border glow and action slots"
      actions={
        <div className="flex items-center gap-2">
          <NaeroButton size="xs" variant="secondary" leftIcon={<Upload className="w-3 h-3" />}>
            Import
          </NaeroButton>
          <NaeroButton size="xs" variant="primary" leftIcon={<Settings className="w-3 h-3" />}>
            Configure
          </NaeroButton>
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-[10px] border border-[#2C2F35] bg-[#212224] p-3.5">
          <div className="flex items-center gap-2 text-[#A3ABB8] mb-1">
            <KeyRound className="w-3.5 h-3.5 text-white" />
            <span>Validator Token</span>
          </div>
          <p className="font-mono text-white">POST /api/keys/validate</p>
        </div>
        <div className="rounded-[10px] border border-[#2C2F35] bg-[#212224] p-3.5">
          <div className="flex items-center gap-2 text-[#A3ABB8] mb-1">
            <HardDrive className="w-3.5 h-3.5 text-white" />
            <span>Media Host Limit</span>
          </div>
          <p className="font-mono text-white">100 MB Audio · Video · Image</p>
        </div>
        <div className="rounded-[10px] border border-[#2C2F35] bg-[#212224] p-3.5">
          <div className="flex items-center gap-2 text-[#A3ABB8] mb-1">
            <Palette className="w-3.5 h-3.5 text-white" />
            <span>Surface Standard</span>
          </div>
          <p className="font-mono text-[#F5F5F7]">#0F1016 / #212224 / #282828</p>
        </div>
      </div>
    </NaeroPanel>
  );
}
