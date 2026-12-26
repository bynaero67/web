import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Info,
  Lock,
  Rocket,
  Shield,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { buildNaeroBanner } from '../../lib/obfuscator/banner';
import { Button } from '../ui/Button';
import { Input } from '../ui/Controls';
import { Switch } from '../ui/Switch';
import { useToast } from '../ui/Toast';
import { LuaCodeEditor } from './LuaCodeEditor';

interface AnsiSegment {
  text: string;
  color?: string;
}

function parseAnsiSegments(line: string): AnsiSegment[] {
  const segments: AnsiSegment[] = [];
  const regex = /\x1b\[([0-9;]*)m/g;
  let lastIndex = 0;
  let currentColor: string | undefined;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: line.slice(lastIndex, match.index), color: currentColor });
    }
    const code = match[1];
    if (code === '0' || code === '') {
      currentColor = undefined;
    } else {
      const rgbMatch = /^38;2;(\d{1,3});(\d{1,3});(\d{1,3})$/.exec(code);
      if (rgbMatch) {
        currentColor = `rgb(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]})`;
      }
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), color: currentColor });
  }
  return segments;
}

type ObfuscationProfile = 'basic' | 'advanced' | 'extreme' | 'custom';
type IdentifierStyle = 'short' | 'hex' | 'confused';
type StringEncodingMode = 'none' | 'escape' | 'xor' | 'pool' | 'mixed';
type OutputFormatMode = 'compact' | 'readable';
type RuntimeMode = 'ast_direct' | 'envelope';
type IntegrityMode = 'entangled' | 'standard' | 'off';
type BannerStyle = 'brutalist' | 'blood_drip' | 'minimal';
type BannerColorMode = 'ansi24' | 'monochrome';

interface StageReport {
  stage: string;
  label: string;
  status: 'ok' | 'skipped' | 'warning';
  durationMs: number;
  detail?: string;
}

interface TransformStats {
  tokensScanned: number;
  statementsParsed: number;
  scopesAnalyzed: number;
  identifiersRenamed: number;
  stringsProtected: number;
  constantsProtected: number;
  predicatesInserted: number;
  blocksFlattened: number;
  typeAnnotationsStripped: number;
  unsupportedConstructsSkipped: number;
}

interface ObfuscateApiResponse {
  code: string;
  preset: 'standard' | 'high' | 'extreme';
  profile: ObfuscationProfile;
  runtimeMode?: RuntimeMode;
  integrityMode?: IntegrityMode;
  checksum: string;
  originalBytes: number;
  obfuscatedBytes: number;
  expansionRatio?: number;
  totalDurationMs?: number;
  layersApplied: string[];
  warnings?: string[];
  unsupportedFeatures?: string[];
  stages?: StageReport[];
  stats?: TransformStats;
  validationPassed?: boolean;
  bannerPreview?: string | null;
  integrity?: {
    engineVersion: string;
    runtimeMode?: RuntimeMode;
    integrityMode?: IntegrityMode;
    inputSha256: string;
    outputSha256: string;
    seedHash: string;
    totalDurationMs?: number;
    expansionRatio?: number;
  };
  error?: string;
  location?: { line: number; column: number } | null;
}

interface FortressObfuscatorPanelProps {
  onSendToLoaderEditor?: () => void;
}

const MAX_SOURCE_BYTES = 20 * 1024 * 1024; // 20 MB
const OUTPUT_PREVIEW_MAX_CHARS = 200_000;

const EXAMPLE_SCRIPTS: Record<string, { label: string; code: string }> = {
  roblox: {
    label: 'Roblox Service',
    code: `-- Roblox Luau Service Example
local Players = game:GetService("Players")
local LocalPlayer = Players.LocalPlayer

local function greetPlayer(player)
  local label = player and player.Name or "Executor"
  print("[Naero] Initialized for", label)
  return label
end

local activeName = greetPlayer(LocalPlayer)
return activeName ~= ""
`,
  },
  closures: {
    label: 'Closures & Upvalues',
    code: `local function makeCounter(start, step)
  local value = start or 0
  local inc = step or 1
  return function(mul)
    local delta = inc * (mul or 1)
    value += delta
    return value
  end
end

local counter = makeCounter(10, 3)
local a = counter(1)
local b = counter(2)
return a, b
`,
  },
  metatables: {
    label: 'Tables & Metatables',
    code: `local Vec = {}
Vec.__index = Vec

function Vec.new(x, y)
  return setmetatable({ x = x, y = y }, Vec)
end

function Vec:length()
  return math.sqrt(self.x * self.x + self.y * self.y)
end

function Vec:__add(other)
  return Vec.new(self.x + other.x, self.y + other.y)
end

local v = Vec.new(3, 4) + Vec.new(0, 0)
return v:length()
`,
  },
  coroutines: {
    label: 'Coroutines & Varargs',
    code: `local function collect(...)
  local args = { ... }
  local co = coroutine.create(function()
    local total = 0
    for i = 1, #args do
      total += args[i]
      coroutine.yield(total)
    end
    return total
  end)
  local out = {}
  while coroutine.status(co) ~= "dead" do
    local ok, val = coroutine.resume(co)
    if ok and val ~= nil then
      out[#out + 1] = val
    end
  end
  return out
end

return collect(5, 10, 15)
`,
  },
  loops: {
    label: 'Loops & Conditionals',
    code: `local function classify(limit)
  local results = {}
  for i = 1, limit do
    if i % 5 == 0 then
      continue
    end
    local tag = if i % 2 == 0 then "even" else "odd"
    results[#results + 1] = tostring(i) .. ":" .. tag
    if #results >= 6 then
      break
    end
  end
  return table.concat(results, ", ")
end

return classify(12)
`,
  },
};

const PROFILE_META: Record<ObfuscationProfile, { label: string; desc: string }> = {
  basic: {
    label: 'Light',
    desc: 'Comment stripping, scope-safe identifier renaming, and byte-escaped strings. Direct AST execution (zero loadstring).',
  },
  advanced: {
    label: 'Strong',
    desc: 'Hex identifiers, masked lazy string pool, multi-template constant encoding, and varied opaque predicates. Zero loadstring.',
  },
  extreme: {
    label: 'Extreme',
    desc: 'Full stack: mixed 3-strategy string pool, masked control-flow dispatch, staged S-Box envelope, and entangled dual-lane integrity.',
  },
  custom: {
    label: 'Custom',
    desc: 'Tune every transformation stage, runtime execution mode, integrity verification mode, and banner styling independently.',
  },
};

const AUDIT_FIXES = [
  {
    title: 'Static 19790521 / 131 Checksum Replaced',
    detail: 'Legacy output used one static rolling hash in a single patchable if-statement. v3.0 uses per-build randomized dual-lane digests with optional keystream entanglement.',
  },
  {
    title: 'Seeded Build Non-Determinism Fixed',
    detail: 'Cipher envelope previously called raw randomInt() even when a build seed was provided. v3.0 threads SeededRng through every stage including S-Box, keys, and sharding.',
  },
  {
    title: 'Static Base64 "=" (61) Padding Eliminated',
    detail: 'Replaced predictable standard padding byte 61 with randomized non-alphabet padding, split alphabet fragments, and per-shard length manifest verification.',
  },
  {
    title: 'Raw String Keys & Single Strategy Upgraded',
    detail: 'String pool now stores masked keys, decodes lazily once per string, clears pool slots after use, and supports Mixed mode (rolling XOR, affine mod-256, nibble-swap XOR).',
  },
  {
    title: 'Single-Pattern Dispatch & Predicates Replaced',
    detail: 'Expanded to 7 true/7 false algebraic predicates, 7 exact numeric identities, wide masked state IDs, and randomized while / repeat..until dispatch wrappers.',
  },
  {
    title: 'Pre-Exec Memory Scrubbing & Direct AST Mode',
    detail: 'Envelope mode validates shards, clears intermediate tables before compile, and wraps loadstring in safe pcall. Direct AST mode removes loadstring completely.',
  },
];

export function FortressObfuscatorPanel({ onSendToLoaderEditor }: FortressObfuscatorPanelProps) {
  const [sourceCode, setSourceCode] = useState(EXAMPLE_SCRIPTS.roblox.code);
  const [outputCode, setOutputCode] = useState('');
  const [profile, setProfile] = useState<ObfuscationProfile>('extreme');
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('envelope');
  const [integrityMode, setIntegrityMode] = useState<IntegrityMode>('entangled');
  const [version, setVersion] = useState('3.0.0');
  const [seed, setSeed] = useState('');
  const [outputFormat, setOutputFormat] = useState<OutputFormatMode>('compact');
  const [compatibilityMode, setCompatibilityMode] = useState(true);

  // Transform controls
  const [stripComments, setStripComments] = useState(true);
  const [renameIdentifiers, setRenameIdentifiers] = useState(true);
  const [identifierStyle, setIdentifierStyle] = useState<IdentifierStyle>('confused');
  const [protectStrings, setProtectStrings] = useState(true);
  const [stringEncoding, setStringEncoding] = useState<StringEncodingMode>('mixed');
  const [protectConstants, setProtectConstants] = useState(true);
  const [constantBooleans, setConstantBooleans] = useState(true);
  const [opaquePredicates, setOpaquePredicates] = useState(true);
  const [controlFlowFlattening, setControlFlowFlattening] = useState(true);
  const [shardCount, setShardCount] = useState(6);

  // Banner controls
  const [includeAsciiBanner, setIncludeAsciiBanner] = useState(true);
  const [bannerStyle, setBannerStyle] = useState<BannerStyle>('blood_drip');
  const [bannerColorMode, setBannerColorMode] = useState<BannerColorMode>('ansi24');
  const [bannerCommentMode, setBannerCommentMode] = useState<'block' | 'line'>('block');
  const [watermark, setWatermark] = useState('');

  // Disclosure panels
  const [showAuditNotes, setShowAuditNotes] = useState(false);
  const [showStages, setShowStages] = useState(true);

  // Status & outputs
  const [busy, setBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishingLive, setPublishingLive] = useState(false);
  const [publishedLoadstring, setPublishedLoadstring] = useState<string | null>(null);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [copiedLoadstring, setCopiedLoadstring] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<Omit<ObfuscateApiResponse, 'code'> | null>(null);
  const { toast } = useToast();

  const liveBannerLines = useMemo(() => {
    if (!includeAsciiBanner) return [];
    const built = buildNaeroBanner(
      {
        enabled: true,
        style: bannerStyle,
        colorMode: bannerColorMode,
        includeMetadata: true,
        commentMode: bannerCommentMode,
        watermark: watermark.trim() || undefined,
      },
      {
        version: version.trim() || '3.0.0',
        profile,
        engineVersion: '3.0.0',
        shortHash: lastMeta?.checksum?.slice(0, 16),
      }
    );
    return built.rawLines.map((line) => parseAnsiSegments(line));
  }, [includeAsciiBanner, bannerStyle, bannerColorMode, bannerCommentMode, watermark, version, profile, lastMeta?.checksum]);

  const applyProfile = (next: ObfuscationProfile) => {
    setProfile(next);
    if (next === 'basic') {
      setStripComments(true);
      setRenameIdentifiers(true);
      setIdentifierStyle('short');
      setProtectStrings(true);
      setStringEncoding('escape');
      setProtectConstants(false);
      setConstantBooleans(false);
      setOpaquePredicates(false);
      setControlFlowFlattening(false);
      setRuntimeMode('ast_direct');
      setIntegrityMode('off');
      setShardCount(2);
    } else if (next === 'advanced') {
      setStripComments(true);
      setRenameIdentifiers(true);
      setIdentifierStyle('hex');
      setProtectStrings(true);
      setStringEncoding('pool');
      setProtectConstants(true);
      setConstantBooleans(true);
      setOpaquePredicates(true);
      setControlFlowFlattening(false);
      setRuntimeMode('ast_direct');
      setIntegrityMode('standard');
      setShardCount(4);
    } else if (next === 'extreme') {
      setStripComments(true);
      setRenameIdentifiers(true);
      setIdentifierStyle('confused');
      setProtectStrings(true);
      setStringEncoding('mixed');
      setProtectConstants(true);
      setConstantBooleans(true);
      setOpaquePredicates(true);
      setControlFlowFlattening(true);
      setRuntimeMode('envelope');
      setIntegrityMode('entangled');
      setShardCount(6);
    }
  };

  const markCustom = <T,>(setter: (val: T) => void) => (val: T) => {
    setter(val);
    if (profile !== 'custom') setProfile('custom');
  };

  const handleObfuscate = async () => {
    setLastError(null);
    const trimmed = sourceCode.trim();
    if (!trimmed) {
      setLastError('Paste non-empty Lua / Luau code to obfuscate.');
      toast({ type: 'error', title: 'Empty Script', description: 'Paste Lua code before running.' });
      return;
    }

    const byteSize = new Blob([sourceCode]).size;
    if (byteSize > MAX_SOURCE_BYTES) {
      const msg = `Script is ${(byteSize / 1024 / 1024).toFixed(2)} MB. Max supported size is 20.00 MB.`;
      setLastError(msg);
      toast({ type: 'error', title: 'Input Too Large', description: msg });
      return;
    }

    setBusy(true);
    const res = await apiFetch<ObfuscateApiResponse>('/api/fortress/obfuscate', {
      method: 'POST',
      timeoutMs: 120_000,
      body: JSON.stringify({
        code: sourceCode,
        profile,
        runtimeMode,
        integrityMode,
        version: version.trim() || '3.0.0',
        seed: seed.trim() || undefined,
        outputFormat,
        compatibilityMode,
        shardCount,
        transforms: {
          stripComments,
          renameIdentifiers,
          identifierStyle,
          protectStrings,
          stringEncoding: protectStrings ? (stringEncoding === 'none' ? 'escape' : stringEncoding) : 'none',
          protectConstants,
          constantBooleans,
          opaquePredicates,
          controlFlowFlattening,
          antiTamper: integrityMode !== 'off',
          cipherEnvelope: runtimeMode === 'envelope',
        },
        banner: {
          enabled: includeAsciiBanner,
          style: bannerStyle,
          colorMode: bannerColorMode,
          commentMode: bannerCommentMode,
          includeMetadata: true,
          watermark: watermark.trim() || undefined,
        },
      }),
    });
    setBusy(false);

    if (res.ok && res.data.code) {
      setOutputCode(res.data.code);
      setLastMeta({
        preset: res.data.preset,
        profile: res.data.profile,
        runtimeMode: res.data.runtimeMode,
        integrityMode: res.data.integrityMode,
        checksum: res.data.checksum,
        originalBytes: res.data.originalBytes,
        obfuscatedBytes: res.data.obfuscatedBytes,
        expansionRatio: res.data.expansionRatio,
        totalDurationMs: res.data.totalDurationMs,
        layersApplied: res.data.layersApplied,
        warnings: res.data.warnings,
        unsupportedFeatures: res.data.unsupportedFeatures,
        stages: res.data.stages,
        stats: res.data.stats,
        validationPassed: res.data.validationPassed,
        bannerPreview: res.data.bannerPreview,
        integrity: res.data.integrity,
      });
      toast({
        type: 'success',
        title: `Protected (${PROFILE_META[res.data.profile].label})`,
        description: `${res.data.layersApplied.length} layers applied in ${res.data.totalDurationMs ?? 0}ms.`,
      });
    } else {
      const errMsg = res.data?.error || 'Unable to obfuscate script.';
      setLastError(errMsg);
      toast({
        type: 'error',
        title: 'Obfuscation Failed',
        description: errMsg,
      });
    }
  };

  const handleCopyOutput = async () => {
    if (!outputCode) return;
    await navigator.clipboard.writeText(outputCode);
    setCopiedOutput(true);
    toast({ type: 'success', title: 'Protected Lua Copied' });
    setTimeout(() => setCopiedOutput(false), 1800);
  };

  const handleDownloadOutput = () => {
    if (!outputCode) return;
    const blob = new Blob([outputCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `naero-${PROFILE_META[profile].label.toLowerCase()}-v${(version.trim() || '3.0.0').replace(/[^a-zA-Z0-9._-]/g, '')}.lua`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveAsLoaderDraft = async () => {
    const codeToSave = sourceCode.trim() || outputCode;
    if (!codeToSave) return;
    if (new Blob([codeToSave]).size > MAX_SOURCE_BYTES) {
      toast({
        type: 'error',
        title: 'Exceeds 20 MB Limit',
        description: 'This script exceeds the 20 MB loader draft size limit.',
      });
      return;
    }
    setSavingDraft(true);
    const verStamp = `${version.trim() || '3.0.0'}-${PROFILE_META[profile].label.toLowerCase()}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
    const res = await apiFetch<{ draft?: { version: string }; error?: string }>(
      '/api/fortress/loader/draft',
      {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          version: verStamp,
          code: codeToSave,
          notes: `Naero ${PROFILE_META[profile].label} (${runtimeMode}) build`,
        }),
      }
    );
    setSavingDraft(false);
    if (res.ok) {
      toast({
        type: 'success',
        title: 'Saved to Loader Drafts',
        description: 'Open Loader Editor to review or publish live.',
      });
      onSendToLoaderEditor?.();
    } else {
      toast({
        type: 'error',
        title: 'Save Failed',
        description: res.data?.error || 'Could not save draft.',
      });
    }
  };

  const handlePublishServerSided = async () => {
    const codeToHost = sourceCode.trim() || outputCode;
    if (!codeToHost) {
      toast({ type: 'error', title: 'Empty Script', description: 'Paste Lua code to host server-sided.' });
      return;
    }
    if (new Blob([codeToHost]).size > MAX_SOURCE_BYTES) {
      toast({
        type: 'error',
        title: 'Exceeds 20 MB Limit',
        description: 'This script exceeds the 20 MB server-sided loader limit.',
      });
      return;
    }
    setPublishingLive(true);
    const cleanVer = version.trim().replace(/^v/i, '') || '3.0.0';
    const draftRes = await apiFetch<{ draft?: { id: string; version: string }; error?: string }>(
      '/api/fortress/loader/draft',
      {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          version: cleanVer,
          code: codeToHost,
          notes: `Server-sided live publish via Naero Obfuscator v3.0`,
        }),
      }
    );
    if (!draftRes.ok || !draftRes.data.draft?.id) {
      setPublishingLive(false);
      toast({
        type: 'error',
        title: 'Publish Failed',
        description: draftRes.data?.error || 'Could not stage server-sided loader script.',
      });
      return;
    }
    const pubRes = await apiFetch<{ published?: { version: string }; error?: string }>(
      `/api/fortress/loader/${draftRes.data.draft.id}/publish`,
      { method: 'POST' }
    );
    const metaRes = await apiFetch<{ loadstring?: string }>('/api/loader?format=json');
    setPublishingLive(false);
    if (pubRes.ok) {
      const liveSnippet =
        metaRes.ok && metaRes.data.loadstring
          ? metaRes.data.loadstring
          : 'loadstring(game:HttpGet("https://naero.cyou/api/loader"))()';
      setPublishedLoadstring(liveSnippet);
      toast({
        type: 'success',
        title: `Published Server-Sided v${cleanVer}`,
        description: 'Your script stays on the server and streams protected Lua to executors only.',
      });
    } else {
      toast({
        type: 'error',
        title: 'Publish Failed',
        description: pubRes.data?.error || 'Unable to publish script server-sided.',
      });
    }
  };

  const sourceBytes = new Blob([sourceCode]).size;

  return (
    <div className="space-y-6">
      {/* Header & Light / Strong / Extreme / Custom Profiles */}
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#08090B] border border-[#24262B] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-[#F2F1ED]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-white">Naero Luau Obfuscator</h2>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#24262B]/70 text-[#A8ABB2] border border-[#24262B]">
                  Engine v3.0
                </span>
              </div>
              <p className="text-xs text-[#D8D8D5] mt-1 leading-relaxed max-w-2xl">
                {PROFILE_META[profile].desc}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(['basic', 'advanced', 'extreme', 'custom'] as ObfuscationProfile[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => applyProfile(p)}
                className={cn(
                  'px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border',
                  profile === p
                    ? 'bg-[#F2F1ED] text-[#08090B] border-[#F2F1ED]'
                    : 'bg-[#08090B] text-[#D8D8D5] border-[#24262B] hover:text-white hover:border-[#383B42]'
                )}
              >
                {PROFILE_META[p].label}
              </button>
            ))}
          </div>
        </div>

        {/* Collapsible Security Audit & Honest Limitations */}
        <div className="border-t border-[#24262B] pt-3">
          <button
            type="button"
            onClick={() => setShowAuditNotes((v) => !v)}
            className="w-full flex items-center justify-between text-left text-xs text-[#D8D8D5] hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 font-medium">
              <Info className="w-3.5 h-3.5 text-[#A8ABB2]" />
              <span>Legacy Audit Fixes & Client-Side Security Notes</span>
            </span>
            {showAuditNotes ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showAuditNotes && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {AUDIT_FIXES.map((fix) => (
                  <div
                    key={fix.title}
                    className="rounded-xl bg-[#08090B] border border-[#24262B] p-3 space-y-1"
                  >
                    <p className="text-[11px] font-medium text-[#F2F1ED]">{fix.title}</p>
                    <p className="text-[11px] text-[#D8D8D5] leading-relaxed">{fix.detail}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-[#17181D] border border-[#24262B] p-3 text-[11px] text-[#D8D8D5] leading-relaxed">
                <span className="font-medium text-[#92949A]">Honest Limitation: </span>
                Client-side Luau transforms and XOR/S-Box encodings raise the cost of casual reverse engineering, but are not unbreakable encryption. In{' '}
                <span className="font-mono text-[#F2F1ED]">Staged Envelope</span> mode, the reconstructed source exists briefly when passed to{' '}
                <span className="font-mono text-[#F2F1ED]">loadstring</span>. Choose{' '}
                <span className="font-mono text-[#F2F1ED]">Direct AST</span> to eliminate{' '}
                <span className="font-mono text-[#F2F1ED]">loadstring</span> completely, and keep private secrets server-side using{' '}
                <span className="text-[#F2F1ED]">Publish Server-Sided</span>.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transformation & Runtime Controls */}
      <div className="rounded-2xl bg-[#141518]/85 border border-[#24262B] p-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Strip Comments</p>
              <p className="text-[11px] text-[#666A73]">AST lexer removal</p>
            </div>
            <Switch checked={stripComments} onCheckedChange={markCustom(setStripComments)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Identifier Renaming</p>
              <p className="text-[11px] text-[#666A73]">Scope-safe locals</p>
            </div>
            <Switch checked={renameIdentifiers} onCheckedChange={markCustom(setRenameIdentifiers)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">String Protection</p>
              <p className="text-[11px] text-[#666A73]">Masked & lazy decode</p>
            </div>
            <Switch checked={protectStrings} onCheckedChange={markCustom(setProtectStrings)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Constant Protection</p>
              <p className="text-[11px] text-[#666A73]">7 exact math templates</p>
            </div>
            <Switch checked={protectConstants} onCheckedChange={markCustom(setProtectConstants)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Boolean Identities</p>
              <p className="text-[11px] text-[#666A73]">4 varied shapes</p>
            </div>
            <Switch checked={constantBooleans} onCheckedChange={markCustom(setConstantBooleans)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Opaque Predicates</p>
              <p className="text-[11px] text-[#666A73]">7 true / 7 false rules</p>
            </div>
            <Switch checked={opaquePredicates} onCheckedChange={markCustom(setOpaquePredicates)} />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Control-Flow Dispatch</p>
              <p className="text-[11px] text-[#666A73]">Masked while / repeat</p>
            </div>
            <Switch
              checked={controlFlowFlattening}
              onCheckedChange={markCustom(setControlFlowFlattening)}
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-[#24262B] px-4 py-3">
            <div>
              <p className="text-xs font-medium text-white">Compat Mode</p>
              <p className="text-[11px] text-[#666A73]">Roblox Luau safe</p>
            </div>
            <Switch checked={compatibilityMode} onCheckedChange={setCompatibilityMode} />
          </div>
        </div>

        {/* Runtime, Integrity & Strategy Selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 pt-3 border-t border-[#24262B]">
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Runtime Architecture</span>
            <select
              value={runtimeMode}
              onChange={(e) => markCustom(setRuntimeMode)(e.target.value as RuntimeMode)}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73]"
            >
              <option value="ast_direct">Direct AST (No loadstring)</option>
              <option value="envelope">Staged Envelope (S-Box)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Integrity Mode</span>
            <select
              value={integrityMode}
              onChange={(e) => markCustom(setIntegrityMode)(e.target.value as IntegrityMode)}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73]"
            >
              <option value="entangled">Entangled Dual-Lane</option>
              <option value="standard">Standard Dual-Lane</option>
              <option value="off">Length Only (Off)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Identifier Style</span>
            <select
              value={identifierStyle}
              onChange={(e) => markCustom(setIdentifierStyle)(e.target.value as IdentifierStyle)}
              disabled={!renameIdentifiers}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73] disabled:opacity-50"
            >
              <option value="short">Short (_a, _b)</option>
              <option value="hex">Hex (_0x4a2f)</option>
              <option value="confused">Confused (_lI0x...)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">String Strategy</span>
            <select
              value={stringEncoding}
              onChange={(e) => markCustom(setStringEncoding)(e.target.value as StringEncodingMode)}
              disabled={!protectStrings}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73] disabled:opacity-50"
            >
              <option value="mixed">Mixed 3-Strategy Pool</option>
              <option value="pool">Masked Lazy Pool (XOR)</option>
              <option value="xor">Inline Masked XOR</option>
              <option value="escape">Byte Escapes (Fast)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Output Format</span>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as OutputFormatMode)}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73]"
            >
              <option value="compact">Compact (Production)</option>
              <option value="readable">Readable (Debug AST)</option>
            </select>
          </label>
        </div>

        {/* Banner Config Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#24262B]">
          <div className="flex items-center justify-between gap-3 rounded-lg bg-[#08090B] border border-[#24262B] px-3 h-9 self-end">
            <span className="text-xs text-[#F2F1ED]">ASCII Banner</span>
            <Switch checked={includeAsciiBanner} onCheckedChange={setIncludeAsciiBanner} />
          </div>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Banner Style</span>
            <select
              value={bannerStyle}
              onChange={(e) => setBannerStyle(e.target.value as BannerStyle)}
              disabled={!includeAsciiBanner}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73] disabled:opacity-50"
            >
              <option value="blood_drip">Bloody (patorjk)</option>
              <option value="brutalist">Brutalist 3D</option>
              <option value="minimal">Minimal</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Banner Color Mode</span>
            <select
              value={bannerColorMode}
              onChange={(e) => setBannerColorMode(e.target.value as BannerColorMode)}
              disabled={!includeAsciiBanner}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73] disabled:opacity-50"
            >
              <option value="ansi24">24-bit Gradient (NAERO Palette)</option>
              <option value="monochrome">Monochrome (Safe)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-[#D8D8D5]">Comment Wrapper</span>
            <select
              value={bannerCommentMode}
              onChange={(e) => setBannerCommentMode(e.target.value as 'block' | 'line')}
              disabled={!includeAsciiBanner}
              className="w-full h-9 rounded-lg bg-[#08090B] border border-[#24262B] px-3 text-xs text-white focus:outline-none focus:border-[#666A73] disabled:opacity-50"
            >
              <option value="block">Long Block (--[=[ ])</option>
              <option value="line">Line Comments (--)</option>
            </select>
          </label>
        </div>

        {/* Live Colored ASCII Banner Preview */}
        {includeAsciiBanner && liveBannerLines.length > 0 && (
          <div className="rounded-xl bg-[#08090B] border border-[#24262B] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#24262B] flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-[#D8D8D5]">
                Banner Preview · {bannerStyle === 'blood_drip' ? 'Bloody (patorjk)' : bannerStyle === 'brutalist' ? 'Brutalist 3D' : 'Minimal'}
              </span>
              <span className="text-[10px] font-mono text-[#666A73]">
                {bannerColorMode === 'ansi24' ? 'NAERO Palette 24-bit ANSI Gradient' : 'Monochrome'}
              </span>
            </div>
            <pre className="px-4 py-3 font-mono text-[10px] sm:text-[11px] leading-[1.15] overflow-x-auto text-[#D8D8D5] select-text">
              {liveBannerLines.map((segments, rowIdx) => (
                <div key={rowIdx} className="whitespace-pre">
                  {segments.map((seg, segIdx) => (
                    <span
                      key={segIdx}
                      className={seg.color ? undefined : 'text-[#D8D8D5]'}
                      style={seg.color ? { color: seg.color } : undefined}
                    >
                      {seg.text}
                    </span>
                  ))}
                </div>
              ))}
            </pre>
          </div>
        )}

        {/* Version / Seed / Shards / Actions */}
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pt-2 border-t border-[#24262B]">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-28">
              <Input
                label="Version Tag"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="3.0.0"
                className="font-mono text-xs"
              />
            </div>
            <div className="w-24">
              <Input
                label="Shards"
                type="number"
                min={1}
                max={12}
                value={shardCount}
                onChange={(e) =>
                  setShardCount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))
                }
                disabled={runtimeMode !== 'envelope'}
                className="font-mono text-xs"
              />
            </div>
            <div className="w-40">
              <Input
                label="Build Seed (Optional)"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="Deterministic seed"
                className="font-mono text-xs"
              />
            </div>
            <div className="w-44">
              <Input
                label="Watermark (Optional)"
                value={watermark}
                onChange={(e) => setWatermark(e.target.value)}
                placeholder="Custom tag"
                className="font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              loading={publishingLive}
              onClick={() => void handlePublishServerSided()}
            >
              <Rocket className="w-4 h-4" />
              <span>Publish Server-Sided</span>
            </Button>
            <Button
              variant="premium"
              size="md"
              loading={busy}
              onClick={() => void handleObfuscate()}
            >
              <Sparkles className="w-4 h-4" />
              <span>Obfuscate Script</span>
            </Button>
          </div>
        </div>

        {lastError && (
          <div className="rounded-xl bg-[#B51F32]/10 border border-[#B51F32]/35 px-4 py-3 flex items-start gap-2.5 text-xs text-[#F2F1ED]">
            <AlertTriangle className="w-4 h-4 text-[#B51F32] shrink-0 mt-0.5" />
            <span>{lastError}</span>
          </div>
        )}

        {publishedLoadstring && (
          <div className="rounded-xl bg-[#08090B] border border-[#B51F32]/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#F2F1ED] mb-1">
                Live Server-Sided Loadstring Ready
              </p>
              <code className="font-mono text-xs text-[#F2F1ED] break-all">{publishedLoadstring}</code>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(publishedLoadstring);
                setCopiedLoadstring(true);
                toast({ type: 'success', title: 'Server-Sided Loadstring Copied' });
                setTimeout(() => setCopiedLoadstring(false), 1800);
              }}
            >
              {copiedLoadstring ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLoadstring ? 'Copied' : 'Copy'}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Source Editor + Example Scripts */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#F2F1ED] flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-[#666A73]" />
              <span>Input Luau Source</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {Object.entries(EXAMPLE_SCRIPTS).map(([key, sample]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSourceCode(sample.code);
                    setLastError(null);
                  }}
                  className="px-2 py-0.5 rounded-md bg-[#141518] border border-[#24262B] text-[10px] font-mono text-[#D8D8D5] hover:text-white hover:border-[#383B42] transition-colors cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
          <span
            className={cn(
              'text-[11px] font-mono tabular-nums',
              sourceBytes > MAX_SOURCE_BYTES ? 'text-[#B51F32]' : 'text-[#666A73]'
            )}
          >
            {sourceBytes >= 1024 * 1024
              ? `${(sourceBytes / (1024 * 1024)).toFixed(2)} MB`
              : `${(sourceBytes / 1024).toFixed(1)} KB`}{' '}
            / 20.00 MB
          </span>
        </div>
        <LuaCodeEditor
          value={sourceCode}
          onChange={setSourceCode}
          dirty={Boolean(sourceCode && !outputCode)}
          maxBytes={MAX_SOURCE_BYTES}
          onCopySuccess={() => toast({ type: 'info', title: 'Source Lua Copied' })}
        />
      </div>

      {/* Output, Stage Breakdown & Integrity Diagnostics */}
      {outputCode && (
        <div className="rounded-2xl bg-[#141518] border border-[#24262B] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#24262B] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Lock className="w-4 h-4 text-[#F2F1ED]" />
                <span className="font-display text-sm font-semibold text-white">
                  Protected Output
                </span>
                {lastMeta?.validationPassed && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#F2F1ED]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Re-parsed OK
                  </span>
                )}
                {lastMeta && (
                  <span className="font-mono text-[11px] text-[#666A73]">
                    {PROFILE_META[lastMeta.profile].label} · {lastMeta.runtimeMode ?? runtimeMode} ·{' '}
                    {lastMeta.integrityMode ?? integrityMode} · {lastMeta.checksum} ·{' '}
                    {lastMeta.originalBytes.toLocaleString()}B → {lastMeta.obfuscatedBytes.toLocaleString()}B
                    {lastMeta.expansionRatio !== undefined ? ` (${lastMeta.expansionRatio}x)` : ''}
                    {lastMeta.totalDurationMs !== undefined ? ` · ${lastMeta.totalDurationMs}ms` : ''}
                  </span>
                )}
              </div>
              {lastMeta && (
                <p className="text-[11px] text-[#D8D8D5]">
                  Layers: {lastMeta.layersApplied.join(' · ')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void handleCopyOutput()}>
                {copiedOutput ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedOutput ? 'Copied' : 'Copy Output'}</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={handleDownloadOutput}>
                <Download className="w-3.5 h-3.5" />
                <span>Download .lua</span>
              </Button>
              <Button
                variant="premium"
                size="sm"
                loading={savingDraft}
                onClick={() => void handleSaveAsLoaderDraft()}
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Save as Loader Draft</span>
              </Button>
            </div>
          </div>

          {lastMeta?.stats && (
            <div className="px-5 py-3 bg-[#17181D] border-b border-[#24262B] flex flex-wrap gap-x-6 gap-y-1.5 text-[11px] font-mono text-[#D8D8D5]">
              <span>Tokens: {lastMeta.stats.tokensScanned}</span>
              <span>Statements: {lastMeta.stats.statementsParsed}</span>
              <span>Scopes: {lastMeta.stats.scopesAnalyzed}</span>
              <span>Renamed: {lastMeta.stats.identifiersRenamed}</span>
              <span>Strings: {lastMeta.stats.stringsProtected}</span>
              <span>Constants: {lastMeta.stats.constantsProtected}</span>
              <span>Flattened: {lastMeta.stats.blocksFlattened}</span>
              <span>Predicates: {lastMeta.stats.predicatesInserted}</span>
              {lastMeta.integrity?.seedHash && <span>Seed: {lastMeta.integrity.seedHash}</span>}
              {lastMeta.integrity?.engineVersion && <span>v{lastMeta.integrity.engineVersion}</span>}
            </div>
          )}

          {lastMeta?.stages && lastMeta.stages.length > 0 && (
            <div className="border-b border-[#24262B] bg-[#14151A]">
              <button
                type="button"
                onClick={() => setShowStages((v) => !v)}
                className="w-full px-5 py-2.5 flex items-center justify-between text-[11px] font-mono text-[#D8D8D5] hover:text-white cursor-pointer"
              >
                <span>Pipeline Stages ({lastMeta.stages.length})</span>
                {showStages ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showStages && (
                <div className="px-5 pb-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                  {lastMeta.stages.map((s) => (
                    <div
                      key={s.stage}
                      className="rounded-lg bg-[#08090B] border border-[#24262B] px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono"
                    >
                      <div className="min-w-0">
                        <p className={cn('truncate', s.status === 'skipped' ? 'text-[#666A73]' : 'text-[#F2F1ED]')}>
                          {s.label}
                        </p>
                        {s.detail && <p className="text-[10px] text-[#666A73] truncate">{s.detail}</p>}
                      </div>
                      <span
                        className={cn(
                          'shrink-0 tabular-nums',
                          s.status === 'skipped' ? 'text-[#666A73]' : 'text-[#F2F1ED]'
                        )}
                      >
                        {s.status === 'skipped' ? 'skip' : `${s.durationMs}ms`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {lastMeta && ((lastMeta.warnings?.length ?? 0) > 0 || (lastMeta.unsupportedFeatures?.length ?? 0) > 0) && (
            <div className="px-5 py-2.5 bg-[#1D1916] border-b border-[#24262B] space-y-1">
              {(lastMeta.warnings ?? []).map((w, i) => (
                <p key={`w-${i}`} className="text-[11px] text-[#92949A] font-mono">
                  Warning: {w}
                </p>
              ))}
              {(lastMeta.unsupportedFeatures ?? []).map((u, i) => (
                <p key={`u-${i}`} className="text-[11px] text-[#D8D8D5] font-mono">
                  Note: {u}
                </p>
              ))}
            </div>
          )}

          {outputCode.length > OUTPUT_PREVIEW_MAX_CHARS && (
            <div className="px-4 py-2 bg-[#17181D] border-b border-[#24262B] text-[11px] font-mono text-[#D8D8D5]">
              Showing preview of the first {(OUTPUT_PREVIEW_MAX_CHARS / 1000).toFixed(0)} KB — use Copy Output or Download .lua for the full {(outputCode.length / (1024 * 1024)).toFixed(2)} MB output.
            </div>
          )}
          <pre className="p-4 font-mono text-xs text-[#F2F1ED] bg-[#08090B] max-h-96 overflow-auto whitespace-pre-wrap break-all select-all">
            {outputCode.length > OUTPUT_PREVIEW_MAX_CHARS
              ? `${outputCode.slice(0, OUTPUT_PREVIEW_MAX_CHARS)}\n\n-- [Preview truncated at 200 KB — use Copy Output or Download .lua for full script]`
              : outputCode}
          </pre>
        </div>
      )}
    </div>
  );
}
