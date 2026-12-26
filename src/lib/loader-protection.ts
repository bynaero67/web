import type { Request } from 'express';

const BROWSER_FETCH_TOOLS = [
  'mozilla/',
  'chrome/',
  'safari/',
  'firefox/',
  'edg/',
  'opr/',
  'curl/',
  'wget/',
  'python',
  'urllib',
  'aiohttp',
  'httpx',
  'axios',
  'node-fetch',
  'undici',
  'bun/',
  'deno/',
  'got/',
  'superagent',
  'reqwest',
  'hyper/',
  'go-http-client',
  'java/',
  'postman',
  'insomnia',
  'httpie',
  'ruby',
  'php/',
  'libwww-perl',
  'playwright',
  'puppeteer',
  'headless',
  'powershell',
  'invoke-webrequest',
  'restsharp',
  'scrapy',
  'discordbot',
  'telegrambot',
  'twitterbot',
  'slackbot',
  'facebookexternalhit',
  'whatsapp',
  'googlebot',
  'bingbot',
];

const EXECUTOR_USER_AGENTS = [
  'roblox',
  'robloxstudio',
  'robloxapp',
  'wininet',
  'winhttp',
  'cfnetwork',
  'dalvik',
  'okhttp',
  'krnl',
  'synapse',
  'wave',
  'solara',
  'delta',
  'codex',
  'fluxus',
  'hydrogen',
  'vegax',
  'macsploit',
  'seliware',
  'awp',
  'xeno',
  'nihon',
  'bunni',
  'velocity',
  'ronix',
  'volcano',
  'zenith',
  'sirhurt',
  'scriptware',
  'evon',
  'valyse',
  'arceus',
  'potassium',
  'volt',
  'cryptic',
  'swift',
  'argon',
  'zorara',
  'celery',
  'trigon',
  'jjsploit',
  'matcha',
];

const EXECUTOR_FINGERPRINT_HEADERS = [
  'roblox-id',
  'exploit-guid',
  'syn-fingerprint',
  'krnl-hwid',
  'sw-fingerprint',
  'wave-fingerprint',
  'codex-fingerprint',
  'delta-fingerprint',
  'flux-fingerprint',
  'x-naero-executor',
];

const FORBIDDEN_FETCH_HEADERS = [
  'sec-fetch-mode',
  'sec-fetch-site',
  'sec-fetch-dest',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
  'origin',
  'x-requested-with',
  'dnt',
  'sec-gpc',
];

export type LoaderAccessVerdict =
  | { kind: 'browser-html' }
  | { kind: 'blocked-fetch'; reason: string }
  | { kind: 'executor' };

function headerStr(req: Request, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val.join(', ');
  return typeof val === 'string' ? val : '';
}

export function classifyLoaderRequest(req: Request): LoaderAccessVerdict {
  const accept = headerStr(req, 'accept').toLowerCase();
  const secFetchDest = headerStr(req, 'sec-fetch-dest').toLowerCase();
  const secFetchMode = headerStr(req, 'sec-fetch-mode').toLowerCase();
  const upgradeInsecure = headerStr(req, 'upgrade-insecure-requests');
  const ua = headerStr(req, 'user-agent').trim();
  const uaLower = ua.toLowerCase();

  // Only GET requests may ever access the loader endpoint
  if (req.method !== 'GET') {
    return {
      kind: 'blocked-fetch',
      reason: 'Protected endpoint — this is intended for your executor only.',
    };
  }

  // Human browser page visit: show protected notice + copyable loadstring box (never raw Lua)
  if (
    secFetchDest === 'document' ||
    upgradeInsecure === '1' ||
    (accept.includes('text/html') && !secFetchMode.includes('cors'))
  ) {
    return { kind: 'browser-html' };
  }

  // Block any browser fetch() / XHR / CORS / CSRF-carried / client-hinted attempts
  if (FORBIDDEN_FETCH_HEADERS.some((hdr) => Boolean(headerStr(req, hdr)))) {
    return {
      kind: 'blocked-fetch',
      reason: 'Protected endpoint — browser fetch and cross-origin retrieval are disabled.',
    };
  }

  // Never allow browser or HTTP scraper user-agents, even if an executor token is appended
  const looksLikeScraperOrBrowser = BROWSER_FETCH_TOOLS.some((tool) => uaLower.includes(tool));
  if (!ua || looksLikeScraperOrBrowser) {
    return {
      kind: 'blocked-fetch',
      reason: 'Protected endpoint — this is intended for your executor only.',
    };
  }

  const hasExecutorUa = EXECUTOR_USER_AGENTS.some((token) => uaLower.includes(token));
  const hasExecutorHeader = EXECUTOR_FINGERPRINT_HEADERS.some((hdr) => Boolean(headerStr(req, hdr)));

  if (!hasExecutorUa && !hasExecutorHeader) {
    return {
      kind: 'blocked-fetch',
      reason: 'Protected endpoint — this is intended for your executor only.',
    };
  }

  return { kind: 'executor' };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderProtectedLoaderHtml(options: {
  loadstring: string;
  endpointUrl: string;
  version: string;
}): string {
  const safeLoadstring = escapeHtml(options.loadstring);
  const safeUrl = escapeHtml(options.endpointUrl);
  const safeVersion = escapeHtml(options.version);
  const jsonLoadstring = JSON.stringify(options.loadstring).replace(/</g, '\\u003c');
  const isHttps = /^https:\/\//i.test(options.endpointUrl);
  const logoUrl = '/assets/aistudio/naero-logo-transparent_d60e3527.png?v=3';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <meta name="theme-color" content="#08090B" />
  <title>Naero · Protected Loader Endpoint</title>
  <link rel="icon" type="image/png" href="${logoUrl}" />
  <style>
    :root {
      color-scheme: dark;
      --bg-deep: #08090B;
      --bg: #0D0E10;
      --surface: #141518;
      --surface-2: #1B1D21;
      --surface-el: #24262B;
      --border: #383B42;
      --light: #F2F1ED;
      --light-2: #D8D8D5;
      --muted: #92949A;
      --gray: #666A73;
      --crimson: #B51F32;
      --crimson-deep: #801C2B;
      --mono: ui-monospace, "IBM Plex Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: var(--bg-deep);
      color: var(--light);
      font-family: var(--sans);
      overflow-x: hidden;
      -webkit-font-smoothing: antialiased;
    }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px 20px;
      position: relative;
    }

    /* Blueprint grid + construction lines */
    .bg-grid {
      position: fixed;
      inset: 0;
      pointer-events: none;
      opacity: 0.24;
      background-image:
        linear-gradient(to right, rgba(242,241,237,0.055) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(242,241,237,0.055) 1px, transparent 1px);
      background-size: 44px 44px;
      -webkit-mask-image: radial-gradient(ellipse 74% 68% at 50% 50%, #000 14%, transparent 100%);
      mask-image: radial-gradient(ellipse 74% 68% at 50% 50%, #000 14%, transparent 100%);
      z-index: 0;
    }
    .bg-axes {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 0;
    }
    .bg-axes::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: 1px;
      background: rgba(36,38,43,0.55);
    }
    .bg-axes::after {
      content: "";
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 1px;
      background: rgba(36,38,43,0.55);
    }
    .bg-glow {
      position: fixed;
      right: -8%;
      top: 50%;
      width: min(72vw, 680px);
      height: min(72vw, 680px);
      transform: translateY(-50%);
      border-radius: 50%;
      pointer-events: none;
      background: radial-gradient(circle, rgba(181,31,50,0.2) 0%, rgba(128,28,43,0.1) 36%, rgba(8,9,11,0) 72%);
      filter: blur(72px);
      z-index: 0;
    }
    .coords {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 1;
      font-family: var(--mono);
      font-size: 9px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: var(--gray);
    }
    .coord {
      position: absolute;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .coord-tl { top: 22px; left: 24px; }
    .coord-tr { top: 22px; right: 24px; }
    .coord-bl { bottom: 22px; left: 24px; }
    .coord-br { bottom: 22px; right: 24px; }
    .coord-line { width: 22px; height: 1px; background: rgba(181,31,50,0.75); }
    .coord-sq { width: 4px; height: 4px; background: var(--crimson); }

    /* Subtle floating dust specks (desktop only) */
    .particles {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 1;
    }
    .pt {
      position: absolute;
      width: 2px;
      height: 2px;
      background: var(--light);
      opacity: 0.16;
      animation: pt-drift 9s ease-in-out infinite;
    }
    .pt:nth-child(1) { left: 10%; top: 22%; animation-duration: 8.5s; }
    .pt:nth-child(2) { left: 22%; top: 76%; width: 1.5px; height: 1.5px; animation-duration: 10s; animation-delay: 1.2s; }
    .pt:nth-child(3) { left: 46%; top: 14%; animation-duration: 9.2s; animation-delay: 0.6s; }
    .pt:nth-child(4) { left: 74%; top: 18%; width: 1.5px; height: 1.5px; animation-duration: 10.6s; animation-delay: 2.0s; }
    .pt:nth-child(5) { left: 88%; top: 72%; animation-duration: 8.8s; animation-delay: 1.5s; }
    .pt:nth-child(6) { left: 62%; top: 86%; width: 1.5px; height: 1.5px; animation-duration: 9.8s; animation-delay: 0.9s; }
    @keyframes pt-drift {
      0%, 100% { transform: translateY(0); opacity: 0.1; }
      50% { transform: translateY(-14px); opacity: 0.34; }
    }

    /* Main split layout */
    .layout {
      position: relative;
      z-index: 2;
      width: min(100%, 1060px);
      display: grid;
      grid-template-columns: minmax(0, 1.18fr) minmax(260px, 0.82fr);
      align-items: center;
      gap: clamp(28px, 5vw, 72px);
    }

    /* Main restricted-access loader panel */
    .panel {
      position: relative;
      width: 100%;
      background: rgba(13,14,16,0.94);
      border: 1px solid var(--surface-el);
      box-shadow: 0 32px 90px rgba(0,0,0,0.85);
      overflow: hidden;
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
    }
    .panel::before {
      content: "";
      position: absolute;
      inset-inline: 0;
      top: 0;
      height: 1px;
      background: linear-gradient(to right, transparent, rgba(181,31,50,0.75), transparent);
      z-index: 3;
    }
    .corner {
      position: absolute;
      width: 11px;
      height: 11px;
      pointer-events: none;
      z-index: 4;
    }
    .c-tl { top: 0; left: 0; border-top: 1px solid var(--crimson); border-left: 1px solid var(--crimson); }
    .c-tr { top: 0; right: 0; border-top: 1px solid var(--crimson); border-right: 1px solid var(--crimson); }
    .c-bl { bottom: 0; left: 0; border-bottom: 1px solid var(--crimson); border-left: 1px solid var(--crimson); }
    .c-br { bottom: 0; right: 0; border-bottom: 1px solid var(--crimson); border-right: 1px solid var(--crimson); }

    /* Smooth crimson scanline sweeping across panel */
    .scanline {
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      height: 68px;
      pointer-events: none;
      background: linear-gradient(
        to bottom,
        rgba(181,31,50,0) 0%,
        rgba(181,31,50,0.06) 76%,
        rgba(181,31,50,0.34) 100%
      );
      animation: panel-scan 5.4s linear infinite;
      z-index: 1;
    }
    @keyframes panel-scan {
      0% { transform: translateY(-100%); }
      100% { transform: translateY(680%); }
    }

    .head {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 15px 24px;
      border-bottom: 1px solid var(--surface-el);
      background: rgba(8,9,11,0.75);
      font-family: var(--mono);
      font-size: 10px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: var(--light-2);
      min-width: 0;
    }
    .brand-sq {
      width: 6px;
      height: 6px;
      background: var(--crimson);
      flex-shrink: 0;
      animation: pulse-dot 2s ease-in-out infinite;
    }
    @keyframes pulse-dot {
      0%, 100% { opacity: 0.45; }
      50% { opacity: 1; }
    }
    .ver {
      color: var(--gray);
      white-space: nowrap;
      flex-shrink: 0;
    }

    .body {
      position: relative;
      z-index: 2;
      padding: 28px 24px 24px;
    }
    .kicker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-family: var(--mono);
      font-size: 10px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: var(--crimson);
      margin-bottom: 12px;
    }
    h1 {
      margin: 0;
      font-size: clamp(21px, 3vw, 27px);
      font-weight: 600;
      line-height: 1.22;
      letter-spacing: -0.025em;
      color: var(--light);
    }
    p {
      margin: 12px 0 0;
      font-size: 14px;
      line-height: 1.65;
      color: var(--muted);
      max-width: 54ch;
    }

    /* Loader code block */
    .loader-box {
      margin-top: 22px;
      background: var(--surface);
      border: 1px solid var(--surface-el);
      padding: 16px 18px;
    }
    .box-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 10px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--surface-el);
      font-family: var(--mono);
      font-size: 9.5px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--gray);
    }
    .box-top .tag { color: var(--light-2); }
    code {
      display: block;
      font-family: var(--mono);
      font-size: 12.5px;
      line-height: 1.6;
      color: var(--light);
      word-break: break-all;
      user-select: all;
    }

    /* Honest indeterminate scan bar */
    .track {
      margin-top: 20px;
      height: 2px;
      width: 100%;
      background: var(--surface-2);
      overflow: hidden;
      position: relative;
    }
    .track-bar {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 34%;
      background: linear-gradient(to right, transparent, var(--crimson), transparent);
      animation: track-sweep 2.1s ease-in-out infinite;
    }
    @keyframes track-sweep {
      0% { transform: translateX(-110%); }
      100% { transform: translateX(310%); }
    }

    /* Actions — strict NAERO sharp square buttons */
    .actions {
      margin-top: 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      flex-wrap: wrap;
    }
    .endpoint {
      font-family: var(--mono);
      font-size: 11px;
      color: var(--gray);
      word-break: break-all;
    }
    .btn-primary {
      appearance: none;
      border: 0;
      border-radius: 0;
      height: 40px;
      padding: 0 22px;
      background: var(--light);
      color: var(--bg-deep);
      font-family: var(--mono);
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      cursor: pointer;
      transition: transform 0.2s cubic-bezier(0.22,1,0.36,1), background-color 0.2s ease, color 0.2s ease;
    }
    .btn-primary:hover {
      background: var(--light-2);
      transform: translateY(-2px);
    }
    .btn-primary:active {
      transform: translateY(0);
    }
    .btn-primary:focus-visible {
      outline: 1px solid var(--crimson);
      outline-offset: 2px;
    }
    .btn-primary.copied {
      background: var(--crimson);
      color: var(--light);
    }

    /* Concise terminal status strip */
    .telemetry {
      position: relative;
      z-index: 2;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      padding: 14px 24px;
      border-top: 1px solid var(--surface-el);
      background: rgba(8,9,11,0.55);
      font-family: var(--mono);
      font-size: 9px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
    }
    .tel-k { display: block; color: var(--gray); margin-bottom: 3px; }
    .tel-v { display: block; color: var(--light-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tel-v.accent { color: var(--crimson); }
    .tel-r { text-align: right; }

    .foot {
      position: relative;
      z-index: 2;
      padding: 12px 24px;
      border-top: 1px solid var(--surface-el);
      font-family: var(--mono);
      font-size: 9.5px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--gray);
      display: flex;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    /* Security Radar + Floating 3D Metallic Official NAERO Logo */
    .stage {
      position: relative;
      min-width: 0;
      min-height: 360px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      perspective: 820px;
    }
    .radar-wrap {
      position: relative;
      width: min(76vw, 310px);
      aspect-ratio: 1;
      display: grid;
      place-items: center;
    }
    .radar-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    .radar-sweep {
      position: absolute;
      inset: 4%;
      border-radius: 50%;
      background: conic-gradient(
        from 0deg,
        rgba(181,31,50,0) 0deg,
        rgba(181,31,50,0) 290deg,
        rgba(181,31,50,0.22) 354deg,
        rgba(181,31,50,0.52) 360deg
      );
      -webkit-mask-image: radial-gradient(circle, transparent 16%, #000 100%);
      mask-image: radial-gradient(circle, transparent 16%, #000 100%);
      animation: radar-spin 5.5s linear infinite;
      pointer-events: none;
    }
    @keyframes radar-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    .blip {
      animation: blip-pulse 3.8s ease-in-out infinite;
    }
    .blip-2 { animation-delay: 1.4s; }
    .blip-3 { animation-delay: 2.6s; }
    @keyframes blip-pulse {
      0%, 100% { opacity: 0; }
      45% { opacity: 0.85; }
    }
    .shadow-floor {
      position: absolute;
      bottom: 8%;
      width: 44%;
      height: 14px;
      border-radius: 50%;
      background: rgba(0,0,0,0.88);
      filter: blur(12px);
      animation: shadow-breathe 4.8s ease-in-out infinite;
      pointer-events: none;
    }
    @keyframes shadow-breathe {
      0%, 100% { transform: scaleX(0.92); opacity: 0.48; }
      50% { transform: scaleX(1.06); opacity: 0.72; }
    }
    .logo-float {
      position: relative;
      width: 48%;
      aspect-ratio: 1;
      transform-style: preserve-3d;
      animation: logo-bob 4.8s ease-in-out infinite;
    }
    @keyframes logo-bob {
      0%, 100% { transform: translateY(0) rotateZ(-0.8deg); }
      50% { transform: translateY(-9px) rotateZ(0.8deg); }
    }
    .logo-tilt {
      position: relative;
      width: 100%;
      height: 100%;
      transform-style: preserve-3d;
      transition: transform 0.25s cubic-bezier(0.22,1,0.36,1);
    }
    .logo-layer {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
      user-select: none;
      -webkit-user-drag: none;
      pointer-events: none;
    }
    .l-back-1 { transform: translateZ(-14px) scale(1.01); opacity: 0.65; filter: brightness(0.16) contrast(1.25); }
    .l-back-2 { transform: translateZ(-9px); opacity: 0.78; filter: brightness(0.26) contrast(1.25); }
    .l-rim { transform: translateZ(-4px); opacity: 0.62; filter: brightness(0.65) saturate(1.5) drop-shadow(0 0 14px rgba(181,31,50,0.52)); }
    .l-front {
      position: relative;
      transform: translateZ(3px);
      filter: drop-shadow(0 12px 22px rgba(0,0,0,0.78)) drop-shadow(0 0 16px rgba(181,31,50,0.34));
    }
    .stage-cap {
      margin-top: 12px;
      font-family: var(--mono);
      font-size: 9.5px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: var(--gray);
      text-align: center;
    }

    @media (max-width: 820px) {
      .layout { grid-template-columns: 1fr; gap: 20px; max-width: 600px; }
      .stage { order: -1; min-height: 240px; }
      .radar-wrap { width: min(62vw, 230px); }
      .coords, .particles { display: none; }
      .head, .body, .telemetry, .foot { padding-left: 18px; padding-right: 18px; }
    }
    @media (max-width: 480px) {
      body { padding: 16px 12px; }
      .telemetry { grid-template-columns: 1fr 1fr; }
      .tel-r { text-align: left; }
      .btn-primary { width: 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
      .scanline, .radar-sweep, .blip, .shadow-floor, .logo-float, .pt, .track-bar, .brand-sq {
        animation: none;
      }
      .track-bar { width: 100%; opacity: 0.45; }
    }
  </style>
</head>
<body>
  <div class="bg-grid" aria-hidden="true"></div>
  <div class="bg-axes" aria-hidden="true"></div>
  <div class="bg-glow" aria-hidden="true"></div>

  <div class="coords" aria-hidden="true">
    <span class="coord coord-tl"><span class="coord-line"></span>SEC // LOADER-01</span>
    <span class="coord coord-tr">00.00 : 00.00</span>
    <span class="coord coord-bl">naero.cyou</span>
    <span class="coord coord-br">RESTRICTED<span class="coord-sq"></span></span>
  </div>

  <div class="particles" aria-hidden="true">
    <span class="pt"></span><span class="pt"></span><span class="pt"></span>
    <span class="pt"></span><span class="pt"></span><span class="pt"></span>
  </div>

  <div class="layout">
    <main class="panel">
      <span class="corner c-tl" aria-hidden="true"></span>
      <span class="corner c-tr" aria-hidden="true"></span>
      <span class="corner c-bl" aria-hidden="true"></span>
      <span class="corner c-br" aria-hidden="true"></span>
      <div class="scanline" aria-hidden="true"></div>

      <div class="head">
        <span class="brand"><span class="brand-sq" aria-hidden="true"></span>Naero // Protected Endpoint</span>
        <span class="ver">v${safeVersion} · CIPHER</span>
      </div>

      <div class="body">
        <span class="kicker">ACCESS RESTRICTED · EXECUTOR CHANNEL</span>
        <h1>Protected endpoint — this is intended for your executor only.</h1>
        <p>Direct browser views and programmatic fetches cannot read the protected script payload. Copy the loader below and execute it inside your Roblox executor.</p>

        <div class="loader-box">
          <div class="box-top">
            <span class="tag">LUAU LOADER</span>
            <span>EXECUTOR ONLY</span>
          </div>
          <code id="naero-loader-line">${safeLoadstring}</code>
        </div>

        <div class="track" aria-hidden="true"><div class="track-bar"></div></div>

        <div class="actions">
          <span class="endpoint">${safeUrl}</span>
          <button id="copy-btn" class="btn-primary" type="button">Copy Loader</button>
        </div>
      </div>

      <div class="telemetry">
        <div>
          <span class="tel-k">Access</span>
          <span class="tel-v accent">Restricted</span>
        </div>
        <div>
          <span class="tel-k">Protocol</span>
          <span class="tel-v">${isHttps ? 'HTTPS' : 'HTTP'}</span>
        </div>
        <div class="tel-r">
          <span class="tel-k">Channel</span>
          <span class="tel-v">Executor Only</span>
        </div>
      </div>

      <div class="foot">
        <span>Protected by Naero Cipher Engine</span>
        <span>Not affiliated with Roblox</span>
      </div>
    </main>

    <aside class="stage" aria-label="Naero Protected Emblem">
      <div class="radar-wrap">
        <svg class="radar-svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" fill="none" stroke="#383B42" stroke-width="0.5" stroke-opacity="0.65" />
          <circle cx="50" cy="50" r="33" fill="none" stroke="#B51F32" stroke-width="0.45" stroke-opacity="0.32" stroke-dasharray="2 3" />
          <circle cx="50" cy="50" r="20" fill="none" stroke="#383B42" stroke-width="0.45" stroke-opacity="0.55" />
          <line x1="50" y1="2" x2="50" y2="98" stroke="#24262B" stroke-width="0.5" />
          <line x1="2" y1="50" x2="98" y2="50" stroke="#24262B" stroke-width="0.5" />
          <circle class="blip" cx="73" cy="30" r="1.2" fill="#B51F32" />
          <circle class="blip blip-2" cx="28" cy="64" r="1.2" fill="#B51F32" />
          <circle class="blip blip-3" cx="67" cy="75" r="1.2" fill="#B51F32" />
        </svg>
        <div class="radar-sweep" aria-hidden="true"></div>
        <div class="shadow-floor" aria-hidden="true"></div>

        <div class="logo-float">
          <div class="logo-tilt" id="logo-tilt">
            <img class="logo-layer l-back-1" src="${logoUrl}" alt="" aria-hidden="true" draggable="false" />
            <img class="logo-layer l-back-2" src="${logoUrl}" alt="" aria-hidden="true" draggable="false" />
            <img class="logo-layer l-rim" src="${logoUrl}" alt="" aria-hidden="true" draggable="false" />
            <img class="logo-layer l-front" src="${logoUrl}" alt="Naero official logo" draggable="false" />
          </div>
        </div>
      </div>
      <div class="stage-cap">Naero Cipher Core · Protected</div>
    </aside>
  </div>

  <script>
    (function () {
      var btn = document.getElementById('copy-btn');
      var snippet = ${jsonLoadstring};
      if (btn) {
        btn.addEventListener('click', function () {
          function markCopied() {
            btn.textContent = 'Copied';
            btn.classList.add('copied');
            setTimeout(function () {
              btn.textContent = 'Copy Loader';
              btn.classList.remove('copied');
            }, 1800);
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(snippet).then(markCopied).catch(function () {});
          }
        });
      }

      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      var tilt = document.getElementById('logo-tilt');
      if (tilt && !reduced && !coarse) {
        window.addEventListener('pointermove', function (e) {
          var vw = window.innerWidth || 1;
          var vh = window.innerHeight || 1;
          var nx = Math.max(-1, Math.min(1, (e.clientX / vw) * 2 - 1));
          var ny = Math.max(-1, Math.min(1, (e.clientY / vh) * 2 - 1));
          tilt.style.transform = 'rotateY(' + (nx * 14).toFixed(2) + 'deg) rotateX(' + (-ny * 10).toFixed(2) + 'deg)';
        }, { passive: true });
      }
    })();
  </script>
</body>
</html>`;
}
