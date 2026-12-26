const fs = require('node:fs');
const path = require('node:path');
const { BRAND } = require('../config/constants');
const logger = require('./logger');

let ResvgModule = null;
try {
  // Load @resvg/resvg-js from workspace or bot node_modules
  ResvgModule = require('@resvg/resvg-js').Resvg;
} catch {
  ResvgModule = null;
}

let cachedLogoDataUri = null;
function getOfficialLogoDataUri() {
  if (cachedLogoDataUri !== null) return cachedLogoDataUri;
  const candidates = [
    path.resolve(__dirname, '..', '..', 'assets', 'naero-logo.png'),
    path.resolve(__dirname, '..', '..', '..', 'public', 'assets', 'aistudio', 'naero-logo-transparent_d60e3527.png'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        cachedLogoDataUri = `data:image/png;base64,${fs.readFileSync(filePath).toString('base64')}`;
        return cachedLogoDataUri;
      }
    } catch {
      // ignore read errors
    }
  }
  cachedLogoDataUri = '';
  return cachedLogoDataUri;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatShortDateTime(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  if (Number.isNaN(date.getTime())) return 'Just now';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}, ${year} · ${hh}:${mm} UTC`;
}

function formatAccountDate(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

async function fetchAvatarDataUri(avatarUrl) {
  if (!avatarUrl || typeof avatarUrl !== 'string') return null;
  try {
    const res = await fetch(avatarUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function buildWelcomeSvg({
  displayName,
  username,
  memberCount,
  joinedAt,
  createdAt,
  guildName,
  accentHex,
  avatarDataUri,
}) {
  const W = 960;
  const H = 440;
  const rawDisplay = String(displayName || '').replace(/[\r\n\t]+/g, ' ').trim();
  const rawUser = String(username || '').replace(/[\r\n\t]+/g, ' ').trim();
  const safeName = escapeXml((rawDisplay || rawUser || 'New Member').slice(0, 26));
  const safeHandle = escapeXml(`@${(rawUser || rawDisplay || 'member').slice(0, 28)}`);
  const safeGuild = escapeXml((guildName || BRAND.name || 'Naero').toUpperCase().slice(0, 24));
  const safeCount = escapeXml(`#${Number(memberCount || 1).toLocaleString('en-US')}`);
  const safeJoined = escapeXml(formatShortDateTime(joinedAt));
  const safeCreated = escapeXml(formatAccountDate(createdAt));
  const accent = /^#[0-9a-fA-F]{6}$/.test(accentHex || '') ? accentHex.toUpperCase() : '#B51F32';
  const initial = escapeXml((rawDisplay || rawUser || 'N').trim().charAt(0).toUpperCase() || 'N');
  const logoDataUri = getOfficialLogoDataUri();

  const avatarMarkup = avatarDataUri
    ? `<image href="${avatarDataUri}" x="84" y="124" width="188" height="188" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarInnerClip)" />`
    : `<rect x="84" y="124" width="188" height="188" fill="#141518" />
       ${
         logoDataUri
           ? `<image href="${logoDataUri}" x="108" y="148" width="140" height="140" preserveAspectRatio="xMidYMid meet" />`
           : `<text x="178" y="242" text-anchor="middle" fill="#F2F1ED" font-family="DejaVu Sans, Inter, sans-serif" font-size="76" font-weight="700">${initial}</text>`
       }`;

  const logoWatermark = logoDataUri
    ? `<image href="${logoDataUri}" x="748" y="126" width="210" height="210" preserveAspectRatio="xMidYMid meet" opacity="0.09" />`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <pattern id="naeroGrid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#383B42" stroke-opacity="0.32" stroke-width="1" />
      <rect x="-1" y="-1" width="2" height="2" fill="#666A73" fill-opacity="0.45" />
    </pattern>

    <linearGradient id="bgBase" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0D0E10" />
      <stop offset="55%" stop-color="#08090B" />
      <stop offset="100%" stop-color="#141518" />
    </linearGradient>

    <radialGradient id="crimsonWash" cx="14%" cy="50%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.22" />
      <stop offset="60%" stop-color="#801C2B" stop-opacity="0.06" />
      <stop offset="100%" stop-color="#08090B" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="rightWash" cx="92%" cy="18%" r="42%">
      <stop offset="0%" stop-color="#801C2B" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#08090B" stop-opacity="0" />
    </radialGradient>

    <linearGradient id="plateFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1B1D21" />
      <stop offset="100%" stop-color="#141518" />
    </linearGradient>

    <clipPath id="cardClip">
      <rect x="0" y="0" width="${W}" height="${H}" />
    </clipPath>

    <clipPath id="avatarInnerClip">
      <rect x="84" y="124" width="188" height="188" />
    </clipPath>
  </defs>

  <g clip-path="url(#cardClip)">
    <!-- Base Deep Black Canvas -->
    <rect width="${W}" height="${H}" fill="url(#bgBase)" />
    <rect width="${W}" height="${H}" fill="url(#naeroGrid)" />
    <rect width="${W}" height="${H}" fill="url(#crimsonWash)" />
    <rect width="${W}" height="${H}" fill="url(#rightWash)" />

    <!-- Right Architectural Diagonal Slash + Official Logo Watermark -->
    <polygon points="820,0 960,0 960,440 725,440" fill="#141518" fill-opacity="0.65" />
    <line x1="820" y1="0" x2="725" y2="440" stroke="#383B42" stroke-width="1" stroke-opacity="0.7" />
    ${logoWatermark}

    <!-- Outer Sharp Architectural Frame & Crimson Accent Bar -->
    <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#383B42" stroke-width="1" />
    <rect x="0" y="0" width="6" height="${H}" fill="${accent}" />
    <rect x="6" y="0" width="190" height="2" fill="${accent}" />

    <!-- Crisp Corner Ticks -->
    <path d="M 936 16 L 944 16 L 944 24" fill="none" stroke="${accent}" stroke-width="2" />
    <path d="M 944 416 L 944 424 L 936 424" fill="none" stroke="#383B42" stroke-width="1.5" />

    <!-- Left Sharp Avatar Plate -->
    <g>
      <rect x="68" y="108" width="220" height="220" fill="url(#plateFill)" stroke="#383B42" stroke-width="1.5" />
      <rect x="68" y="108" width="220" height="3" fill="${accent}" />
      ${avatarMarkup}
      <rect x="84" y="124" width="188" height="188" fill="none" stroke="#383B42" stroke-width="1" />
      <!-- Sharp Corner Bracket on Avatar -->
      <path d="M 68 312 L 68 328 L 84 328" fill="none" stroke="${accent}" stroke-width="2" />
      <path d="M 272 328 L 288 328 L 288 312" fill="none" stroke="${accent}" stroke-width="2" />
      <!-- Presence Square Indicator -->
      <rect x="260" y="300" width="16" height="16" fill="#08090B" />
      <rect x="263" y="303" width="10" height="10" fill="${accent}" />
    </g>

    <!-- Right Content Block -->
    <g>
      <!-- Top Eyebrow Strip -->
      <rect x="332" y="92" width="210" height="28" fill="#141518" stroke="#383B42" stroke-width="1" />
      <rect x="332" y="92" width="4" height="28" fill="${accent}" />
      <text x="348" y="111" fill="#D8D8D5" font-family="DejaVu Sans Mono, monospace" font-size="11" font-weight="700" letter-spacing="1.6">${safeGuild}</text>

      <!-- Member Index Badge -->
      <rect x="752" y="92" width="144" height="28" fill="#1B1D21" stroke="${accent}" stroke-opacity="0.7" stroke-width="1" />
      <text x="824" y="111" text-anchor="middle" fill="#F2F1ED" font-family="DejaVu Sans Mono, monospace" font-size="11.5" font-weight="700" letter-spacing="1.1">MEMBER ${safeCount}</text>

      <!-- Welcome Heading -->
      <text x="332" y="168" fill="#92949A" font-family="DejaVu Sans Mono, monospace" font-size="13" font-weight="600" letter-spacing="2.2">ACCESS GRANTED // NEW MEMBER</text>

      <!-- Member Display Name -->
      <text x="332" y="224" fill="#F2F1ED" font-family="DejaVu Sans, Inter, sans-serif" font-size="44" font-weight="700" letter-spacing="-0.6">${safeName}</text>

      <!-- Member Handle -->
      <text x="332" y="258" fill="#92949A" font-family="DejaVu Sans Mono, monospace" font-size="16" font-weight="500">${safeHandle}</text>

      <!-- Architectural Divider -->
      <line x1="332" y1="282" x2="896" y2="282" stroke="#383B42" stroke-width="1" />
      <line x1="332" y1="282" x2="404" y2="282" stroke="${accent}" stroke-width="2" />

      <!-- Sharp Metadata Plates -->
      <rect x="332" y="302" width="322" height="58" fill="#141518" stroke="#383B42" stroke-width="1" />
      <rect x="332" y="302" width="3" height="58" fill="${accent}" />
      <text x="350" y="324" fill="#666A73" font-family="DejaVu Sans Mono, monospace" font-size="10" font-weight="700" letter-spacing="1.6">JOINED AT</text>
      <text x="350" y="347" fill="#F2F1ED" font-family="DejaVu Sans Mono, monospace" font-size="13.5" font-weight="600">${safeJoined}</text>

      <rect x="668" y="302" width="228" height="58" fill="#141518" stroke="#383B42" stroke-width="1" />
      <rect x="668" y="302" width="3" height="58" fill="#383B42" />
      <text x="686" y="324" fill="#666A73" font-family="DejaVu Sans Mono, monospace" font-size="10" font-weight="700" letter-spacing="1.6">ACCOUNT CREATED</text>
      <text x="686" y="347" fill="#D8D8D5" font-family="DejaVu Sans Mono, monospace" font-size="13.5" font-weight="600">${safeCreated}</text>
    </g>

    <!-- Bottom Brand Strip -->
    <line x1="68" y1="388" x2="896" y2="388" stroke="#24262B" stroke-width="1" />
    <text x="68" y="412" fill="#666A73" font-family="DejaVu Sans Mono, monospace" font-size="10.5" letter-spacing="1.6">NAERO · OFFICIAL ACCESS GATEWAY</text>
    <text x="896" y="412" text-anchor="end" fill="#92949A" font-family="DejaVu Sans Mono, monospace" font-size="10.5" letter-spacing="1.2">naero.cyou</text>
  </g>
</svg>`;
}

async function generateWelcomeCardBuffer({
  displayName,
  username,
  avatarUrl,
  memberCount,
  joinedAt,
  createdAt,
  guildName,
  accentHex,
}) {
  if (!ResvgModule) return null;
  try {
    const avatarDataUri = await fetchAvatarDataUri(avatarUrl);
    const svg = buildWelcomeSvg({
      displayName,
      username,
      memberCount,
      joinedAt,
      createdAt,
      guildName,
      accentHex,
      avatarDataUri,
    });
    const resvg = new ResvgModule(svg, {
      fitTo: { mode: 'width', value: 960 },
      font: { loadSystemFonts: true },
    });
    const rendered = resvg.render();
    return Buffer.from(rendered.asPng());
  } catch (err) {
    logger.warn('WelcomeCard', `Failed to render welcome PNG card: ${err.message}`);
    return null;
  }
}

module.exports = {
  buildWelcomeSvg,
  generateWelcomeCardBuffer,
};
