import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ArrowUpRight,
  KeyRound,
  Plus,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import naeroTechGrid from '../../assets/images/naero_tech_grid_1798198848890.jpg';
import naeroTechAuth from '../../assets/images/naero_tech_auth_1798198849943.jpg';
import { apiFetch } from '../../lib/api';
import { BRAND } from '../../lib/brand';
import { getLocalGameIcon } from '../../lib/defaultGames';
import { NAERO_TOKENS } from '../../lib/designSystem';
import type { AppTab, NaeroGame } from '../../types/naero';
import {
  EditorialKicker,
  EditorialRule,
  EditorialTicker,
  VerticalJpCaption,
} from '../brand/EditorialDecor';
import { ShatterLogo } from '../brand/ShatterLogo';
import { HomepageAmbientBackdrop } from './HomepageAmbientBackdrop';
import { DimensionalNaeroLogo } from './DimensionalNaeroLogo';
import { useGameLoader } from '../games/useGameLoader';
import {
  DepthParallaxItem,
  FloatingCross,
  FloatingImageFragment,
  FloatingScrollIndicator,
  FloatingStage,
  FloatingStamp,
  ImageMaskReveal,
  InteractiveOrbit,
  MetallicShard,
  ScrollDriftWord,
  TiltPlate,
} from '../motion/FloatingEditorial';
import {
  AnimatedCopyIcon,
  EditorialReveal,
  MagneticSurface,
  ParallaxPlate,
} from '../motion/InteractionSystem';
import { useToast } from '../ui/Toast';
import { NaeroHubGui } from './NaeroHubGui';

interface HomeViewProps {
  games: NaeroGame[];
  gamesLoading: boolean;
  onNavigate: (tab: AppTab) => void;
  onOpenSupport?: () => void;
}

const FAQ_ITEMS = [
  {
    question: `Is ${BRAND.hubName} free?`,
    answer:
      'Yes. Complete one quick verification checkpoint and your key works for 12 hours with no account required.',
  },
  {
    question: 'Which executors work?',
    answer:
      'Any modern executor with loadstring and HttpGet support. If something breaks on your client, drop a report in our Discord and we will inspect it.',
  },
  {
    question: 'My game is not on the list.',
    answer:
      'Request it inside our Discord server. Upcoming script modules are prioritized directly from community requests.',
  },
  {
    question: 'Do I need a new key in every game?',
    answer: `No. One active key unlocks every supported Roblox title inside ${BRAND.hubName} until the key expires.`,
  },
];

const SPEC_ITEMS = [
  {
    num: '01',
    label: 'ARCHITECTURE',
    title: 'Universal Loader',
    body: 'One minimal loadstring detects the active Roblox title and serves the matching module silently.',
  },
  {
    num: '02',
    label: 'COMPATIBILITY',
    title: 'Multi-Executor',
    body: 'Engineered for modern Windows and mobile executors supporting standard loadstring and HttpGet.',
  },
  {
    num: '03',
    label: 'ACCESS',
    title: 'Unified Key Access',
    body: 'A single verification checkpoint unlocks every supported game in the archive until expiration.',
  },
];

export function HomeView({ games, gamesLoading, onNavigate, onOpenSupport }: HomeViewProps) {
  const [loaderUrl, setLoaderUrl] = useState<string>(BRAND.defaultLoaderUrl);
  const [loadstring, setLoadstring] = useState<string>(BRAND.defaultLoadstring);
  const [copiedLoader, setCopiedLoader] = useState(false);
  const [copiedFooterLoader, setCopiedFooterLoader] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const shouldReduce = Boolean(useReducedMotion());
  const { toast } = useToast();
  const { triggerLoad, LoadedGameModal } = useGameLoader(() => onNavigate('loader'));

  useEffect(() => {
    let active = true;
    const loadEndpoint = async () => {
      const res = await apiFetch<{ url?: string; loadstring?: string }>('/api/loader?format=json');
      if (!active || !res.ok) return;
      if (res.data.url) {
        setLoaderUrl(res.data.url.startsWith('http') ? res.data.url : `https://${res.data.url}`);
      }
      if (res.data.loadstring) {
        setLoadstring(res.data.loadstring);
      }
    };
    void loadEndpoint();
    return () => {
      active = false;
    };
  }, []);

  const handleCopyLoadstring = async (isFooter = false) => {
    try {
      await navigator.clipboard.writeText(loadstring);
      if (isFooter) {
        setCopiedFooterLoader(true);
        setTimeout(() => setCopiedFooterLoader(false), 1800);
      } else {
        setCopiedLoader(true);
        setTimeout(() => setCopiedLoader(false), 1800);
      }
      toast({
        type: 'copied',
        title: 'Loader Copied',
        description: 'Ready to paste into your Roblox executor.',
      });
    } catch {
      toast({
        type: 'error',
        title: 'Copy Failed',
        description: 'Open the Loader view to copy the snippet manually.',
      });
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const supportedGames = games.filter((g) => g.category !== 'Tools');
  const toolEntries = games.filter((g) => g.category === 'Tools');

  return (
    <div className="w-full overflow-x-clip bg-[#08090B] text-[#F2F1ED]">
      {/* ══════════════════════════════════════════════════
          01. INTERACTIVE CAMPAIGN HERO
         ══════════════════════════════════════════════════ */}
      <FloatingStage className="relative w-full min-h-[92svh] flex flex-col justify-between pt-12 pb-10 sm:pt-16 sm:pb-12 pb-noise overflow-hidden border-b border-[#24262B]">
        {/* Minimal monochrome atmospheric background with subtle depth & parallax */}
        <HomepageAmbientBackdrop />

        {/* Faint architectural grid blended gently into dark background */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 pb-fine-grid opacity-[0.18] [mask-image:radial-gradient(ellipse_74%_66%_at_50%_46%,#000_12%,transparent_88%)]"
        />

        {/* Controlled dark edge scrims to preserve headline & button contrast */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#08090B]/70 via-transparent to-[#08090B]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090B]/88 via-[#08090B]/30 to-[#08090B]/68"
        />

        {/* Ambient floating architectural orbit behind preview column */}
        <div className="hidden lg:block pointer-events-none absolute right-[10%] top-[18%] z-[2] opacity-70">
          <InteractiveOrbit size={320} centerLabel="N" depth={22} />
        </div>

        {/* Floating decorative editorial objects (hidden on compact mobile) */}
        <div className="hidden xl:block pointer-events-none absolute left-[4%] top-[24%] z-[3]">
          <FloatingCross accent size={16} depth={14} />
        </div>
        <div className="hidden lg:block pointer-events-none absolute left-[46%] top-[15%] z-[3]">
          <MetallicShard size={58} depth={32} />
        </div>
        <div className="hidden xl:block pointer-events-none absolute left-[42%] bottom-[16%] z-[3]">
          <FloatingStamp
            label="LUAU ENGINE"
            sublabel="実行環境 / 基盤"
            rotate={-3}
            floatClass="ed-float-slow"
            depth={24}
          />
        </div>
        <div className="hidden xl:block pointer-events-none absolute right-[4%] bottom-[22%] z-[3]">
          <FloatingStamp
            label="NAERO / v1.0"
            accent
            rotate={2.5}
            floatClass="ed-float-bob"
            depth={18}
          />
        </div>

        {/* Vertical Japanese technical rail */}
        <div className="hidden xl:flex flex-col items-center gap-5 absolute right-6 top-1/2 -translate-y-1/2 z-20">
          <div className="w-px h-12 bg-[#24262B]" aria-hidden="true" />
          <VerticalJpCaption text="実行環境" className="text-[#92949A]/85" />
          <span aria-hidden="true" className="w-1 h-1 bg-[#B51F32]" />
          <VerticalJpCaption text="基盤" className="text-[#666A73]" />
          <div className="w-px h-12 bg-[#24262B]" aria-hidden="true" />
        </div>

        {/* Top platform metadata strip */}
        <div className="relative z-10 w-full max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#24262B]/80">
            <EditorialKicker accent jp="実行基盤">
              {BRAND.name} / v1.0
            </EditorialKicker>
            <div className="flex items-center gap-5 font-mono text-[10px] uppercase tracking-[0.22em] text-[#92949A]">
              <span className="hidden sm:inline">SCRIPT EXECUTION PLATFORM</span>
              <span className="text-[#383B42] hidden sm:inline">·</span>
              <span className="text-[#F2F1ED]">EST. 2026</span>
            </div>
          </div>
        </div>

        {/* Center Hero Split Composition */}
        <div className="relative z-10 w-full max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10 my-10 lg:my-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* LEFT: Oversized Interactive Editorial Headline */}
            <div className="lg:col-span-7">
              <DepthParallaxItem depth={10}>
                <motion.div
                  initial={shouldReduce ? false : { opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.72, ease: NAERO_TOKENS.ease }}
                >
                  <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-[#B51F32] mb-5">
                    01 / SCRIPTING PLATFORM
                  </p>

                  <h1
                    data-cursor="text"
                    className="text-[#F2F1ED] leading-[0.88] tracking-[-0.035em] ed-headline-interactive"
                  >
                    <span className="block font-poster font-bold uppercase text-[clamp(3.1rem,8.4vw,6.9rem)]">
                      Beyond The
                    </span>
                    <span className="block font-editorial italic font-normal text-[#D8D8D5] text-[clamp(3.2rem,8.2vw,6.7rem)] leading-[0.94] mt-1">
                      Ordinary.
                    </span>
                  </h1>

                  <p className="mt-8 max-w-lg text-[15px] sm:text-base text-[#92949A] leading-relaxed font-light">
                    {BRAND.sloganLine1} {BRAND.sloganLine2}
                  </p>

                  {/* Primary Action Cluster */}
                  <div className="mt-10 flex flex-wrap items-center gap-4">
                    <MagneticSurface>
                      <button
                        type="button"
                        data-cursor="accent"
                        onClick={() => onNavigate('get-access')}
                        className="group ed-btn-wipe-crimson inline-flex items-center gap-3 h-12 px-7 bg-[#F2F1ED] text-[#08090B] hover:text-[#F2F1ED] hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-[color,transform,border-color] duration-300 font-mono text-[11px] font-medium uppercase tracking-[0.18em] cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound size={14} strokeWidth={1.8} className="relative z-10" aria-hidden="true" />
                        <span className="relative z-10">Get a Free Key</span>
                        <ArrowRight size={14} strokeWidth={1.8} className="relative z-10 ed-arrow" aria-hidden="true" />
                      </button>
                    </MagneticSurface>

                    <button
                      type="button"
                      onClick={() => onNavigate('loader')}
                      className="group inline-flex items-center gap-2.5 h-12 px-6 bg-[#08090B]/55 backdrop-blur-sm text-[#F2F1ED] border border-[#383B42] hover:border-[#F2F1ED] hover:bg-[#141518]/80 hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-all duration-300 font-mono text-[11px] font-medium uppercase tracking-[0.18em] cursor-pointer whitespace-nowrap"
                    >
                      <Terminal size={14} strokeWidth={1.6} aria-hidden="true" />
                      <span>Open Loader</span>
                    </button>
                  </div>

                  {/* Minimal Hairline Index Row */}
                  <div className="mt-12 pt-6 border-t border-[#24262B] grid grid-cols-3 gap-4 max-w-lg font-mono text-[10px] uppercase tracking-[0.16em]">
                    <div>
                      <span className="block text-[#666A73] mb-1">01</span>
                      <span className="text-[#D8D8D5]">Universal Hub</span>
                    </div>
                    <div>
                      <span className="block text-[#666A73] mb-1">02</span>
                      <span className="text-[#D8D8D5]">Win &amp; Mobile</span>
                    </div>
                    <div>
                      <span className="block text-[#666A73] mb-1">03</span>
                      <span className="text-[#D8D8D5]">24h – 72h Key</span>
                    </div>
                  </div>
                </motion.div>
              </DepthParallaxItem>
            </div>

            {/* RIGHT: Layered Floating Live Archive Preview */}
            <div className="lg:col-span-5 relative flex flex-col items-center lg:items-end">
              {/* Background rotated technical geometry fragment card behind GUI (desktop only) */}
              <div className="hidden lg:block absolute -left-8 -bottom-10 w-44 z-0">
                <FloatingImageFragment
                  src={naeroTechAuth}
                  caption="Runtime Core"
                  indexLabel="SYS. 02"
                  rotate={-5}
                  depth={30}
                  onClick={() => onNavigate('games')}
                />
              </div>

              <DepthParallaxItem depth={16} className="relative z-10 w-full max-w-[420px]">
                <div className="flex items-center justify-between mb-3 font-mono text-[9px] uppercase tracking-[0.22em] text-[#92949A]">
                  <span>LIVE LOADER PREVIEW</span>
                  <span>SYS. 01</span>
                </div>
                <TiltPlate maxTilt={3.5}>
                  <NaeroHubGui
                    games={games}
                    loading={gamesLoading}
                    onSelectGame={(game) => void triggerLoad(game)}
                    onOpenGames={() => onNavigate('games')}
                    onOpenLoader={() => onNavigate('loader')}
                  />
                </TiltPlate>
              </DepthParallaxItem>
            </div>
          </div>
        </div>

        {/* Bottom Hero Scroll Cue & Coordinates */}
        <div className="relative z-10 w-full max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10 flex items-end justify-between gap-4">
          <FloatingScrollIndicator
            onClick={() => scrollToSection('manifesto')}
            label="Scroll to explore"
          />
          <div className="hidden sm:flex items-center gap-4 font-mono text-[9.5px] uppercase tracking-[0.22em] text-[#666A73]">
            <span>{supportedGames.length} TITLES</span>
            <span className="text-[#383B42]">/</span>
            <span>{toolEntries.length} TOOLS</span>
            <span className="text-[#383B42]">/</span>
            <span className="text-[#D8D8D5]">LUAU / RUNTIME READY</span>
          </div>
        </div>
      </FloatingStage>

      {/* ══════════════════════════════════════════════════
          02. EDITORIAL TICKER
         ══════════════════════════════════════════════════ */}
      <EditorialTicker />

      {/* ══════════════════════════════════════════════════
          03. INTRODUCTION / BRAND STATEMENT
         ══════════════════════════════════════════════════ */}
      <section
        id="manifesto"
        className="relative w-full bg-[#08090B] border-b border-[#24262B] py-20 sm:py-28 overflow-x-clip"
      >
        <ScrollDriftWord
          text="NAERO — SCRIPT EXECUTION ENGINE — RUNTIME v1.0 —"
          direction={-1}
          className="font-poster text-[clamp(3.2rem,9vw,7.5rem)] uppercase tracking-[-0.03em] text-[#141518] leading-none mb-12"
        />

        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end mb-16">
            <div className="lg:col-span-8">
              <EditorialKicker accent jp="思想">
                Introduction
              </EditorialKicker>
              <h2
                data-cursor="text"
                className="mt-4 font-poster uppercase text-4xl sm:text-6xl leading-[0.94] tracking-[-0.025em] text-[#F2F1ED] ed-headline-interactive"
              >
                Precision Over Noise.
                <span className="block font-editorial italic font-normal text-[#92949A] normal-case mt-1">
                  Built to run cleanly.
                </span>
              </h2>
            </div>
            <div className="lg:col-span-4 lg:text-right flex flex-col lg:items-end gap-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#92949A] leading-relaxed max-w-xs">
                Zero bloat / Unified entry / Silent routing across every supported experience.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('games')}
                className="pb-link-underline inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#F2F1ED] pb-1 cursor-pointer"
              >
                <span>Browse Archive</span>
                <ArrowUpRight size={13} className="ed-arrow-up" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 lg:gap-12">
            {SPEC_ITEMS.map((spec, idx) => (
              <EditorialReveal
                key={spec.num}
                delay={idx * 0.08}
                className={`group border-t border-[#24262B] hover:border-[#666A73] transition-colors pt-7 ${
                  idx === 1 ? 'md:mt-8' : idx === 2 ? 'md:mt-16' : ''
                }`}
              >
                <div className="flex items-baseline justify-between gap-4 mb-6">
                  <span className="font-editorial text-5xl font-normal text-[#F2F1ED] group-hover:text-[#B51F32] transition-colors leading-none">
                    {spec.num}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.22em] text-[#666A73]">
                    {spec.label}
                  </span>
                </div>
                <h3 className="font-poster text-xl sm:text-2xl uppercase tracking-[0.04em] text-[#F2F1ED]">
                  {spec.title}
                </h3>
                <p className="mt-3 text-sm text-[#92949A] leading-relaxed font-light">
                  {spec.body}
                </p>
              </EditorialReveal>
            ))}
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════
          04. FEATURED EXPERIENCE — LAYERED WORKFLOW
         ══════════════════════════════════════════════════ */}
      <FloatingStage>
        <section
          id="how"
          className="relative w-full py-24 sm:py-32 bg-[#0D0E10] border-b border-[#24262B] overflow-hidden"
        >
          <ParallaxPlate
            src={naeroTechGrid}
            shift={42}
            imgClassName="opacity-[0.26] grayscale"
          />

          <div className="hidden xl:block pointer-events-none absolute right-[5%] top-[10%] z-[2]">
            <FloatingStamp
              label="BEYOND THE ORDINARY"
              rotate={2}
              floatClass="ed-float-drift"
              depth={16}
            />
          </div>

          <div className="relative z-10 max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-16">
              <div>
                <EditorialKicker accent jp="接続">
                  Featured Experience
                </EditorialKicker>
                <h2 className="mt-4 font-poster uppercase text-4xl sm:text-6xl leading-[0.92] tracking-[-0.02em] text-[#F2F1ED]">
                  Three Steps.
                  <span className="block font-editorial italic font-normal text-[#92949A] normal-case mt-1">
                    One minute from loader to session.
                  </span>
                </h2>
              </div>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#92949A] max-w-xs">
                Drop one line into your executor. Everything else resolves automatically.
              </p>
            </div>

            {/* Step 01 — Featured Bootstrap Plate */}
            <EditorialReveal className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center bg-[#08090B]/90 backdrop-blur-sm border border-[#24262B] p-6 sm:p-10 mb-8">
              <div className="lg:col-span-5">
                <div className="flex items-center gap-3 mb-4">
                  <span className="font-editorial text-4xl text-[#F2F1ED] leading-none">01</span>
                  <span className="h-px w-8 bg-[#B51F32]" aria-hidden="true" />
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#666A73]">
                    BOOTSTRAP
                  </span>
                </div>
                <h3 className="font-poster text-2xl sm:text-3xl uppercase tracking-[0.02em] text-[#F2F1ED]">
                  Copy the Loader
                </h3>
                <p className="mt-3 text-sm text-[#92949A] leading-relaxed font-light">
                  One single line serves every supported experience. Paste it into your executor and
                  let the hub identify the active title automatically.
                </p>
                <button
                  type="button"
                  data-cursor="accent"
                  onClick={() => void handleCopyLoadstring(false)}
                  className="group ed-btn-wipe-crimson mt-6 inline-flex items-center gap-2.5 h-10 px-5 bg-[#F2F1ED] text-[#08090B] hover:text-[#F2F1ED] hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-all duration-300 font-mono text-[10px] font-medium uppercase tracking-[0.18em] cursor-pointer"
                >
                  <AnimatedCopyIcon copied={copiedLoader} size={13} className="relative z-10" />
                  <span className="relative z-10">{copiedLoader ? 'Copied' : 'Copy Loadstring'}</span>
                </button>
              </div>

              <div className="lg:col-span-7 bg-[#0D0E10] border border-[#24262B]">
                <div className="flex items-center justify-between px-4 py-3 border-b border-[#24262B]">
                  <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#D8D8D5]">
                    <Terminal size={12} className="text-[#B51F32]" aria-hidden="true" />
                    bootstrap.luau
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73]">
                    LUAVM / READY
                  </span>
                </div>
                <pre className="p-5 sm:p-6 font-mono text-xs sm:text-[13px] text-[#F2F1ED] overflow-x-auto leading-relaxed">
                  <span className="text-[#F2F1ED]">loadstring</span>
                  <span className="text-[#666A73]">(</span>
                  <span className="text-[#A8ABB2]">game</span>
                  <span className="text-[#666A73]">:</span>
                  <span className="text-[#F2F1ED]">HttpGet</span>
                  <span className="text-[#666A73]">(</span>
                  <span className="text-[#D8D8D5]">&quot;{loaderUrl}&quot;</span>
                  <span className="text-[#666A73]">))()</span>
                </pre>
              </div>
            </EditorialReveal>

            {/* Steps 02 & 03 — Asymmetrical Editorial Pair */}
            <EditorialReveal delay={0.08} className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
              <TiltPlate maxTilt={2.5}>
                <div className="h-full bg-[#08090B]/90 border border-[#24262B] hover:border-[#383B42] transition-colors p-6 sm:p-9">
                  <div className="flex items-center gap-3 mb-4">
                    <span className="font-editorial text-4xl text-[#F2F1ED] leading-none">02</span>
                    <span className="h-px w-8 bg-[#383B42]" aria-hidden="true" />
                    <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#666A73]">
                      検証 / VERIFY
                    </span>
                  </div>
                  <h3 className="font-poster text-2xl uppercase tracking-[0.02em] text-[#F2F1ED]">
                    Complete Verification
                  </h3>
                  <p className="mt-3 text-sm text-[#92949A] leading-relaxed font-light">
                    Sign in, finish one quick verification checkpoint, and unlock an account-bound
                    access key immediately.
                  </p>
                  <div className="mt-7 divide-y divide-[#24262B] border-y border-[#24262B]">
                    <div className="flex items-center gap-3 py-3.5">
                      <span className="font-mono text-[10px] text-[#666A73]">01</span>
                      <ShieldCheck size={14} className="text-[#92949A] shrink-0" aria-hidden="true" />
                      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#D8D8D5]">
                        LootLabs Verification
                      </span>
                      <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.18em] text-[#92949A]">
                        REQUIRED
                      </span>
                    </div>
                    <div className="flex items-center gap-3 py-3.5">
                      <span className="font-mono text-[10px] text-[#666A73]">02</span>
                      <KeyRound size={14} className="text-[#B51F32] shrink-0" aria-hidden="true" />
                      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#D8D8D5]">
                        Claim Active Key
                      </span>
                      <span className="ml-auto font-mono text-[11px] text-[#F2F1ED] tabular-nums">
                        24h – 72h
                      </span>
                    </div>
                  </div>
                </div>
              </TiltPlate>

              <TiltPlate maxTilt={2.5}>
                <div className="h-full bg-[#08090B]/90 border border-[#24262B] hover:border-[#383B42] transition-colors p-6 sm:p-9 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-3 mb-4">
                      <span className="font-editorial text-4xl text-[#F2F1ED] leading-none">03</span>
                      <span className="h-px w-8 bg-[#383B42]" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#666A73]">
                        ACTIVATE
                      </span>
                    </div>
                    <h3 className="font-poster text-2xl uppercase tracking-[0.02em] text-[#F2F1ED]">
                      Paste It In Game
                    </h3>
                    <p className="mt-3 text-sm text-[#92949A] leading-relaxed font-light">
                      Execute the loader inside any supported game, enter your active key once, and
                      the interface opens with zero extra configuration.
                    </p>
                  </div>
                  <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="flex-1 px-4 py-3 bg-[#141518] border border-[#24262B] font-mono text-sm tracking-[0.18em] text-[#F2F1ED] tabular-nums">
                      NR-7KQ2-M9XD
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('keys')}
                      className="group inline-flex items-center justify-center gap-2 h-[46px] px-5 border border-[#383B42] text-[#F2F1ED] hover:border-[#F2F1ED] hover:bg-[#141518] hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-all duration-200 font-mono text-[10px] uppercase tracking-[0.18em] cursor-pointer whitespace-nowrap"
                    >
                      <span>Open Keys</span>
                      <ArrowUpRight size={13} className="ed-arrow-up" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </TiltPlate>
            </EditorialReveal>
          </div>
        </section>
      </FloatingStage>

      {/* ══════════════════════════════════════════════════
          05. SCRIPT & GAME ARCHIVE SHOWCASE
         ══════════════════════════════════════════════════ */}
      <section
        id="games"
        className="relative w-full py-24 sm:py-32 bg-[#08090B] border-b border-[#24262B] overflow-x-clip"
      >
        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div>
              <EditorialKicker accent jp="記録">
                Script Showcase
              </EditorialKicker>
              <h2 className="mt-4 font-poster uppercase text-4xl sm:text-6xl leading-[0.92] tracking-[-0.02em] text-[#F2F1ED]">
                One Loader.
                <span className="font-editorial italic font-normal text-[#92949A] normal-case ml-3">
                  Every game.
                </span>
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('games')}
              className="pb-link-underline self-start md:self-auto inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#F2F1ED] pb-1 cursor-pointer"
            >
              <span>View All Games &amp; Tools</span>
              <ArrowUpRight size={13} className="ed-arrow-up" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
            {supportedGames.map((game, idx) => (
              <ImageMaskReveal
                key={game.id}
                delay={idx * 0.06}
                className={idx % 2 === 1 ? 'lg:mt-8' : ''}
              >
                <TiltPlate maxTilt={4}>
                  <button
                    type="button"
                    data-cursor="image"
                    onClick={() => void triggerLoad(game)}
                    className="group ed-card-hover relative w-full flex flex-col text-left bg-[#0D0E10] border border-[#24262B] hover:border-[#666A73] active:scale-[0.99] transition-all duration-300 cursor-pointer"
                  >
                    <div className="relative aspect-square w-full overflow-hidden border-b border-[#24262B] bg-[#141518]">
                      <img
                        src={game.iconUrl || getLocalGameIcon(game.id)}
                        alt={game.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback = getLocalGameIcon(game.id);
                          if (!e.currentTarget.src.endsWith(fallback)) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        className="ed-photo w-full h-full object-cover group-hover:scale-105"
                      />
                      <span className="absolute top-3 left-3 font-mono text-[10px] tracking-[0.16em] text-[#F2F1ED] bg-[#08090B]/85 px-2 py-0.5 border border-[#24262B]">
                        0{idx + 1}
                      </span>
                    </div>
                    <div className="p-4 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <b className="block font-poster text-base font-medium uppercase tracking-[0.04em] text-[#F2F1ED] truncate">
                          {game.name}
                        </b>
                        <small className="block font-mono text-[9px] uppercase tracking-[0.18em] text-[#666A73] mt-1">
                          {BRAND.hubName}
                        </small>
                      </div>
                      <ArrowUpRight
                        size={15}
                        className="text-[#666A73] group-hover:text-[#B51F32] ed-arrow-up transition-colors shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                </TiltPlate>
              </ImageMaskReveal>
            ))}
          </div>

          <EditorialRule label="ARCHIVE" className="mt-14 mb-6" />

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#666A73]">
              Requesting another experience for {BRAND.hubName}?
            </span>
            <button
              type="button"
              onClick={() => onNavigate('discord')}
              className="pb-link-underline inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-[#D8D8D5] hover:text-[#F2F1ED] pb-1 cursor-pointer"
            >
              <span>Request in Discord</span>
              <ArrowUpRight size={13} className="ed-arrow-up" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════
          06. BRAND STATEMENT DRIFT & EDITORIAL FAQ
         ══════════════════════════════════════════════════ */}
      <section
        id="faq"
        className="relative w-full py-24 sm:py-32 bg-[#0D0E10] border-b border-[#24262B] overflow-x-clip"
      >
        <ScrollDriftWord
          text="CRAFTED IN SILENCE — BUILT TO LAST —"
          direction={1}
          className="font-editorial italic text-[clamp(2.8rem,7vw,6rem)] text-[#141518] leading-none mb-12"
        />

        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
            <div className="lg:col-span-4">
              <EditorialKicker accent jp="質問">
                Support
              </EditorialKicker>
              <h2 className="mt-4 font-editorial italic text-5xl sm:text-6xl font-normal text-[#F2F1ED] leading-[0.95]">
                Questions
              </h2>
              <p className="mt-5 text-sm text-[#92949A] leading-relaxed font-light max-w-xs">
                Essential details on access keys, executor compatibility, and how the universal
                loader routes modules.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('discord')}
                className="group mt-8 inline-flex items-center gap-2 h-10 px-5 border border-[#383B42] text-[#F2F1ED] hover:border-[#F2F1ED] hover:bg-[#141518] hover:-translate-y-0.5 active:scale-[0.98] transition-all font-mono text-[10px] uppercase tracking-[0.18em] cursor-pointer"
              >
                <span>Ask in Discord</span>
                <ArrowUpRight size={13} className="ed-arrow-up" aria-hidden="true" />
              </button>
            </div>

            <div className="lg:col-span-8 border-t border-[#24262B]">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.question} className="border-b border-[#24262B]">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`qa-${idx}`}
                      onClick={() => setOpenFaq((prev) => (prev === idx ? null : idx))}
                      className="w-full flex items-center gap-6 py-6 text-left cursor-pointer group"
                    >
                      <span
                        className={`font-mono text-[11px] tracking-[0.14em] shrink-0 transition-colors ${
                          isOpen ? 'text-[#B51F32]' : 'text-[#666A73]'
                        }`}
                      >
                        0{idx + 1}
                      </span>
                      <span className="font-poster text-base sm:text-lg tracking-[0.01em] text-[#F2F1ED] group-hover:text-[#D8D8D5] flex-1 transition-colors">
                        {item.question}
                      </span>
                      <motion.span
                        animate={{ rotate: isOpen ? 45 : 0 }}
                        transition={{ duration: shouldReduce ? 0 : 0.2, ease: NAERO_TOKENS.ease }}
                        className={`inline-flex shrink-0 transition-colors ${
                          isOpen ? 'text-[#B51F32]' : 'text-[#666A73] group-hover:text-[#F2F1ED]'
                        }`}
                        aria-hidden="true"
                      >
                        <Plus size={15} />
                      </motion.span>
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          id={`qa-${idx}`}
                          role="region"
                          initial={shouldReduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={shouldReduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          transition={{ duration: 0.26, ease: NAERO_TOKENS.ease }}
                          className="overflow-hidden"
                        >
                          <div className="pb-6 pl-12 pr-6">
                            <p className="text-sm text-[#92949A] leading-relaxed font-light max-w-2xl">
                              {item.answer}
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════
          07. CLOSING CAMPAIGN CALL TO ACTION
         ══════════════════════════════════════════════════ */}
      <FloatingStage>
        <section className="relative w-full py-28 sm:py-36 overflow-hidden border-b border-[#24262B] bg-[#08090B]">
          {/* Restrained monochrome atmospheric lighting behind closing CTA */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 56% 50% at 50% 42%, rgba(242,241,237,0.055) 0%, rgba(56,59,66,0.09) 38%, rgba(8,9,11,0) 76%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.12]"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(242,241,237,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(242,241,237,0.05) 1px, transparent 1px)',
              backgroundSize: '56px 56px',
              maskImage:
                'radial-gradient(ellipse 62% 58% at 50% 50%, #000 10%, transparent 100%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 62% 58% at 50% 50%, #000 10%, transparent 100%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090B] via-transparent to-[#08090B]/72"
          />

          <div className="relative z-10 max-w-4xl mx-auto px-5 sm:px-6 text-center flex flex-col items-center">
            <DimensionalNaeroLogo />
            <h2
              data-cursor="text"
              className="leading-[0.92] tracking-[-0.02em] text-[#F2F1ED] ed-headline-interactive"
            >
              <span className="block font-poster font-bold uppercase text-4xl sm:text-6xl lg:text-7xl">
                {BRAND.endHeadlineTop}
              </span>
              <span className="block font-editorial italic font-normal text-[#D8D8D5] text-4xl sm:text-6xl lg:text-7xl mt-1">
                {BRAND.endHeadlineBottom}
              </span>
            </h2>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
              <MagneticSurface>
                <button
                  type="button"
                  data-cursor="accent"
                  onClick={() => onNavigate('get-access')}
                  className="group ed-btn-wipe-crimson inline-flex items-center gap-3 h-12 px-8 bg-[#F2F1ED] text-[#08090B] hover:text-[#F2F1ED] hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-all duration-300 font-mono text-[11px] font-medium uppercase tracking-[0.18em] cursor-pointer"
                >
                  <KeyRound size={14} strokeWidth={1.8} className="relative z-10" aria-hidden="true" />
                  <span className="relative z-10">Get a Free Key</span>
                  <ArrowRight size={14} strokeWidth={1.8} className="relative z-10 ed-arrow" aria-hidden="true" />
                </button>
              </MagneticSurface>
              <button
                type="button"
                onClick={() => onNavigate('loader')}
                className="group inline-flex items-center gap-2 h-12 px-7 bg-[#08090B]/70 text-[#F2F1ED] border border-[#383B42] hover:border-[#F2F1ED] hover:-translate-y-0.5 active:scale-[0.98] active:translate-y-0 transition-all duration-300 font-mono text-[11px] uppercase tracking-[0.18em] cursor-pointer"
              >
                <span>Open Loader</span>
                <ArrowUpRight size={14} className="ed-arrow-up" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </FloatingStage>

      {/* ══════════════════════════════════════════════════
          08. EDITORIAL FOOTER
         ══════════════════════════════════════════════════ */}
      <footer className="w-full bg-[#08090B] pt-20 pb-12">
        <div className="max-w-[1380px] mx-auto px-5 sm:px-8 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 pb-14 border-b border-[#24262B]">
            <div className="lg:col-span-4">
              <div className="flex items-center gap-3">
                <ShatterLogo size="sm" interactive={false} />
                <div className="flex flex-col">
                  <span className="font-poster text-lg font-medium tracking-[0.22em] uppercase text-[#F2F1ED]">
                    {BRAND.name}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#666A73]">
                    {BRAND.name} / 記録
                  </span>
                </div>
              </div>
              <p className="mt-5 text-sm text-[#666A73] max-w-xs leading-relaxed font-light">
                {BRAND.headlineTop} {BRAND.headlineMuted}. {BRAND.sloganLine1}
              </p>
            </div>

            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-8 font-mono text-[11px]">
              <div className="flex flex-col items-start gap-3">
                <b className="text-[#F2F1ED] uppercase tracking-[0.2em] text-[10px] mb-1">
                  {BRAND.hubName}
                </b>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('get-access')}>Get a key</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('games')}>Games</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => scrollToSection('how')}>How it works</button>
              </div>
              <div className="flex flex-col items-start gap-3">
                <b className="text-[#F2F1ED] uppercase tracking-[0.2em] text-[10px] mb-1">
                  Scripts
                </b>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => void handleCopyLoadstring(true)}>
                  {copiedFooterLoader ? 'Copied' : 'Hub loader'}
                </button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('keys')}>Key portal</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('status')}>Status</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('updates')}>Updates</button>
              </div>
              <div className="flex flex-col items-start gap-3">
                <b className="text-[#F2F1ED] uppercase tracking-[0.2em] text-[10px] mb-1">
                  Community
                </b>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('discord')}>Discord</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onOpenSupport?.()}>Support</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('faq')}>FAQ</button>
              </div>
              <div className="flex flex-col items-start gap-3">
                <b className="text-[#F2F1ED] uppercase tracking-[0.2em] text-[10px] mb-1">
                  Legal
                </b>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('terms')}>Terms</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('privacy')}>Privacy</button>
                <button type="button" className="pb-link-underline text-[#666A73] hover:text-[#F2F1ED] transition-colors uppercase tracking-[0.12em] cursor-pointer" onClick={() => onNavigate('auth')}>Account</button>
              </div>
            </div>
          </div>

          <div className="pt-7 flex flex-col sm:flex-row items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[#666A73]">
            <span>© 2026 {BRAND.studioName} — Not affiliated with Roblox.</span>
            <span className="text-[#D8D8D5]">{BRAND.domain}</span>
          </div>
        </div>
      </footer>

      <LoadedGameModal />
    </div>
  );
}
