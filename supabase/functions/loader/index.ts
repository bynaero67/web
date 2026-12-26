// Supabase Edge Function: Naero Protected Loader Delivery + Cipher Obfuscation
// Deploy with: supabase functions deploy loader --no-verify-jwt
// Required Supabase Edge Secrets (already provided by Supabase or set via CLI):
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
// Optional Secrets:
//   AUTH_SECRET / FORTRESS_ENCRYPTION_KEY (only needed when require_valid_key = true on access_keys)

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

const BLOCKED_TOOL_SIGNATURES = [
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

const EXECUTOR_HEADERS = [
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

function randInt(min: number, max: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return min + (arr[0] % (max - min + 1));
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function makeIdent(used: Set<string>): string {
  const heads = ['_0x', '_lI', '_Il', '_O0', '_1l'];
  const chars = 'lI10Oo_xXaAbBcCdDeEfF23456789';
  let name = '';
  do {
    name = heads[randInt(0, heads.length - 1)];
    const len = randInt(6, 10);
    for (let i = 0; i < len; i++) name += chars[randInt(0, chars.length - 1)];
  } while (used.has(name));
  used.add(name);
  return name;
}

function obfuscateNum(n: number): string {
  const a = randInt(13, 97);
  const b = randInt(3, 17);
  const offset = n - a * b;
  return offset >= 0 ? `(${a}*${b}+${offset})` : `(${a}*${b}-${Math.abs(offset)})`;
}

function stripLuaComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  const matchLong = (pos: number) => {
    if (source[pos] !== '[') return -1;
    let eq = 0;
    let p = pos + 1;
    while (p < len && source[p] === '=') {
      eq++;
      p++;
    }
    return p < len && source[p] === '[' ? eq : -1;
  };
  const findClose = (start: number, eqCount: number) => {
    let p = start;
    while (p < len) {
      if (source[p] === ']') {
        let eq = 0;
        let q = p + 1;
        while (q < len && source[q] === '=' && eq < eqCount) {
          eq++;
          q++;
        }
        if (eq === eqCount && q < len && source[q] === ']') return q + 1;
      }
      p++;
    }
    return len;
  };
  while (i < len) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = source[i++];
        out += c;
        if (c === '\\' && i < len) out += source[i++];
        else if (c === q) break;
      }
      continue;
    }
    if (ch === '[') {
      const eq = matchLong(i);
      if (eq >= 0) {
        const end = findClose(i + eq + 2, eq);
        out += source.slice(i, end);
        i = end;
        continue;
      }
    }
    if (ch === '-' && source[i + 1] === '-') {
      const eq = matchLong(i + 2);
      if (eq >= 0) {
        const end = findClose(i + 2 + eq + 2, eq);
        out += source.slice(i, end).includes('\n') ? '\n' : ' ';
        i = end;
        continue;
      }
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .filter((l, idx, arr) => l.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .trim();
}

function buildNaeroAsciiBanner(version = '1.0.0'): string {
  const cleanVer = version.replace(/^v/i, '').replace(/\]\]/g, '').trim() || '1.0.0';
  const subtitle = `v${cleanVer} | naero.cyou`;
  const artWidth = 36;
  const pad = Math.max(0, Math.floor((artWidth - subtitle.length) / 2));
  return [
    '--[[',
    '   _   _    _     _____  ____    ___ ',
    '  | \\ | |  / \\   | ____||  _ \\  / _ \\',
    '  |  \\| | / _ \\  |  _|  | |_) || | | |',
    '  | |\\  |/ ___ \\ | |___ |  _ < | |_| |',
    '  |_| \\_/_/   \\_\\|_____||_| \\_\\ \\___/ ',
    `  ${' '.repeat(pad)}${subtitle}`,
    ']]',
  ].join('\n');
}

function obfuscateCipherExtreme(source: string, version = '1.0.0'): string {
  const prepared = stripLuaComments(source) || 'return nil';
  const rawBytes = new TextEncoder().encode(prepared);

  const sbox = shuffle(Array.from({ length: 256 }, (_, idx) => idx));
  const invSbox = new Array<number>(256);
  for (let i = 0; i < 256; i++) invSbox[sbox[i]] = i;
  const sboxBias = randInt(29, 173);

  const keyLen = 24;
  const keyBytes = Array.from({ length: keyLen }, () => randInt(19, 241));
  const keyBias = randInt(11, 89);
  const multiplier = randInt(3, 47) * 2 + 1;
  const initialPrev = randInt(17, 233);

  const encrypted = new Uint8Array(rawBytes.length);
  let prev = initialPrev;
  for (let i = 0; i < rawBytes.length; i++) {
    const sub = sbox[rawBytes[i]];
    const stream = (keyBytes[i % keyLen] + (i + 1) * multiplier + prev) & 0xff;
    const cipherByte = (sub ^ stream) & 0xff;
    encrypted[i] = cipherByte;
    prev = cipherByte;
  }

  let checkSum = 19790521;
  for (let i = 0; i < encrypted.length; i++) {
    checkSum = (checkSum * 131 + encrypted[i]) % 2147483647;
  }

  const alpha = shuffle('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('')).join('');
  let encoded = '';
  for (let i = 0; i < encrypted.length; i += 3) {
    const b0 = encrypted[i];
    const has1 = i + 1 < encrypted.length;
    const has2 = i + 2 < encrypted.length;
    const b1 = has1 ? encrypted[i + 1] : 0;
    const b2 = has2 ? encrypted[i + 2] : 0;
    const t = (b0 << 16) | (b1 << 8) | b2;
    encoded += alpha[(t >> 18) & 63];
    encoded += alpha[(t >> 12) & 63];
    encoded += has1 ? alpha[(t >> 6) & 63] : '=';
    encoded += has2 ? alpha[t & 63] : '=';
  }

  const actualShards = Math.min(5, Math.max(1, Math.floor(encoded.length / 4)));
  const chunkLen = Math.ceil(encoded.length / actualShards);
  const shards = shuffle(
    Array.from({ length: actualShards }, (_, s) => ({
      order: s + 1,
      data: encoded.slice(s * chunkLen, (s + 1) * chunkLen),
    }))
  );

  const used = new Set<string>();
  const id = {
    env: makeIdent(used),
    bxor: makeIdent(used),
    inv: makeIdent(used),
    invSrc: makeIdent(used),
    keyTbl: makeIdent(used),
    keyRaw: makeIdent(used),
    alpha: makeIdent(used),
    alphaMap: makeIdent(used),
    shards: makeIdent(used),
    shardOrder: makeIdent(used),
    blob: makeIdent(used),
    bytes: makeIdent(used),
    out: makeIdent(used),
    prev: makeIdent(used),
    state: makeIdent(used),
    exitState: makeIdent(used),
    guard: makeIdent(used),
    decoyFn: makeIdent(used),
    decoyTbl: makeIdent(used),
    runner: makeIdent(used),
    err: makeIdent(used),
    byteFn: makeIdent(used),
    charFn: makeIdent(used),
    concatFn: makeIdent(used),
    lenFn: makeIdent(used),
    keyLen: makeIdent(used),
    i: makeIdent(used),
    idx: makeIdent(used),
    v: makeIdent(used),
    a: makeIdent(used),
    b: makeIdent(used),
    r: makeIdent(used),
    p: makeIdent(used),
    ra: makeIdent(used),
    rb: makeIdent(used),
    b0: makeIdent(used),
    b1: makeIdent(used),
    b2: makeIdent(used),
    b3: makeIdent(used),
    val: makeIdent(used),
    n: makeIdent(used),
    c1: makeIdent(used),
    c2: makeIdent(used),
    c3: makeIdent(used),
    ks: makeIdent(used),
    ch: makeIdent(used),
  };

  const st = shuffle([101, 209, 317, 421, 547, 653]);
  const invEntries = invSbox.map((v) => String((v + sboxBias) % 256)).join(',');
  const keyEntries = keyBytes.map((v) => obfuscateNum((v + keyBias) % 256)).join(',');
  const shardEntries = shards.map((s) => `[${obfuscateNum(s.order)}]="${s.data}"`).join(',');

  return [
    buildNaeroAsciiBanner(version),
    'return (function(...)',
    'if not game or (type(game)~="userdata" and type(game)~="table") then return nil end',
    `local ${id.byteFn}=string.byte local ${id.charFn}=string.char local ${id.concatFn}=table.concat local ${id.lenFn}=string.len`,
    `local ${id.bxor}=(bit32 and bit32.bxor) or function(${id.a},${id.b}) local ${id.r},${id.p}=0,1 while ${id.a}>0 or ${id.b}>0 do local ${id.ra},${id.rb}=${id.a}%2,${id.b}%2 if ${id.ra}~=${id.rb} then ${id.r}=${id.r}+${id.p} end ${id.a}=(${id.a}-${id.ra})/2 ${id.b}=(${id.b}-${id.rb})/2 ${id.p}=${id.p}*2 end return ${id.r} end`,
    `local ${id.decoyTbl}={${randInt(10, 99)},${randInt(10, 99)}} local function ${id.decoyFn}(${id.n}) return ((${id.n}*${id.n}+${id.n})%2)~=0 end if ${id.decoyFn}(${randInt(17, 99)}) then ${id.decoyTbl}[1]=0 return nil end`,
    `local ${id.invSrc}={${invEntries}} local ${id.inv}={}`,
    `local ${id.keyRaw}={${keyEntries}} local ${id.keyTbl}={}`,
    `local ${id.alpha}="${alpha.slice(0, 16)}".."${alpha.slice(16, 32)}".."${alpha.slice(32, 48)}".."${alpha.slice(48)}" local ${id.alphaMap}={}`,
    `local ${id.shards}={${shardEntries}} local ${id.bytes}={} local ${id.out}={} local ${id.blob}=""`,
    `local ${id.state}=${st[0]} local ${id.exitState}=${st[5]}`,
    `while ${id.state}~=${id.exitState} do`,
    `if ${id.state}==${st[0]} then`,
    `for ${id.i}=1,256 do ${id.inv}[${id.i}-1]=(${id.invSrc}[${id.i}]-${obfuscateNum(sboxBias)})%256 end`,
    `for ${id.i}=1,#${id.keyRaw} do ${id.keyTbl}[${id.i}]=(${id.keyRaw}[${id.i}]-${obfuscateNum(keyBias)})%256 end`,
    `for ${id.i}=1,64 do ${id.alphaMap}[${id.byteFn}(${id.alpha},${id.i})]=${id.i}-1 end`,
    `local ${id.shardOrder}={} for ${id.i}=1,${actualShards} do ${id.shardOrder}[${id.i}]=${id.shards}[${id.i}] end ${id.blob}=${id.concatFn}(${id.shardOrder}) ${id.state}=${st[1]}`,
    `elseif ${id.state}==${st[1]} then`,
    `local ${id.n}=${id.lenFn}(${id.blob}) local ${id.idx}=1 while ${id.idx}<=${id.n} do local ${id.b0}=${id.alphaMap}[${id.byteFn}(${id.blob},${id.idx})] or 0 local ${id.b1}=${id.alphaMap}[${id.byteFn}(${id.blob},${id.idx}+1)] or 0 local ${id.c2}=${id.byteFn}(${id.blob},${id.idx}+2) local ${id.c3}=${id.byteFn}(${id.blob},${id.idx}+3) local ${id.b2}=(${id.c2}~=61 and ${id.alphaMap}[${id.c2}]) or 0 local ${id.b3}=(${id.c3}~=61 and ${id.alphaMap}[${id.c3}]) or 0 local ${id.val}=${id.b0}*262144+${id.b1}*4096+${id.b2}*64+${id.b3} ${id.bytes}[#${id.bytes}+1]=((${id.val}-(${id.val}%65536))/65536)%256 if ${id.c2}~=61 then ${id.bytes}[#${id.bytes}+1]=((${id.val}-(${id.val}%256))/256)%256 end if ${id.c3}~=61 then ${id.bytes}[#${id.bytes}+1]=${id.val}%256 end ${id.idx}=${id.idx}+4 end ${id.state}=${st[2]}`,
    `elseif ${id.state}==${st[2]} then`,
    `local ${id.guard}=19790521 for ${id.i}=1,#${id.bytes} do ${id.guard}=(${id.guard}*131+${id.bytes}[${id.i}])%2147483647 end if ${id.guard}~=${checkSum} or #${id.bytes}~=${encrypted.length} then ${id.state}=${st[5]} return nil end ${id.state}=${st[3]}`,
    `elseif ${id.state}==${st[3]} then`,
    `local ${id.prev}=${obfuscateNum(initialPrev)} local ${id.ks}=${obfuscateNum(multiplier)} local ${id.keyLen}=${keyBytes.length} for ${id.i}=1,#${id.bytes} do local ${id.c1}=${id.bytes}[${id.i}] local ${id.v}=(${id.keyTbl}[((${id.i}-1)%${id.keyLen})+1]+(${id.i}*${id.ks})+${id.prev})%256 local ${id.ch}=${id.inv}[${id.bxor}(${id.c1},${id.v})] ${id.out}[#${id.out}+1]=${id.charFn}(${id.ch}) ${id.prev}=${id.c1} end ${id.state}=${st[4]}`,
    `elseif ${id.state}==${st[4]} then`,
    `local ${id.env}=${id.concatFn}(${id.out}) ${id.out}=nil ${id.bytes}=nil ${id.blob}=nil ${id.shards}=nil ${id.inv}=nil ${id.keyTbl}=nil local ${id.runner},${id.err}=(loadstring or load)(${id.env}) if not ${id.runner} then error(${id.err}) end ${id.state}=${st[5]} return ${id.runner}(...)`,
    'end',
    'end',
    'end)(...)',
  ].join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function protectedHtml(loadstring: string, endpointUrl: string, version: string): string {
  const safeLoadstring = escapeHtml(loadstring);
  const safeUrl = escapeHtml(endpointUrl);
  const safeVersion = escapeHtml(version);
  const jsonLoadstring = JSON.stringify(loadstring).replace(/</g, '\\u003c');
  const isHttps = /^https:\/\//i.test(endpointUrl);
  const logoUrl = 'https://naero.cyou/assets/aistudio/naero-logo-transparent_d60e3527.png?v=3';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex,nofollow"/><meta name="theme-color" content="#08090B"/><title>Naero · Protected Loader Endpoint</title><link rel="icon" type="image/png" href="${logoUrl}"/><style>*{box-sizing:border-box}html,body{margin:0;min-height:100vh;background:#08090B;color:#F2F1ED;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow-x:hidden}body{display:flex;align-items:center;justify-content:center;padding:24px;position:relative}.grid{position:fixed;inset:0;pointer-events:none;opacity:.22;background-image:linear-gradient(to right,rgba(242,241,237,.055) 1px,transparent 1px),linear-gradient(to bottom,rgba(242,241,237,.055) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(ellipse 74% 68% at 50% 50%,#000 14%,transparent 100%);mask-image:radial-gradient(ellipse 74% 68% at 50% 50%,#000 14%,transparent 100%)}.glow{position:fixed;right:-8%;top:50%;width:min(70vw,640px);height:min(70vw,640px);transform:translateY(-50%);border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(181,31,50,.2) 0%,rgba(128,28,43,.1) 36%,rgba(8,9,11,0) 72%);filter:blur(70px)}.layout{position:relative;z-index:2;width:min(100%,1020px);display:grid;grid-template-columns:minmax(0,1.18fr) minmax(240px,.82fr);align-items:center;gap:clamp(24px,5vw,68px)}.panel{position:relative;background:rgba(13,14,16,.94);border:1px solid #24262B;box-shadow:0 32px 90px rgba(0,0,0,.85);overflow:hidden}.c{position:absolute;width:11px;height:11px;pointer-events:none;z-index:4}.tl{top:0;left:0;border-top:1px solid #B51F32;border-left:1px solid #B51F32}.tr{top:0;right:0;border-top:1px solid #B51F32;border-right:1px solid #B51F32}.bl{bottom:0;left:0;border-bottom:1px solid #B51F32;border-left:1px solid #B51F32}.br{bottom:0;right:0;border-bottom:1px solid #B51F32;border-right:1px solid #B51F32}.scan{position:absolute;left:0;right:0;top:0;height:64px;pointer-events:none;background:linear-gradient(to bottom,rgba(181,31,50,0),rgba(181,31,50,.06) 76%,rgba(181,31,50,.32));animation:scan 5.4s linear infinite}@keyframes scan{0%{transform:translateY(-100%)}100%{transform:translateY(680%)}}.head{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 22px;border-bottom:1px solid #24262B;background:rgba(8,9,11,.75);font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase}.sq{display:inline-block;width:6px;height:6px;background:#B51F32;margin-right:10px}.body{position:relative;z-index:2;padding:26px 22px 22px}.k{display:block;font:10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.22em;text-transform:uppercase;color:#B51F32;margin-bottom:10px}h1{margin:0;font-size:clamp(20px,3vw,26px);line-height:1.24;letter-spacing:-.025em}p{margin:12px 0 0;font-size:14px;line-height:1.65;color:#92949A}.box{margin-top:20px;background:#141518;border:1px solid #24262B;padding:15px 16px}.bt{display:flex;justify-content:space-between;margin-bottom:9px;padding-bottom:7px;border-bottom:1px solid #24262B;font:9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;color:#666A73}code{display:block;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:#F2F1ED;word-break:break-all;user-select:all}.trk{margin-top:18px;height:2px;background:#1B1D21;overflow:hidden;position:relative}.bar{position:absolute;top:0;bottom:0;width:34%;background:linear-gradient(to right,transparent,#B51F32,transparent);animation:sw 2.1s ease-in-out infinite}@keyframes sw{0%{transform:translateX(-110%)}100%{transform:translateX(310%)}}.row{margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font:11px ui-monospace,SFMono-Regular,Menlo,monospace;color:#666A73}button{border:0;border-radius:0;height:40px;padding:0 22px;background:#F2F1ED;color:#08090B;font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;cursor:pointer;transition:transform .2s ease,background-color .2s ease,color .2s ease}button:hover{background:#D8D8D5;transform:translateY(-2px)}button.ok{background:#B51F32;color:#F2F1ED}.tel{position:relative;z-index:2;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px 22px;border-top:1px solid #24262B;background:rgba(8,9,11,.55);font:9px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase}.tel b{display:block;color:#666A73;font-weight:400;margin-bottom:3px}.tel span{color:#D8D8D5}.tel .a{color:#B51F32}.stage{display:flex;flex-direction:column;align-items:center;justify-content:center;perspective:800px}.rw{position:relative;width:min(70vw,280px);aspect-ratio:1;display:grid;place-items:center}.sweep{position:absolute;inset:4%;border-radius:50%;background:conic-gradient(from 0deg,transparent 0deg,transparent 290deg,rgba(181,31,50,.22) 354deg,rgba(181,31,50,.52) 360deg);-webkit-mask-image:radial-gradient(circle,transparent 16%,#000 100%);mask-image:radial-gradient(circle,transparent 16%,#000 100%);animation:sp 5.5s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}.lf{position:relative;width:48%;aspect-ratio:1;animation:bob 4.8s ease-in-out infinite}@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}.lf img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 12px 22px rgba(0,0,0,.78)) drop-shadow(0 0 16px rgba(181,31,50,.34))}.cap{margin-top:10px;font:9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.22em;text-transform:uppercase;color:#666A73}@media(max-width:800px){.layout{grid-template-columns:1fr;gap:18px;max-width:600px}.stage{order:-1}}@media(prefers-reduced-motion:reduce){.scan,.sweep,.lf,.bar{animation:none}}</style></head><body><div class="grid" aria-hidden="true"></div><div class="glow" aria-hidden="true"></div><div class="layout"><main class="panel"><span class="c tl"></span><span class="c tr"></span><span class="c bl"></span><span class="c br"></span><div class="scan"></div><div class="head"><span><span class="sq"></span>Naero // Protected Endpoint</span><span style="color:#666A73">v${safeVersion} · CIPHER</span></div><div class="body"><span class="k">ACCESS RESTRICTED · EXECUTOR CHANNEL</span><h1>Protected endpoint — this is intended for your executor only.</h1><p>Direct browser visits and automated fetches are blocked. Copy the loader line below into your Roblox executor.</p><div class="box"><div class="bt"><span style="color:#D8D8D5">LUAU LOADER</span><span>EXECUTOR ONLY</span></div><code id="l">${safeLoadstring}</code></div><div class="trk"><div class="bar"></div></div><div class="row"><span style="word-break:break-all">${safeUrl}</span><button id="c" type="button">Copy Loader</button></div></div><div class="tel"><div><b>Access</b><span class="a">Restricted</span></div><div><b>Protocol</b><span>${isHttps ? 'HTTPS' : 'HTTP'}</span></div><div style="text-align:right"><b>Channel</b><span>Executor Only</span></div></div></main><aside class="stage"><div class="rw"><svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#383B42" stroke-width=".5" stroke-opacity=".65"/><circle cx="50" cy="50" r="33" fill="none" stroke="#B51F32" stroke-width=".45" stroke-opacity=".32" stroke-dasharray="2 3"/><circle cx="50" cy="50" r="20" fill="none" stroke="#383B42" stroke-width=".45" stroke-opacity=".55"/></svg><div class="sweep"></div><div class="lf"><img src="${logoUrl}" alt="Naero official logo"/></div></div><div class="cap">Naero Cipher Core · Protected</div></aside></div><script>var b=document.getElementById('c');if(b){b.onclick=function(){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(${jsonLoadstring}).then(function(){b.textContent='Copied';b.className='ok';setTimeout(function(){b.textContent='Copy Loader';b.className=''},1800)})}}}</script></body></html>`;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const sha = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  const key = await crypto.subtle.importKey('raw', sha, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const headers = req.headers;

  const restHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Naero-Key, X-Naero-Executor',
      },
    });
  }

  let publishedCode = `-- Naero Unified Loader (Supabase Edge)
local HttpService = game:GetService("HttpService")
local Naero = {
    Name = "Naero",
    Version = "1.0.0",
    Endpoint = "https://naero.cyou/api/loader",
    Validator = "https://naero.cyou/api/keys/validate",
}

function Naero:ValidateKey(userKey)
    if type(userKey) ~= "string" then
        return false, "invalid_format"
    end
    userKey = userKey:match("^%s*(.-)%s*$")
    if #userKey < 8 then
        return false, "invalid_format"
    end
    local requestFn = request or http_request or (syn and syn.request)
    if not requestFn then
        return false, "unsupported_executor"
    end
    local ok, response = pcall(function()
        return requestFn({
            Url = self.Validator,
            Method = "POST",
            Headers = { ["Content-Type"] = "application/json" },
            Body = HttpService:JSONEncode({ key = userKey, loaderVersion = self.Version }),
        })
    end)
    if not ok or not response or response.StatusCode ~= 200 then
        return false, "validation_failed"
    end
    local decodedOk, decoded = pcall(function()
        return HttpService:JSONDecode(response.Body)
    end)
    if not decodedOk or type(decoded) ~= "table" then
        return false, "invalid_response"
    end
    return decoded.valid == true, decoded.status or (decoded.valid and "active" or "invalid")
end

return Naero
`;
  let version = '1.0.0';
  let checksum: string | null = null;
  let requireValidKey = false;
  let autoObfuscate = true;
  let publicEndpoint = req.url.split('?')[0];

  if (supabaseUrl && serviceKey) {
    try {
      const [verRes, setRes] = await Promise.all([
        fetch(`${supabaseUrl}/rest/v1/loader_versions?status=eq.published&order=published_at.desc&limit=1`, {
          headers: restHeaders,
        }),
        fetch(`${supabaseUrl}/rest/v1/loader_settings?id=eq.default&limit=1`, {
          headers: restHeaders,
        }),
      ]);
      if (verRes.ok) {
        const vers = (await verRes.json()) as Array<{ version?: string; code?: string; checksum?: string }>;
        if (vers[0]?.code) {
          publishedCode = vers[0].code;
          version = vers[0].version || version;
          checksum = vers[0].checksum || null;
        }
      }
      if (setRes.ok) {
        const sets = (await setRes.json()) as Array<{
          public_endpoint?: string;
          require_valid_key?: boolean;
          auto_obfuscate?: boolean;
        }>;
        if (sets[0]) {
          requireValidKey = Boolean(sets[0].require_valid_key);
          autoObfuscate = sets[0].auto_obfuscate !== false;
          if (sets[0].public_endpoint) publicEndpoint = sets[0].public_endpoint;
        }
      }
    } catch {
      // Fall back cleanly to embedded unified loader script
    }
  }

  const url = new URL(req.url);
  const endpointUrl = publicEndpoint || `${url.origin}${url.pathname}`;
  const loadstring = `loadstring(game:HttpGet("${endpointUrl}"))()`;

  const securityHeaders = {
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    Vary: 'User-Agent, Accept',
  };

  if (req.method === 'GET' && url.searchParams.get('format') === 'json') {
    return new Response(
      JSON.stringify({ url: endpointUrl, loadstring, version, checksum }),
      {
        status: 200,
        headers: {
          ...securityHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  if (req.method !== 'GET') {
    return new Response(
      JSON.stringify({ error: 'Protected endpoint — this is intended for your executor only.' }),
      {
        status: 403,
        headers: {
          ...securityHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          Pragma: 'no-cache',
        },
      }
    );
  }

  const accept = (headers.get('accept') || '').toLowerCase();
  const secFetchDest = (headers.get('sec-fetch-dest') || '').toLowerCase();
  const secFetchMode = (headers.get('sec-fetch-mode') || '').toLowerCase();
  const upgradeInsecure = headers.get('upgrade-insecure-requests') || '';
  const ua = (headers.get('user-agent') || '').trim();
  const uaLower = ua.toLowerCase();

  if (
    secFetchDest === 'document' ||
    upgradeInsecure === '1' ||
    (accept.includes('text/html') && !secFetchMode.includes('cors'))
  ) {
    return new Response(protectedHtml(loadstring, endpointUrl, version), {
      status: 403,
      headers: {
        ...securityHeaders,
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        Pragma: 'no-cache',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  const hasForbiddenFetchHeader = FORBIDDEN_FETCH_HEADERS.some((h) => Boolean(headers.get(h)));
  const hasExecUa = EXECUTOR_USER_AGENTS.some((t) => uaLower.includes(t));
  const hasExecHeader = EXECUTOR_HEADERS.some((h) => Boolean(headers.get(h)));
  const isBlockedTool = BLOCKED_TOOL_SIGNATURES.some((t) => uaLower.includes(t));

  if (hasForbiddenFetchHeader || !ua || isBlockedTool || (!hasExecUa && !hasExecHeader)) {
    return new Response(
      JSON.stringify({ error: 'Protected endpoint — this is intended for your executor only.' }),
      {
        status: 403,
        headers: {
          ...securityHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          Pragma: 'no-cache',
        },
      }
    );
  }

  let updateKey = '';

  if (requireValidKey) {
    const providedKey = (url.searchParams.get('key') || headers.get('x-naero-key') || '').trim().toUpperCase();
    updateKey = providedKey;
    if (!providedKey) {
      return new Response('-- Naero Loader: valid license key required\nreturn nil\n', {
        status: 401,
        headers: { ...securityHeaders, 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
      });
    }
    const secret = Deno.env.get('AUTH_SECRET') || Deno.env.get('FORTRESS_ENCRYPTION_KEY') || '';
    let keyOk = false;
    if (supabaseUrl && serviceKey) {
      if (secret) {
        const keyHash = await hmacSha256Hex(secret, `naero:key:${providedKey}`);
        const res = await fetch(
          `${supabaseUrl}/rest/v1/access_keys?key_hash=eq.${keyHash}&select=id,status,expires_at&limit=1`,
          { headers: restHeaders }
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<{ status: string; expires_at: string }>;
          const row = rows[0];
          if (
            row &&
            row.status !== 'revoked' &&
            row.status !== 'suspended' &&
            new Date(row.expires_at).getTime() > Date.now()
          ) {
            keyOk = true;
          }
        }
      }
      if (!keyOk) {
        const legRes = await fetch(
          `${supabaseUrl}/rest/v1/license_keys?key_value=eq.${encodeURIComponent(providedKey)}&select=status,expires_at&limit=1`,
          { headers: restHeaders }
        );
        if (legRes.ok) {
          const rows = (await legRes.json()) as Array<{ status: string; expires_at: string }>;
          const row = rows[0];
          if (row && row.status !== 'revoked' && new Date(row.expires_at).getTime() > Date.now()) {
            keyOk = true;
          }
        }
      }
    }
    if (!keyOk) {
      return new Response('-- Naero Loader: invalid or expired key\nreturn nil\n', {
        status: 403,
        headers: { ...securityHeaders, 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
      });
    }
  }

  // Live-update endpoints are polled by the bootstrap running inside existing Roblox sessions.
  if (url.searchParams.get('format') === 'version') {
    return new Response(JSON.stringify({ version, checksum }), {
      status: 200,
      headers: { ...securityHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, no-cache, must-revalidate, private' },
    });
  }

  if (url.searchParams.get('format') === 'update') {
    const updateCode = autoObfuscate ? obfuscateCipherExtreme(publishedCode, version) : publishedCode;
    return new Response(updateCode, {
      status: 200,
      headers: { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate, private', Pragma: 'no-cache', 'X-Naero-Version': version },
    });
  }

  if (supabaseUrl && serviceKey) {
    fetch(`${supabaseUrl}/rest/v1/analytics_events`, {
      method: 'POST',
      headers: restHeaders,
      body: JSON.stringify({
        event_type: 'loader_request_ok',
        status_code: 200,
        metadata_json: { format: 'lua', source: 'supabase_edge', version },
      }),
    }).catch(() => {});
  }

  const updateUrl = new URL(req.url);
  updateUrl.search = '';
  const updateBase = updateUrl.toString();
  const keySuffix = updateKey ? '&key=' + encodeURIComponent(updateKey) : '';
  const luaQuote = (value: string) => JSON.stringify(value);
  const liveBootstrap = [
    '-- Naero live loader bootstrap · published v' + version,
    'local __naeroHttp = game:GetService("HttpService")',
    'local __naeroEndpoint = ' + luaQuote(updateBase),
    'local __naeroVersion = ' + luaQuote(version),
    'local __naeroChecksum = ' + luaQuote(checksum || ''),
    'local __naeroKey = ' + luaQuote(keySuffix),
    'local function __naeroRun(__source)',
    '  local __fn, __err = (loadstring or load)(__source)',
    '  if not __fn then warn("[Naero] Update compile failed: " .. tostring(__err)); return false end',
    '  task.spawn(function() local __ok, __runErr = pcall(__fn); if not __ok then warn("[Naero] Loader runtime error: " .. tostring(__runErr)) end end)',
    '  return true',
    'end',
    '__naeroRun(' + luaQuote(publishedCode) + ')',
    'if not _G.__NAERO_LIVE_UPDATE_RUNNING then',
    '  _G.__NAERO_LIVE_UPDATE_RUNNING = true',
    '  task.spawn(function()',
    '    while task.wait(2) do',
    '      local __ok, __body = pcall(function() return game:HttpGet(__naeroEndpoint .. "?format=version" .. __naeroKey) end)',
    '      if __ok then',
    '        local __decodedOk, __data = pcall(function() return __naeroHttp:JSONDecode(__body) end)',
    '        if __decodedOk and __data and __data.version and (__data.version ~= __naeroVersion or (__data.checksum or '') ~= __naeroChecksum) then',
    '          local __updateOk, __update = pcall(function() return game:HttpGet(__naeroEndpoint .. "?format=update" .. __naeroKey) end)',
    '          if __updateOk and type(__update) == "string" and #__update > 0 then',
    '            if __naeroRun(__update) then __naeroVersion = __data.version; __naeroChecksum = __data.checksum or ''; print("[Naero] Live updated to v" .. __naeroVersion) end',
    '          end',
    '        end',
    '      end',
    '    end',
    '  end)',
    'end',
  ].join('\n');
  const deliveredLua = autoObfuscate ? obfuscateCipherExtreme(liveBootstrap, version) : liveBootstrap;
  return new Response(deliveredLua, {
    status: 200,
    headers: {
      ...securityHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      'X-Naero-Protected': autoObfuscate ? 'cipher-extreme' : 'raw',
    },
  });
});
