// Supabase Edge Function: Naero Full API Backend (Auth, Resend Email, Key System, Get Key, Pastebin, Notifications, Fortress Admin)
// Deploy with: supabase functions deploy api --no-verify-jwt
// Required Edge Secrets:
//   SUPABASE_URL (automatically provided by Supabase)
//   SUPABASE_SERVICE_ROLE_KEY (automatically provided by Supabase)
//   AUTH_SECRET
//   FORTRESS_ENCRYPTION_KEY
//   RESEND_API_KEY
//   EMAIL_FROM (e.g. "Naero <noreply@naero.cyou>")
//   FORTRESS_ADMIN_EMAIL
//   FORTRESS_ADMIN_PASSCODE (optional, for initial admin setup)
//   APP_URL (e.g. "https://naero.cyou")
//   TURNSTILE_SECRET_KEY (optional)
//   TURNSTILE_SITE_KEY (optional)
//   SUPPORT_INBOX_EMAIL (optional)

import { Buffer } from "node:buffer";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const APP_URL_ENV = (Deno.env.get("APP_URL") || "https://naero.cyou").replace(/\/+$/, "");
const RESEND_API_KEY = (Deno.env.get("RESEND_API_KEY") || "").trim();
const EMAIL_FROM = (Deno.env.get("EMAIL_FROM") || "Naero <onboarding@resend.dev>").trim();
const FORTRESS_ADMIN_EMAIL = (Deno.env.get("FORTRESS_ADMIN_EMAIL") || "").trim().toLowerCase();
const FORTRESS_ADMIN_PASSCODE = (Deno.env.get("FORTRESS_ADMIN_PASSCODE") || "").trim();
const SUPPORT_INBOX_EMAIL = (Deno.env.get("SUPPORT_INBOX_EMAIL") || FORTRESS_ADMIN_EMAIL || "").trim();
const TURNSTILE_SITE_KEY = (Deno.env.get("TURNSTILE_SITE_KEY") || "").trim();
const TURNSTILE_SECRET_KEY = (Deno.env.get("TURNSTILE_SECRET_KEY") || "").trim();

const SESSION_COOKIE_NAME = "naero_session";
const SESSION_PROVIDER_COOKIE_NAME = "naero_session_provider";
const VERIF_SESSION_COOKIE_NAME = "naero_verif_session";
const GUEST_COOKIE_NAME = "naero_guest_id";

const ALL_PROVIDERS = ["lootlabs", "linkvertise", "workink"] as const;
type ProviderId = (typeof ALL_PROVIDERS)[number];

const PROVIDER_META: Record<ProviderId, { id: ProviderId; label: string; badge: string; description: string }> = {
  lootlabs: {
    id: "lootlabs",
    label: "LootLabs",
    badge: "Fast",
    description: "Quick task-based verification link.",
  },
  linkvertise: {
    id: "linkvertise",
    label: "Linkvertise",
    badge: "Classic",
    description: "Standard step-by-step link verification.",
  },
  workink: {
    id: "workink",
    label: "Work.ink",
    badge: "Direct",
    description: "Streamlined browser verification link.",
  },
};

const GAME_CATALOG = [
  { id: "murder-mystery-2", slug: "murder-mystery-2", name: "Murder Mystery 2", category: "FPS & Combat", placeId: 142823291, routePath: "/api/murder-mystery-2", storageSlug: "loader-game-murder-mystery-2" },
  { id: "99-nights-in-the-forest", slug: "99-nights-in-the-forest", name: "99 Nights in the Forest", category: "Obby & Movement", placeId: 79546208627805, routePath: "/api/99-nights-in-the-forest", storageSlug: "loader-game-99-nights-in-the-forest" },
  { id: "brookhaven-rp", slug: "brookhaven-rp", name: "Brookhaven RP", category: "Roleplay", placeId: 4924922222, routePath: "/api/brookhaven-rp", storageSlug: "loader-game-brookhaven-rp" },
  { id: "fps-flick", slug: "fps-flick", name: "[FPS] Flick", category: "FPS & Combat", placeId: 136801880565837, routePath: "/api/fps-flick", storageSlug: "loader-game-fps-flick" },
  { id: "rochess", slug: "rochess", name: "RoChess!", category: "Strategy", placeId: 130878180532794, routePath: "/api/rochess", storageSlug: "loader-game-rochess" },
];

const TOOL_CATALOG = [
  { id: "naero-explorer", slug: "naero-dex", name: "Naero Explorer", description: "Instance Tree, Property Inspector, Script Viewer, Live Search.", routePath: "/api/naero-dex", storageSlug: "loader-tool-naero-explorer" },
  { id: "naero-spy", slug: "naero-spy", name: "Naero Spy", description: "RemoteEvent Monitor, RemoteFunction Logger, Argument Viewer, Copy Call Snippet.", routePath: "/api/tools/naero-spy", storageSlug: "loader-tool-naero-spy" },
];

const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "support", "root", "naero", "staff", "moderator", "mod",
  "system", "api", "auth", "help", "security", "official", "owner", "null",
  "undefined", "billing", "noreply", "mail", "dashboard", "login", "register", "signup",
]);

const DEFAULT_ALLOWED_DOMAINS = [
  "lootlabs.gg", "loot-link.com", "lootdest.org", "lootdest.info",
  "lootdest.net", "loot-links.com", "linkvertise.com", "work.ink", "workink.net", "naero.cyou",
];

// ── Crypto helpers (100% compatible with server.ts) ──────────────────────────
const EPHEMERAL_FALLBACK = randomBytes(32).toString("hex");

function getAuthSecret(): string {
  return (
    Deno.env.get("AUTH_SECRET")?.trim() ||
    Deno.env.get("BETTER_AUTH_SECRET")?.trim() ||
    Deno.env.get("FORTRESS_ENCRYPTION_KEY")?.trim() ||
    EPHEMERAL_FALLBACK
  );
}

function getEncryptionKeys(): Uint8Array[] {
  const vals = [
    Deno.env.get("FORTRESS_ENCRYPTION_KEY")?.trim(),
    Deno.env.get("AUTH_SECRET")?.trim(),
    Deno.env.get("BETTER_AUTH_SECRET")?.trim(),
  ].filter((v): v is string => Boolean(v));
  const unique = [...new Set(vals)];
  if (unique.length === 0) unique.push(EPHEMERAL_FALLBACK);
  return unique.map((v) => createHash("sha256").update(v).digest());
}

function getPrimaryEncKey(): Uint8Array {
  return getEncryptionKeys()[0];
}

function sealSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getPrimaryEncKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function unsealSecret(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const parts = sealed.split(".");
  if (parts.length !== 3) return null;
  const iv = Buffer.from(parts[0], "base64url");
  const tag = Buffer.from(parts[1], "base64url");
  const data = Buffer.from(parts[2], "base64url");
  for (const key of getEncryptionKeys()) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
      // try next key candidate
    }
  }
  return null;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmacSessionHash(rawToken: string): string {
  return createHmac("sha256", getAuthSecret()).update(rawToken).digest("hex");
}

function hmacOtpHash(email: string, code: string): string {
  return createHmac("sha256", getAuthSecret()).update(`${email.trim().toLowerCase()}:${code.trim()}`).digest("hex");
}

function hmacKeyHash(rawKey: string): string {
  return createHmac("sha256", getPrimaryEncKey()).update(`naero:key:${rawKey.trim().toUpperCase()}`).digest("hex");
}

function hmacTokenHash(rawToken: string): string {
  return createHmac("sha256", getPrimaryEncKey()).update(`naero:token:${rawToken.trim()}`).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    if (ba.length === 0 || ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function safeEqualText(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString("hex")}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash || !/^[0-9a-f]+$/i.test(hexHash) || hexHash.length % 2 !== 0) return false;
  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, expected.length, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function generateAccessKey(prefix = "NR"): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const seg = (n: number) => Array.from({ length: n }, () => alphabet[randomInt(0, alphabet.length)]).join("");
  const safePrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "NR";
  return `${safePrefix}-${seg(2)}-${seg(3)}-${seg(2)}`;
}

function maskAccessKey(rawKey: string): string {
  const clean = rawKey.trim().toUpperCase();
  const parts = clean.split("-");
  if (parts.length >= 4) {
    const seg1 = parts[1].length > 1 ? `${parts[1][0]}${"•".repeat(parts[1].length - 1)}` : "•";
    const mid = parts.slice(2, -1).map((s) => "•".repeat(Math.max(1, s.length))).join("-");
    const last = parts[parts.length - 1];
    const reveal = last.length >= 4 ? 2 : 1;
    const lastMasked = last.length > reveal ? `${"•".repeat(last.length - reveal)}${last.slice(-reveal)}` : "•";
    return `${parts[0]}-${seg1}-${mid}-${lastMasked}`;
  }
  return clean.length <= 8 ? `${clean.slice(0, 2)}••••` : `${clean.slice(0, 6)}••••${clean.slice(-4)}`;
}

function maskSecret(val: string): string {
  const c = val.trim();
  return c.length <= 8 ? "••••••••" : `${c.slice(0, 4)}••••••••${c.slice(-4)}`;
}

// ── Supabase PostgREST helper ────────────────────────────────────────────────
function restHeaders(extra?: Record<string, string>): HeadersInit {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "Content-Type": "application/json",
    ...(extra || {}),
  };
}

async function sbSelect<T = Record<string, unknown>>(
  table: string,
  query = ""
): Promise<T[]> {
  const url = `${SUPABASE_URL}/rest/v1/${table}${query ? (query.startsWith("?") ? query : `?${query}`) : ""}`;
  const res = await fetch(url, { headers: restHeaders() });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase SELECT ${table} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T[];
}

async function sbInsert<T = Record<string, unknown>>(
  table: string,
  payload: Record<string, unknown> | Array<Record<string, unknown>>,
  options?: { upsert?: boolean; onConflict?: string }
): Promise<T[]> {
  const qs = options?.onConflict ? `?on_conflict=${encodeURIComponent(options.onConflict)}` : "";
  const prefer = options?.upsert
    ? "return=representation,resolution=merge-duplicates"
    : "return=representation";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${qs}`, {
    method: "POST",
    headers: restHeaders({ Prefer: prefer }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase INSERT ${table} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T[];
}

async function sbUpdate<T = Record<string, unknown>>(
  table: string,
  query: string,
  payload: Record<string, unknown>
): Promise<T[]> {
  const url = `${SUPABASE_URL}/rest/v1/${table}${query.startsWith("?") ? query : `?${query}`}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders({ Prefer: "return=representation" }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase UPDATE ${table} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T[];
}

async function sbDelete(table: string, query: string): Promise<void> {
  const url = `${SUPABASE_URL}/rest/v1/${table}${query.startsWith("?") ? query : `?${query}`}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: restHeaders(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase DELETE ${table} failed (${res.status}): ${text}`);
  }
}

async function sbCount(table: string, query = ""): Promise<number> {
  const qs = query ? (query.startsWith("?") ? query : `?${query}`) : "?select=id";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${qs}`, {
    method: "HEAD",
    headers: restHeaders({ Prefer: "count=exact" }),
  });
  const range = res.headers.get("content-range") || "";
  const total = range.split("/")[1];
  const n = Number(total);
  return Number.isFinite(n) ? n : 0;
}

// ── Resend Email helpers ─────────────────────────────────────────────────────
function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEmailFrame(heading: string, preheader: string, bodyHtml: string, footerNote: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>${escapeHtml(heading)}</title></head><body style="margin:0;padding:0;background:#080808;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#080808;padding:40px 16px;"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#111;border:1px solid #262626;border-radius:14px;overflow:hidden;"><tr><td style="padding:28px 32px 20px;border-bottom:1px solid #1f1f1f;"><span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#fff;">NAERO</span></td></tr><tr><td style="padding:32px;"><h1 style="margin:0 0 12px;font-size:22px;font-weight:600;letter-spacing:-0.02em;color:#fff;">${escapeHtml(heading)}</h1>${bodyHtml}</td></tr><tr><td style="padding:20px 32px 28px;border-top:1px solid #1f1f1f;color:#71717a;font-size:12px;line-height:1.6;">${escapeHtml(footerNote)}</td></tr></table></td></tr></table></body></html>`;
}

async function sendResendEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<{ sent: boolean; provider: "resend" | "unconfigured"; messageId?: string; error?: string }> {
  if (!RESEND_API_KEY) {
    return { sent: false, provider: "unconfigured", error: "RESEND_API_KEY is not configured." };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
    if (!res.ok) {
      return { sent: false, provider: "resend", error: data.message || data.error || `Resend HTTP ${res.status}` };
    }
    return { sent: true, provider: "resend", messageId: data.id };
  } catch (err) {
    return { sent: false, provider: "resend", error: err instanceof Error ? err.message : "Email send failed" };
  }
}

async function sendOtpEmail(to: string, username: string, code: string) {
  return sendResendEmail({
    to,
    subject: `${code} is your Naero verification code`,
    html: renderEmailFrame(
      "Verify your Naero account",
      `Your 6-digit Naero verification code is ${code}`,
      `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#dbdbdb;">Hello ${escapeHtml(username)}, enter this 6-digit verification code to activate your Naero account. It expires in 10 minutes.</p><div style="margin:24px 0;padding:18px 24px;background:#151515;border:1px solid #262626;border-radius:10px;text-align:center;"><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:0.28em;color:#fff;">${escapeHtml(code)}</span></div><p style="margin:0;font-size:13px;line-height:1.6;color:#a1a1aa;">If you did not create a Naero account, you can safely ignore this email.</p>`,
      "Naero Security · Never share your verification code with anyone."
    ),
  });
}

async function sendResetEmail(to: string, username: string, resetUrl: string) {
  const safeUrl = /^https?:\/\//i.test(resetUrl) ? resetUrl : "#";
  return sendResendEmail({
    to,
    subject: "Reset your Naero password",
    html: renderEmailFrame(
      "Reset your Naero password",
      "Use this single-use link to reset your Naero password.",
      `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#dbdbdb;">Hello ${escapeHtml(username)}, click below to reset your Naero password. This link is single-use and expires in 15 minutes.</p><table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;"><tr><td style="border-radius:8px;background:#fff;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#080808;text-decoration:none;">Reset Password</a></td></tr></table><p style="margin:0;font-size:13px;line-height:1.6;color:#a1a1aa;">If you did not request a reset, you can safely ignore this message.</p>`,
      "Naero Security · Single-use password reset token."
    ),
  });
}

// ── HTTP / Cookie / Validation helpers ───────────────────────────────────────
function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.get("cookie") || "";
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildCookieHeader(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; SameSite=Lax; Secure`;
}

function json(body: unknown, status = 200, cookies: string[] = []): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(body), { status, headers });
}

function redirect(location: string, status = 302, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status, headers });
}

function getClientIp(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function getPublicOrigin(req: Request): string {
  const xfProto = req.headers.get("x-forwarded-proto") || "https";
  const xfHost = req.headers.get("x-forwarded-host");
  if (xfHost && /^[a-z0-9.:-]+$/i.test(xfHost)) {
    return `${xfProto === "http" ? "http" : "https"}://${xfHost}`;
  }
  return APP_URL_ENV;
}

function normalizePath(rawPath: string): string {
  let p = rawPath.replace(/^\/functions\/v1\/api(?=\/|$)/, "");
  if (!p) p = "/";
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

function validateEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim()) && raw.trim().length <= 254;
}

function validateUsername(raw: string): { valid: boolean; reason?: string } {
  const v = raw.trim();
  if (!v) return { valid: false, reason: "Username is required." };
  if (/\s/.test(v)) return { valid: false, reason: "Username cannot contain spaces." };
  if (v.length < 3 || v.length > 20) return { valid: false, reason: "Username must be 3 to 20 characters." };
  if (!/^[a-zA-Z0-9_]+$/.test(v)) return { valid: false, reason: "Only letters, numbers, and underscores are allowed." };
  if (RESERVED_USERNAMES.has(v.toLowerCase())) return { valid: false, reason: "This username is reserved." };
  return { valid: true };
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeProvider(raw?: string | null): ProviderId {
  const v = (raw || "").trim().toLowerCase();
  if (v === "linkvertise") return "linkvertise";
  if (v === "workink" || v === "work.ink") return "workink";
  return "lootlabs";
}

function sanitizeUser(row: Record<string, unknown>, isAdmin: boolean) {
  return {
    id: String(row.id),
    username: String(row.username),
    displayUsername: String(row.display_username || row.username),
    email: String(row.email),
    emailVerified: Boolean(row.email_verified),
    role: isAdmin ? "admin" : String(row.role || "member"),
    status: String(row.status || "active"),
    isAdmin,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

// ── Auth context ─────────────────────────────────────────────────────────────
interface AuthContext {
  user: Record<string, unknown> | null;
  isAdmin: boolean;
  sessionId: string | null;
  sessionTokenHash: string | null;
  provider: "email" | "discord";
}

async function resolveAuth(req: Request): Promise<AuthContext> {
  const cookies = parseCookies(req);
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const rawToken = cookies[SESSION_COOKIE_NAME] || bearer;
  const cookieProv = cookies[SESSION_PROVIDER_COOKIE_NAME] === "discord" ? "discord" : "email";
  if (!rawToken) return { user: null, isAdmin: false, sessionId: null, sessionTokenHash: null, provider: cookieProv };

  const tokenHash = hmacSessionHash(rawToken);
  const sessions = await sbSelect<Record<string, unknown>>(
    "sessions",
    `?token_hash=eq.${encodeURIComponent(tokenHash)}&limit=1`
  );
  const session = sessions[0];
  if (!session) return { user: null, isAdmin: false, sessionId: null, sessionTokenHash: null, provider: cookieProv };
  if (new Date(String(session.expires_at)).getTime() <= Date.now()) {
    await sbDelete("sessions", `?id=eq.${encodeURIComponent(String(session.id))}`).catch(() => {});
    return { user: null, isAdmin: false, sessionId: null, sessionTokenHash: null, provider: cookieProv };
  }

  const users = await sbSelect<Record<string, unknown>>(
    "users",
    `?id=eq.${encodeURIComponent(String(session.user_id))}&limit=1`
  );
  const user = users[0];
  if (!user || String(user.status) === "suspended" || String(user.status) === "banned") {
    return { user: null, isAdmin: false, sessionId: null, sessionTokenHash: null, provider: cookieProv };
  }

  const adminRoles = await sbSelect<Record<string, unknown>>(
    "admin_roles",
    `?user_id=eq.${encodeURIComponent(String(user.id))}&active=eq.true&limit=1`
  ).catch(() => []);
  const emailMatch = Boolean(FORTRESS_ADMIN_EMAIL && String(user.email).toLowerCase() === FORTRESS_ADMIN_EMAIL);
  const isAdmin = adminRoles.length > 0 || String(user.role) === "admin" || emailMatch;

  return {
    user,
    isAdmin,
    sessionId: String(session.id),
    sessionTokenHash: tokenHash,
    provider: cookieProv,
  };
}

async function createSessionForUser(userId: string, req: Request, ttlHours = 720): Promise<{ rawToken: string; cookie: string }> {
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hmacSessionHash(rawToken);
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();
  await sbInsert("sessions", {
    id,
    user_id: userId,
    token_hash: tokenHash,
    expires_at: expiresAt,
    ip_address: getClientIp(req),
    user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
  });
  return { rawToken, cookie: buildCookieHeader(SESSION_COOKIE_NAME, rawToken, ttlHours * 3600) };
}

async function logAudit(eventType: string, actor: AuthContext | null, targetType: string | null, targetId: string | null, result = "success", metadata: Record<string, unknown> = {}) {
  await sbInsert("audit_logs", {
    event_type: eventType,
    actor_type: actor?.isAdmin ? "admin" : actor?.user ? "user" : "system",
    actor_id: actor?.user ? String(actor.user.id) : null,
    actor_label: actor?.user ? String(actor.user.username) : "System",
    target_type: targetType,
    target_id: targetId,
    result,
    metadata_json: metadata,
  }).catch(() => {});
}

async function verifyTurnstile(token: string | undefined, remoteIp: string): Promise<boolean> {
  if (!TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;
  try {
    const form = new URLSearchParams();
    form.set("secret", TURNSTILE_SECRET_KEY);
    form.set("response", token);
    if (remoteIp && remoteIp !== "unknown") form.set("remoteip", remoteIp);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

async function getAppSettings(): Promise<Record<string, unknown>> {
  const rows = await sbSelect<Record<string, unknown>>("app_settings", "?id=eq.default&limit=1").catch(() => []);
  return rows[0] || {
    id: "default",
    app_name: "Naero",
    website_url: APP_URL_ENV,
    maintenance_mode: false,
    maintenance_message: "Naero is undergoing scheduled maintenance. Please check back shortly.",
    allow_registrations: true,
    require_email_verification: true,
    session_ttl_hours: 720,
    api_rate_limit_per_min: 60,
    loader_default_endpoint: `${APP_URL_ENV}/api/loader`,
  };
}

async function getSecret(integration: string, keyName: string): Promise<string | null> {
  const rows = await sbSelect<Record<string, unknown>>(
    "integration_secrets",
    `?integration=eq.${encodeURIComponent(integration)}&key_name=eq.${encodeURIComponent(keyName)}&limit=1`
  ).catch(() => []);
  if (!rows[0]?.encrypted_value) return null;
  return unsealSecret(String(rows[0].encrypted_value));
}

async function upsertSecret(integration: string, keyName: string, label: string, plaintext: string, adminId: string | null) {
  await sbInsert(
    "integration_secrets",
    {
      id: `${integration}:${keyName}`,
      integration,
      key_name: keyName,
      label,
      category: "config",
      encrypted_value: sealSecret(plaintext),
      masked_preview: maskSecret(plaintext),
      is_secret: false,
      updated_by_admin_id: adminId,
      updated_at: new Date().toISOString(),
    },
    { upsert: true, onConflict: "integration,key_name" }
  );
}

async function getKeyDefaults() {
  const raw = await getSecret("ui", "GET_KEY_LINK_CONFIG");
  if (!raw) {
    return {
      preferredProvider: "lootlabs" as ProviderId,
      preferredPlanId: "",
      preferredPlanSlug: "24h",
      preferredDurationHours: 24,
      autoStart: true,
      autoLaunch: false,
      buttonLabel: "Get Key",
      description: "Complete a quick verification to unlock your key.",
    };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      preferredProvider: normalizeProvider(String(parsed.preferredProvider || "lootlabs")),
      preferredPlanId: typeof parsed.preferredPlanId === "string" ? parsed.preferredPlanId : "",
      preferredPlanSlug: typeof parsed.preferredPlanSlug === "string" ? parsed.preferredPlanSlug : "24h",
      preferredDurationHours: Number(parsed.preferredDurationHours) || 24,
      autoStart: parsed.autoStart !== false,
      autoLaunch: Boolean(parsed.autoLaunch),
      buttonLabel: typeof parsed.buttonLabel === "string" && parsed.buttonLabel.trim() ? parsed.buttonLabel.trim() : "Get Key",
      description: typeof parsed.description === "string" && parsed.description.trim() ? parsed.description.trim() : "Complete a quick verification to unlock your key.",
    };
  } catch {
    return {
      preferredProvider: "lootlabs" as ProviderId,
      preferredPlanId: "",
      preferredPlanSlug: "24h",
      preferredDurationHours: 24,
      autoStart: true,
      autoLaunch: false,
      buttonLabel: "Get Key",
      description: "Complete a quick verification to unlock your key.",
    };
  }
}

async function getPlans(onlyEnabled = true) {
  const q = onlyEnabled ? "?enabled=eq.true&order=sort_order.asc" : "?order=sort_order.asc";
  const rows = await sbSelect<Record<string, unknown>>("access_plans", q).catch(() => []);
  return rows.map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    durationHours: Number(r.duration_hours),
    checkpointCount: Number(r.checkpoint_count),
    description: String(r.description || ""),
    enabled: Boolean(r.enabled),
    sortOrder: Number(r.sort_order || 1),
  }));
}

async function getProvidersSummary() {
  const [lootRows, provRows] = await Promise.all([
    sbSelect<Record<string, unknown>>("lootlabs_settings", "?id=eq.default&limit=1").catch(() => []),
    sbSelect<Record<string, unknown>>("monetization_provider_settings", "").catch(() => []),
  ]);
  const loot = lootRows[0] || null;
  const provMap = new Map<string, Record<string, unknown>>();
  for (const r of provRows) provMap.set(String(r.provider), r);

  return ALL_PROVIDERS.map((id) => {
    const meta = PROVIDER_META[id];
    const row = provMap.get(id);
    if (id === "lootlabs" && loot) {
      const links = Array.isArray(loot.checkpoint_links) ? loot.checkpoint_links : [];
      return {
        ...meta,
        enabled: Boolean(loot.enabled),
        configured: Boolean(loot.api_token_encrypted || links.length > 0),
        checkpointCount: links.length,
        dynamicReady: Boolean(loot.dynamic_link_enabled && loot.api_token_encrypted),
      };
    }
    const links = Array.isArray(row?.checkpoint_links) ? row.checkpoint_links : [];
    return {
      ...meta,
      enabled: Boolean(row?.enabled),
      configured: Boolean(row?.api_key_encrypted || row?.link_url || links.length > 0),
      checkpointCount: links.length,
      dynamicReady: Boolean(row?.api_key_encrypted),
    };
  });
}

async function getCheckpointTargetUrl(provider: ProviderId, index: number, fallbackUrl: string): Promise<string> {
  if (provider === "lootlabs") {
    const rows = await sbSelect<Record<string, unknown>>("lootlabs_settings", "?id=eq.default&limit=1").catch(() => []);
    const links = Array.isArray(rows[0]?.checkpoint_links) ? (rows[0].checkpoint_links as Array<{ url?: string; checkpointIndex?: number }>) : [];
    const match = links.find((l) => Number(l.checkpointIndex) === index) || links[index - 1] || links[0];
    if (match?.url && isSafeHttpUrl(match.url)) return match.url;
  } else {
    const rows = await sbSelect<Record<string, unknown>>(
      "monetization_provider_settings",
      `?provider=eq.${encodeURIComponent(provider)}&limit=1`
    ).catch(() => []);
    const links = Array.isArray(rows[0]?.checkpoint_links) ? (rows[0].checkpoint_links as Array<{ url?: string; checkpointIndex?: number }>) : [];
    const match = links.find((l) => Number(l.checkpointIndex) === index) || links[index - 1] || links[0];
    if (match?.url && isSafeHttpUrl(match.url)) return match.url;
    if (rows[0]?.link_url && isSafeHttpUrl(String(rows[0].link_url))) return String(rows[0].link_url);
  }
  return fallbackUrl;
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const text = await req.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function createVerificationSession(
  userId: string | null,
  plan: { id: string; slug: string; name: string; durationHours: number; checkpointCount: number },
  provider: ProviderId,
  req: Request
): Promise<{ session: Record<string, unknown>; checkpoints: Array<Record<string, unknown>>; rawToken: string; cookie: string }> {
  const sessionId = randomUUID();
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hmacTokenHash(rawToken);
  const expiresAt = new Date(Date.now() + 45 * 60_000).toISOString();
  const origin = getPublicOrigin(req);

  const [session] = await sbInsert<Record<string, unknown>>("verification_sessions", {
    id: sessionId,
    session_token_hash: tokenHash,
    user_id: userId,
    plan_id: plan.id,
    plan_name: plan.name,
    duration_hours: plan.durationHours,
    required_checkpoints: plan.checkpointCount,
    completed_checkpoints: 0,
    provider,
    status: "active",
    ip_address: getClientIp(req),
    user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
    expires_at: expiresAt,
  });

  const checkpointsToInsert = await Promise.all(
    Array.from({ length: Math.max(1, plan.checkpointCount) }, async (_, i) => {
      const idx = i + 1;
      const targetUrl = await getCheckpointTargetUrl(provider, idx, `${origin}/get-access`);
      return {
        id: randomUUID(),
        session_id: sessionId,
        checkpoint_index: idx,
        title: `Checkpoint ${idx}`,
        target_url: targetUrl,
        click_token: randomBytes(18).toString("base64url"),
        status: idx === 1 ? "ready" : "locked",
      };
    })
  );
  const checkpoints = await sbInsert<Record<string, unknown>>("verification_checkpoints", checkpointsToInsert);

  return {
    session,
    checkpoints,
    rawToken,
    cookie: buildCookieHeader(VERIF_SESSION_COOKIE_NAME, rawToken, 45 * 60),
  };
}

function serializeSessionResponse(session: Record<string, unknown>, checkpoints: Array<Record<string, unknown>>) {
  const startedMs = new Date(String(session.started_at || Date.now())).getTime();
  const expiresMs = new Date(String(session.expires_at || Date.now())).getTime();
  const now = Date.now();
  return {
    id: String(session.id),
    planId: String(session.plan_id),
    planName: String(session.plan_name),
    durationHours: Number(session.duration_hours),
    provider: normalizeProvider(String(session.provider || "lootlabs")),
    status: String(session.status),
    completedCheckpoints: Number(session.completed_checkpoints || 0),
    requiredCheckpoints: Number(session.required_checkpoints || 1),
    elapsedSeconds: Math.max(0, Math.floor((now - startedMs) / 1000)),
    remainingSeconds: Math.max(0, Math.floor((expiresMs - now) / 1000)),
    startedAt: String(session.started_at),
    completedAt: session.completed_at ? String(session.completed_at) : null,
    claimedAt: session.claimed_at ? String(session.claimed_at) : null,
    expiresAt: String(session.expires_at),
    checkpoints: checkpoints
      .slice()
      .sort((a, b) => Number(a.checkpoint_index) - Number(b.checkpoint_index))
      .map((cp) => ({
        id: String(cp.id),
        index: Number(cp.checkpoint_index),
        title: String(cp.title),
        status: String(cp.status),
        targetUrl: String(cp.target_url),
        startedAt: cp.started_at ? String(cp.started_at) : null,
        completedAt: cp.completed_at ? String(cp.completed_at) : null,
      })),
  };
}

// ── Main Router ──────────────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const method = req.method.toUpperCase();
  const path = normalizePath(url.pathname);

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": req.headers.get("origin") || "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
        "Access-Control-Allow-Credentials": "true",
      },
    });
  }

  try {
    // ── Health & Public Config ───────────────────────────────────────────────
    if (method === "GET" && (path === "/health" || path === "/healthz" || path === "/api/health")) {
      return json({ ok: true, runtime: "supabase-edge", timestamp: new Date().toISOString() });
    }

    if (method === "GET" && path === "/api/app/config") {
      const [settings, toggleStyle] = await Promise.all([
        getAppSettings(),
        getSecret("ui", "TOGGLE_STYLE"),
      ]);
      const validStyle = ["minimal", "glass", "neon_crimson", "mechanical", "magnetic"].includes(toggleStyle || "")
        ? toggleStyle
        : "mechanical";
      return json({
        appName: String(settings.app_name || "Naero"),
        websiteUrl: String(settings.website_url || APP_URL_ENV),
        maintenanceMode: Boolean(settings.maintenance_mode),
        maintenanceMessage: String(settings.maintenance_message || ""),
        allowRegistrations: settings.allow_registrations !== false,
        requireEmailVerification: settings.require_email_verification !== false,
        toggleStyle: validStyle,
        turnstile: {
          enabled: Boolean(TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY),
          siteKey: TURNSTILE_SITE_KEY || null,
        },
      });
    }

    if (method === "GET" && path === "/api/security/browser-check") {
      return json({ ok: true, passed: true, enabled: Boolean(TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY) });
    }

    if (method === "GET" && path === "/api/status") {
      const [settings, loaders] = await Promise.all([
        getAppSettings(),
        sbSelect<Record<string, unknown>>("loader_versions", "?status=eq.published&order=published_at.desc&limit=1").catch(() => []),
      ]);
      const maint = Boolean(settings.maintenance_mode);
      return json({
        ok: true,
        checkedAt: new Date().toISOString(),
        uptimeSeconds: 0,
        maintenanceMode: maint,
        services: {
          api: { status: maint ? "degraded" : "operational", detail: maint ? "Maintenance mode enabled" : "Supabase Edge API active" },
          database: { status: "operational", latencyMs: 0, detail: "Supabase PostgreSQL connected" },
          loader: { status: maint ? "degraded" : "operational", version: String(loaders[0]?.version || "1.0.0"), detail: "Edge loader active" },
          keySystem: { status: maint ? "degraded" : "operational", detail: "Verification & key redemption ready" },
          discordBot: { status: "offline", uptimeSeconds: 0, detail: "Not hosted on Edge Functions" },
        },
      });
    }

    if (method === "GET" && path === "/api/games") {
      const origin = getPublicOrigin(req);
      const games = GAME_CATALOG.map((g) => ({
        ...g,
        url: `${origin}${g.routePath}`,
        loadstring: `loadstring(game:HttpGet("${origin}${g.routePath}"))()`,
        enabled: true,
        isProtected: true,
        isObfuscated: true,
        hitCount: 0,
        hasCustomScript: false,
      }));
      return json({ games });
    }

    if (method === "GET" && path === "/api/tools") {
      const origin = getPublicOrigin(req);
      const tools = TOOL_CATALOG.map((t) => ({
        ...t,
        url: `${origin}${t.routePath}`,
        loadstring: `loadstring(game:HttpGet("${origin}${t.routePath}"))()`,
        enabled: true,
        isProtected: true,
        isObfuscated: true,
        hitCount: 0,
        hasCustomScript: false,
      }));
      return json({ directory: "/api/tools", tools });
    }

    if (method === "GET" && path === "/api/roblox/games") {
      return json({ games: [] });
    }

    // ── Auth Routes ──────────────────────────────────────────────────────────
    if (method === "GET" && path === "/api/auth/check-username") {
      const raw = (url.searchParams.get("username") || "").trim();
      const check = validateUsername(raw);
      if (!check.valid) return json({ available: false, reason: check.reason });
      const rows = await sbSelect("users", `?username=ilike.${encodeURIComponent(raw)}&select=id&limit=1`).catch(() => []);
      return json({ available: rows.length === 0, reason: rows.length > 0 ? "Username is already taken." : undefined });
    }

    if (method === "GET" && path === "/api/auth/session") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ user: null });
      return json({ user: { ...sanitizeUser(auth.user, auth.isAdmin), lastAuthProvider: auth.provider } });
    }

    if (method === "GET" && path === "/api/auth/admin-setup") {
      const count = await sbCount("admin_roles", "?active=eq.true").catch(() => 0);
      return json({ required: count === 0 && Boolean(FORTRESS_ADMIN_PASSCODE), configured: Boolean(FORTRESS_ADMIN_EMAIL) });
    }

    if (method === "POST" && path === "/api/auth/register") {
      const body = await readJsonBody(req);
      const turnstileOk = await verifyTurnstile(typeof body.turnstileToken === "string" ? body.turnstileToken : undefined, getClientIp(req));
      if (!turnstileOk) return json({ error: "Verification check failed. Please try again." }, 400);

      const settings = await getAppSettings();
      if (settings.allow_registrations === false) {
        return json({ error: "Registrations are currently paused." }, 403);
      }

      const username = String(body.username || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const uCheck = validateUsername(username);
      if (!uCheck.valid) return json({ error: uCheck.reason }, 400);
      if (!validateEmail(email)) return json({ error: "Enter a valid email address." }, 400);
      if (password.length < 8) return json({ error: "Password must be at least 8 characters." }, 400);

      const [existingEmail, existingUser] = await Promise.all([
        sbSelect("users", `?email=eq.${encodeURIComponent(email)}&select=id&limit=1`),
        sbSelect("users", `?username=ilike.${encodeURIComponent(username)}&select=id&limit=1`),
      ]);
      if (existingEmail.length > 0) return json({ error: "An account with this email already exists." }, 409);
      if (existingUser.length > 0) return json({ error: "This username is already taken." }, 409);

      const passwordHash = await hashPassword(password);
      const userId = randomUUID();
      const isAdminEmail = Boolean(FORTRESS_ADMIN_EMAIL && email === FORTRESS_ADMIN_EMAIL);
      const requireOtp = settings.require_email_verification !== false && Boolean(RESEND_API_KEY);

      const [created] = await sbInsert<Record<string, unknown>>("users", {
        id: userId,
        username: username.toLowerCase(),
        display_username: username,
        email,
        email_verified: !requireOtp,
        password_hash: passwordHash,
        role: isAdminEmail ? "admin" : "member",
        status: "active",
      });

      if (isAdminEmail) {
        await sbInsert("admin_roles", {
          id: randomUUID(),
          user_id: userId,
          role: "super_admin",
          permissions: ["*"],
          active: true,
        }).catch(() => {});
      }

      if (requireOtp) {
        const code = String(randomInt(100000, 1000000));
        await sbInsert("otp_codes", {
          email,
          code_hash: hmacOtpHash(email, code),
          purpose: "email_verification",
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        });
        const mail = await sendOtpEmail(email, username, code);
        if (!mail.sent) {
          return json({ error: mail.error || "Unable to send verification email." }, 502);
        }
        return json({ requiresVerification: true, email, message: "Verification code sent to your email." }, 201);
      }

      const sess = await createSessionForUser(userId, req, Number(settings.session_ttl_hours) || 720);
      return json(
        { user: { ...sanitizeUser(created, isAdminEmail), lastAuthProvider: "email" } },
        201,
        [sess.cookie, buildCookieHeader(SESSION_PROVIDER_COOKIE_NAME, "email", 720 * 3600)]
      );
    }

    if (method === "POST" && path === "/api/auth/verify-otp") {
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const code = String(body.code || "").trim();
      if (!validateEmail(email) || !/^\d{6}$/.test(code)) {
        return json({ error: "Enter a valid email and 6-digit code." }, 400);
      }
      const rows = await sbSelect<Record<string, unknown>>(
        "otp_codes",
        `?email=eq.${encodeURIComponent(email)}&purpose=eq.email_verification&used=eq.false&order=id.desc&limit=1`
      );
      const otp = rows[0];
      if (!otp || new Date(String(otp.expires_at)).getTime() <= Date.now()) {
        return json({ error: "Verification code expired. Request a new code." }, 400);
      }
      if (Number(otp.attempts) >= Number(otp.max_attempts || 5)) {
        return json({ error: "Too many invalid attempts. Request a new code." }, 429);
      }
      if (!safeEqualHex(String(otp.code_hash), hmacOtpHash(email, code))) {
        await sbUpdate("otp_codes", `?id=eq.${otp.id}`, { attempts: Number(otp.attempts || 0) + 1 });
        return json({ error: "Invalid verification code." }, 400);
      }
      await sbUpdate("otp_codes", `?id=eq.${otp.id}`, { used: true });
      const [user] = await sbUpdate<Record<string, unknown>>(
        "users",
        `?email=eq.${encodeURIComponent(email)}`,
        { email_verified: true, updated_at: new Date().toISOString() }
      );
      if (!user) return json({ error: "Account not found." }, 404);
      const isAdmin = String(user.role) === "admin" || (Boolean(FORTRESS_ADMIN_EMAIL) && email === FORTRESS_ADMIN_EMAIL);
      const sess = await createSessionForUser(String(user.id), req);
      return json(
        { user: { ...sanitizeUser(user, isAdmin), lastAuthProvider: "email" } },
        200,
        [sess.cookie, buildCookieHeader(SESSION_PROVIDER_COOKIE_NAME, "email", 720 * 3600)]
      );
    }

    if (method === "POST" && path === "/api/auth/resend-otp") {
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (!validateEmail(email)) return json({ error: "Enter a valid email address." }, 400);
      const users = await sbSelect<Record<string, unknown>>("users", `?email=eq.${encodeURIComponent(email)}&limit=1`);
      if (users[0] && !users[0].email_verified) {
        const code = String(randomInt(100000, 1000000));
        await sbInsert("otp_codes", {
          email,
          code_hash: hmacOtpHash(email, code),
          purpose: "email_verification",
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        });
        await sendOtpEmail(email, String(users[0].display_username || users[0].username), code);
      }
      return json({ ok: true, message: "If an unverified account exists, a new code has been sent." });
    }

    if (method === "POST" && path === "/api/auth/login") {
      const body = await readJsonBody(req);
      const turnstileOk = await verifyTurnstile(typeof body.turnstileToken === "string" ? body.turnstileToken : undefined, getClientIp(req));
      if (!turnstileOk) return json({ error: "Verification check failed. Please try again." }, 400);

      const identifier = String(body.identifier || body.email || body.username || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!identifier || !password) return json({ error: "Email/username and password are required." }, 400);

      const query = identifier.includes("@")
        ? `?email=eq.${encodeURIComponent(identifier)}&limit=1`
        : `?username=ilike.${encodeURIComponent(identifier)}&limit=1`;
      const users = await sbSelect<Record<string, unknown>>("users", query);
      const user = users[0];
      if (!user || !(await verifyPassword(password, String(user.password_hash || "")))) {
        return json({ error: "Invalid credentials." }, 401);
      }
      if (String(user.status) === "suspended" || String(user.status) === "banned") {
        return json({ error: "This account is suspended." }, 403);
      }
      const settings = await getAppSettings();
      if (settings.require_email_verification !== false && !user.email_verified && RESEND_API_KEY) {
        return json({ error: "Please verify your email before signing in.", requiresVerification: true, email: String(user.email) }, 403);
      }

      const adminRoles = await sbSelect("admin_roles", `?user_id=eq.${encodeURIComponent(String(user.id))}&active=eq.true&limit=1`).catch(() => []);
      const isAdmin = adminRoles.length > 0 || String(user.role) === "admin" || (Boolean(FORTRESS_ADMIN_EMAIL) && String(user.email).toLowerCase() === FORTRESS_ADMIN_EMAIL);
      await sbUpdate("users", `?id=eq.${encodeURIComponent(String(user.id))}`, { last_active_at: new Date().toISOString() }).catch(() => {});
      const sess = await createSessionForUser(String(user.id), req, Number(settings.session_ttl_hours) || 720);
      return json(
        { user: { ...sanitizeUser(user, isAdmin), lastAuthProvider: "email" } },
        200,
        [sess.cookie, buildCookieHeader(SESSION_PROVIDER_COOKIE_NAME, "email", 720 * 3600)]
      );
    }

    if (method === "POST" && path === "/api/auth/logout") {
      const auth = await resolveAuth(req);
      if (auth.sessionId) {
        await sbDelete("sessions", `?id=eq.${encodeURIComponent(auth.sessionId)}`).catch(() => {});
      }
      return json({ ok: true }, 200, [
        buildCookieHeader(SESSION_COOKIE_NAME, "", 0),
        buildCookieHeader(SESSION_PROVIDER_COOKIE_NAME, "", 0),
      ]);
    }

    if (method === "POST" && path === "/api/auth/logout-all") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      await sbDelete("sessions", `?user_id=eq.${encodeURIComponent(String(auth.user.id))}`).catch(() => {});
      return json({ ok: true }, 200, [buildCookieHeader(SESSION_COOKIE_NAME, "", 0)]);
    }

    if (method === "POST" && path === "/api/auth/forgot-password") {
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      if (validateEmail(email)) {
        const users = await sbSelect<Record<string, unknown>>("users", `?email=eq.${encodeURIComponent(email)}&limit=1`);
        if (users[0]) {
          const rawToken = randomBytes(32).toString("base64url");
          await sbInsert("password_resets", {
            user_id: String(users[0].id),
            token_hash: sha256Hex(rawToken),
            expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
          });
          const resetUrl = `${getPublicOrigin(req)}/reset-password?token=${encodeURIComponent(rawToken)}`;
          await sendResetEmail(email, String(users[0].display_username || users[0].username), resetUrl);
        }
      }
      return json({ ok: true, message: "If that email is registered, a reset link has been sent." });
    }

    if (method === "POST" && path === "/api/auth/reset-password") {
      const body = await readJsonBody(req);
      const token = String(body.token || "").trim();
      const newPassword = String(body.password || "");
      if (!token || newPassword.length < 8) {
        return json({ error: "Valid reset token and password (min 8 chars) required." }, 400);
      }
      const rows = await sbSelect<Record<string, unknown>>(
        "password_resets",
        `?token_hash=eq.${encodeURIComponent(sha256Hex(token))}&used=eq.false&limit=1`
      );
      const reset = rows[0];
      if (!reset || new Date(String(reset.expires_at)).getTime() <= Date.now()) {
        return json({ error: "Reset link is invalid or expired." }, 400);
      }
      await sbUpdate("password_resets", `?id=eq.${reset.id}`, { used: true });
      await sbUpdate("users", `?id=eq.${encodeURIComponent(String(reset.user_id))}`, {
        password_hash: await hashPassword(newPassword),
        updated_at: new Date().toISOString(),
      });
      await sbDelete("sessions", `?user_id=eq.${encodeURIComponent(String(reset.user_id))}`).catch(() => {});
      return json({ ok: true, message: "Password updated. You can now sign in." });
    }

    if (method === "POST" && path === "/api/auth/admin-setup") {
      if (!FORTRESS_ADMIN_PASSCODE) return json({ error: "Admin setup passcode is not configured." }, 403);
      const body = await readJsonBody(req);
      const passcode = String(body.passcode || "").trim();
      if (!passcode || !safeEqualText(passcode, FORTRESS_ADMIN_PASSCODE)) {
        return json({ error: "Invalid setup passcode." }, 403);
      }
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Sign in first to elevate your account." }, 401);
      await sbInsert("admin_roles", {
        id: randomUUID(),
        user_id: String(auth.user.id),
        role: "super_admin",
        permissions: ["*"],
        active: true,
      }, { upsert: true, onConflict: "user_id" });
      await sbUpdate("users", `?id=eq.${encodeURIComponent(String(auth.user.id))}`, { role: "admin" });
      return json({ ok: true, user: { ...sanitizeUser(auth.user, true), lastAuthProvider: auth.provider } });
    }

    // ── Account Dashboard ────────────────────────────────────────────────────
    if (method === "GET" && path === "/api/account/dashboard") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const uid = String(auth.user.id);
      const [keys, sessions] = await Promise.all([
        sbSelect<Record<string, unknown>>("license_keys", `?user_id=eq.${encodeURIComponent(uid)}&order=created_at.desc`).catch(() => []),
        sbSelect<Record<string, unknown>>("verification_sessions", `?user_id=eq.${encodeURIComponent(uid)}&order=started_at.desc&limit=15`).catch(() => []),
      ]);
      return json({
        user: { ...sanitizeUser(auth.user, auth.isAdmin), lastAuthProvider: auth.provider },
        keys: keys.map((k) => ({
          id: String(k.id),
          keyValue: String(k.key_value),
          tier: String(k.tier || "Standard"),
          status: String(k.status || "active"),
          hwidBound: Boolean(k.hwid_bound),
          expiresAt: String(k.expires_at),
          createdAt: String(k.created_at),
        })),
        discordKeys: [],
        discordProfile: null,
        verificationHistory: sessions.map((s) => ({
          id: String(s.id),
          planName: String(s.plan_name),
          durationHours: Number(s.duration_hours),
          status: String(s.status),
          completedCheckpoints: Number(s.completed_checkpoints || 0),
          requiredCheckpoints: Number(s.required_checkpoints || 1),
          startedAt: String(s.started_at),
          completedAt: s.completed_at ? String(s.completed_at) : null,
          claimedAt: s.claimed_at ? String(s.claimed_at) : null,
          expiresAt: String(s.expires_at),
        })),
        hwidRequests: [],
        profileCustomization: {},
      });
    }

    // ── Access Plans, Get Key & Verification Sessions ────────────────────────
    if (method === "GET" && path === "/api/access/plans") {
      const [plans, providers, auth] = await Promise.all([
        getPlans(true),
        getProvidersSummary(),
        resolveAuth(req),
      ]);
      const cookies = parseCookies(req);
      const rawVerif = cookies[VERIF_SESSION_COOKIE_NAME];
      let activeSession = null;
      if (rawVerif && auth.user) {
        const rows = await sbSelect<Record<string, unknown>>(
          "verification_sessions",
          `?session_token_hash=eq.${encodeURIComponent(hmacTokenHash(rawVerif))}&limit=1`
        ).catch(() => []);
        const s = rows[0];
        if (s && (!s.user_id || s.user_id === auth.user.id) && (s.status === "active" || s.status === "completed")) {
          const startedMs = new Date(String(s.started_at)).getTime();
          const expiresMs = new Date(String(s.expires_at)).getTime();
          activeSession = {
            id: String(s.id),
            planId: String(s.plan_id),
            planName: String(s.plan_name),
            provider: normalizeProvider(String(s.provider)),
            status: String(s.status),
            completedCheckpoints: Number(s.completed_checkpoints || 0),
            requiredCheckpoints: Number(s.required_checkpoints || 1),
            elapsedSeconds: Math.max(0, Math.floor((Date.now() - startedMs) / 1000)),
            remainingSeconds: Math.max(0, Math.floor((expiresMs - Date.now()) / 1000)),
          };
        }
      }
      return json({
        plans,
        providers,
        lootlabsEnabled: providers.some((p) => p.enabled),
        activeSession,
        requiresAuth: !auth.user,
      });
    }

    if (method === "GET" && path === "/api/access/get-key-defaults") {
      return json({ defaults: await getKeyDefaults() });
    }

    if (method === "GET" && path === "/api/get-key") {
      const [plans, providers, saved, auth] = await Promise.all([
        getPlans(true),
        getProvidersSummary(),
        getKeyDefaults(),
        resolveAuth(req),
      ]);
      const enabledProviders = providers.filter((p) => p.enabled);
      const rawProv = (url.searchParams.get("provider") || "").trim().toLowerCase();
      const chosenProvider: ProviderId =
        rawProv === "lootlabs" || rawProv === "linkvertise" || rawProv === "workink" || rawProv === "work.ink"
          ? normalizeProvider(rawProv)
          : saved.preferredProvider || enabledProviders[0]?.id || "lootlabs";

      const rawPlan = (url.searchParams.get("plan") || "").trim().toLowerCase();
      const rawDur = Number(url.searchParams.get("duration"));
      const targetPlan =
        (rawPlan ? plans.find((p) => p.id.toLowerCase() === rawPlan || p.slug.toLowerCase() === rawPlan) : null) ||
        (Number.isFinite(rawDur) && rawDur > 0 ? plans.find((p) => p.durationHours === Math.round(rawDur)) : null) ||
        (saved.preferredPlanId ? plans.find((p) => p.id === saved.preferredPlanId) : null) ||
        (saved.preferredPlanSlug ? plans.find((p) => p.slug.toLowerCase() === saved.preferredPlanSlug.toLowerCase()) : null) ||
        plans[0] ||
        null;

      const autoParam = (url.searchParams.get("auto") || "").toLowerCase();
      const autoStart = autoParam === "0" || autoParam === "false" ? false : autoParam === "1" || autoParam === "true" ? true : saved.autoStart;
      const launchParam = (url.searchParams.get("launch") || "").toLowerCase();
      const autoLaunch = launchParam === "0" || launchParam === "false" ? false : launchParam === "1" || launchParam === "true" ? true : saved.autoLaunch;

      const params = new URLSearchParams({ provider: chosenProvider });
      if (targetPlan) params.set("plan", targetPlan.slug);
      params.set("auto", autoStart ? "1" : "0");
      if (autoLaunch) params.set("launch", "1");
      const origin = getPublicOrigin(req);
      const keySystemUrl = `${origin}/get-access?${params.toString()}`;
      const directUrl = `${origin}/api/get-key?${params.toString()}`;

      if (url.searchParams.get("format") === "json") {
        return json({
          provider: chosenProvider,
          planId: targetPlan?.id || null,
          planSlug: targetPlan?.slug || null,
          durationHours: targetPlan?.durationHours || null,
          autoStart,
          autoLaunch,
          directUrl,
          keySystemUrl,
        });
      }

      if (!auth.user || !targetPlan || !autoStart) {
        return redirect(keySystemUrl);
      }

      const created = await createVerificationSession(String(auth.user.id), targetPlan, chosenProvider, req);
      const firstUrl = String(created.checkpoints[0]?.target_url || "");
      if (autoLaunch && isSafeHttpUrl(firstUrl)) {
        return redirect(firstUrl, 302, [created.cookie]);
      }
      return redirect(keySystemUrl, 302, [created.cookie]);
    }

    if (method === "POST" && path === "/api/access/sessions") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Please sign in first." }, 401);
      const body = await readJsonBody(req);
      const planId = String(body.planId || "").trim();
      const plans = await getPlans(true);
      const plan = plans.find((p) => p.id === planId || p.slug === planId);
      if (!plan) return json({ error: "Selected plan not found." }, 400);
      const provider = normalizeProvider(typeof body.provider === "string" ? body.provider : "lootlabs");
      const created = await createVerificationSession(String(auth.user.id), plan, provider, req);
      return json({ session: serializeSessionResponse(created.session, created.checkpoints) }, 201, [created.cookie]);
    }

    if (method === "GET" && path === "/api/access/sessions/current") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ session: null });
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIF_SESSION_COOKIE_NAME];
      if (!rawToken) return json({ session: null });
      const rows = await sbSelect<Record<string, unknown>>(
        "verification_sessions",
        `?session_token_hash=eq.${encodeURIComponent(hmacTokenHash(rawToken))}&limit=1`
      );
      const s = rows[0];
      if (!s || (s.user_id && s.user_id !== auth.user.id)) return json({ session: null });
      const checkpoints = await sbSelect<Record<string, unknown>>(
        "verification_checkpoints",
        `?session_id=eq.${encodeURIComponent(String(s.id))}&order=checkpoint_index.asc`
      );
      return json({ session: serializeSessionResponse(s, checkpoints) });
    }

    const cpStartMatch = path.match(/^\/api\/access\/sessions\/checkpoints\/(\d+)\/start$/);
    if (method === "POST" && cpStartMatch) {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const idx = Number(cpStartMatch[1]);
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIF_SESSION_COOKIE_NAME];
      if (!rawToken) return json({ error: "No active verification session." }, 404);
      const rows = await sbSelect<Record<string, unknown>>(
        "verification_sessions",
        `?session_token_hash=eq.${encodeURIComponent(hmacTokenHash(rawToken))}&limit=1`
      );
      const s = rows[0];
      if (!s || (s.user_id && s.user_id !== auth.user.id)) return json({ error: "Session not found." }, 404);
      const cps = await sbSelect<Record<string, unknown>>(
        "verification_checkpoints",
        `?session_id=eq.${encodeURIComponent(String(s.id))}&checkpoint_index=eq.${idx}&limit=1`
      );
      const cp = cps[0];
      if (!cp) return json({ error: "Checkpoint not found." }, 404);
      await sbUpdate("verification_checkpoints", `?id=eq.${encodeURIComponent(String(cp.id))}`, {
        status: "in_progress",
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      return json({ ok: true, targetUrl: String(cp.target_url), clickToken: String(cp.click_token) });
    }

    const cpVerifyMatch = path.match(/^\/api\/access\/sessions\/checkpoints\/(\d+)\/verify-return$/);
    if (method === "POST" && cpVerifyMatch) {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const idx = Number(cpVerifyMatch[1]);
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIF_SESSION_COOKIE_NAME];
      if (!rawToken) return json({ error: "No active verification session." }, 404);
      const rows = await sbSelect<Record<string, unknown>>(
        "verification_sessions",
        `?session_token_hash=eq.${encodeURIComponent(hmacTokenHash(rawToken))}&limit=1`
      );
      const s = rows[0];
      if (!s || (s.user_id && s.user_id !== auth.user.id)) return json({ error: "Session not found." }, 404);
      const allCps = await sbSelect<Record<string, unknown>>(
        "verification_checkpoints",
        `?session_id=eq.${encodeURIComponent(String(s.id))}&order=checkpoint_index.asc`
      );
      const cp = allCps.find((c) => Number(c.checkpoint_index) === idx);
      if (!cp) return json({ error: "Checkpoint not found." }, 404);
      await sbUpdate("verification_checkpoints", `?id=eq.${encodeURIComponent(String(cp.id))}`, {
        status: "completed",
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      const nextCp = allCps.find((c) => Number(c.checkpoint_index) === idx + 1);
      if (nextCp && nextCp.status === "locked") {
        await sbUpdate("verification_checkpoints", `?id=eq.${encodeURIComponent(String(nextCp.id))}`, {
          status: "ready",
          updated_at: new Date().toISOString(),
        });
      }
      const completedCount = allCps.filter((c) => Number(c.checkpoint_index) === idx || c.status === "completed").length;
      const done = completedCount >= Number(s.required_checkpoints || 1);
      const [updatedSession] = await sbUpdate<Record<string, unknown>>(
        "verification_sessions",
        `?id=eq.${encodeURIComponent(String(s.id))}`,
        {
          completed_checkpoints: completedCount,
          status: done ? "completed" : "active",
          ...(done ? { completed_at: new Date().toISOString() } : {}),
        }
      );
      const refreshedCps = await sbSelect<Record<string, unknown>>(
        "verification_checkpoints",
        `?session_id=eq.${encodeURIComponent(String(s.id))}&order=checkpoint_index.asc`
      );
      return json({ ok: true, session: serializeSessionResponse(updatedSession || s, refreshedCps) });
    }

    // ── Keys ─────────────────────────────────────────────────────────────────
    if (method === "GET" && path === "/api/keys") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ keys: [] });
      const rows = await sbSelect<Record<string, unknown>>(
        "license_keys",
        `?user_id=eq.${encodeURIComponent(String(auth.user.id))}&order=created_at.desc`
      );
      return json({
        keys: rows.map((k) => ({
          id: String(k.id),
          keyValue: String(k.key_value),
          tier: String(k.tier || "Standard"),
          status: String(k.status || "active"),
          hwidBound: Boolean(k.hwid_bound),
          expiresAt: String(k.expires_at),
          createdAt: String(k.created_at),
        })),
      });
    }

    if (method === "POST" && path === "/api/keys/claim") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Please sign in to claim your key." }, 401);
      const cookies = parseCookies(req);
      const rawToken = cookies[VERIF_SESSION_COOKIE_NAME];
      if (!rawToken) return json({ error: "Complete verification first." }, 400);
      const rows = await sbSelect<Record<string, unknown>>(
        "verification_sessions",
        `?session_token_hash=eq.${encodeURIComponent(hmacTokenHash(rawToken))}&limit=1`
      );
      const s = rows[0];
      if (!s || (s.user_id && s.user_id !== auth.user.id)) return json({ error: "Verification session not found." }, 404);
      if (s.status !== "completed" && s.status !== "claimed") {
        return json({ error: "Complete all verification checkpoints before claiming." }, 400);
      }

      const rawKey = generateAccessKey("NR");
      const keyId = randomUUID();
      const expiresAt = new Date(Date.now() + Number(s.duration_hours || 24) * 3600_000).toISOString();

      await sbInsert("access_keys", {
        id: keyId,
        key_hash: hmacKeyHash(rawKey),
        key_preview: maskAccessKey(rawKey),
        key_prefix: "NR",
        plan_id: String(s.plan_id),
        tier: "Standard",
        status: "active",
        user_id: String(auth.user.id),
        expires_at: expiresAt,
      });
      await sbInsert("license_keys", {
        id: keyId,
        user_id: String(auth.user.id),
        key_value: rawKey,
        tier: "Standard",
        status: "active",
        expires_at: expiresAt,
      });
      await sbUpdate("verification_sessions", `?id=eq.${encodeURIComponent(String(s.id))}`, {
        status: "claimed",
        claimed_at: new Date().toISOString(),
      });
      return json({
        ok: true,
        key: { id: keyId, keyValue: rawKey, keyPreview: maskAccessKey(rawKey), expiresAt, status: "active" },
      }, 201, [buildCookieHeader(VERIF_SESSION_COOKIE_NAME, "", 0)]);
    }

    if (method === "POST" && path === "/api/keys/validate") {
      const body = await readJsonBody(req);
      const rawKey = String(body.key || "").trim().toUpperCase();
      if (rawKey.length < 8) return json({ valid: false, status: "invalid" });
      const rows = await sbSelect<Record<string, unknown>>(
        "access_keys",
        `?key_hash=eq.${encodeURIComponent(hmacKeyHash(rawKey))}&limit=1`
      );
      let row = rows[0];
      if (!row) {
        const leg = await sbSelect<Record<string, unknown>>(
          "license_keys",
          `?key_value=eq.${encodeURIComponent(rawKey)}&limit=1`
        );
        row = leg[0];
      }
      if (!row) return json({ valid: false, status: "invalid" });
      if (String(row.status) === "revoked" || String(row.status) === "suspended") {
        return json({ valid: false, status: String(row.status) });
      }
      if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
        return json({ valid: false, status: "expired" });
      }
      return json({ valid: true, status: "valid", expiresAt: String(row.expires_at) });
    }

    const keyRevokeMatch = path.match(/^\/api\/keys\/([^/]+)\/revoke$/);
    if (method === "POST" && keyRevokeMatch) {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const id = decodeURIComponent(keyRevokeMatch[1]);
      await sbUpdate("license_keys", `?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(String(auth.user.id))}`, { status: "revoked" });
      await sbUpdate("access_keys", `?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(String(auth.user.id))}`, { status: "revoked" });
      return json({ ok: true });
    }

    // ── Pastebin & /raw/:slug ────────────────────────────────────────────────
    if (method === "GET" && path.startsWith("/raw/")) {
      const slug = decodeURIComponent(path.slice("/raw/".length));
      const rows = await sbSelect<Record<string, unknown>>("pastes", `?raw_slug=eq.${encodeURIComponent(slug)}&limit=1`);
      const p = rows[0];
      if (!p || String(p.visibility) === "private") {
        return new Response("-- Paste not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      await sbUpdate("pastes", `?id=eq.${encodeURIComponent(String(p.id))}`, { views: Number(p.views || 0) + 1 }).catch(() => {});
      return new Response(String(p.content || ""), {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    if (method === "GET" && path === "/api/pastes/public") {
      const rows = await sbSelect<Record<string, unknown>>("pastes", "?visibility=eq.public&order=created_at.desc&limit=50").catch(() => []);
      return json({ pastes: rows.map(formatPaste) });
    }

    if (method === "GET" && path === "/api/pastes") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const rows = await sbSelect<Record<string, unknown>>("pastes", `?user_id=eq.${encodeURIComponent(String(auth.user.id))}&order=created_at.desc`);
      return json({ pastes: rows.map(formatPaste) });
    }

    if (method === "POST" && path === "/api/pastes") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const body = await readJsonBody(req);
      const title = String(body.title || "Untitled Paste").trim().slice(0, 120);
      const content = String(body.content || "");
      if (!content) return json({ error: "Paste content cannot be empty." }, 400);
      const language = String(body.language || "luau").slice(0, 32);
      const visibility = ["public", "unlisted", "private"].includes(String(body.visibility)) ? String(body.visibility) : "public";
      const slug = randomBytes(6).toString("base64url");
      const [created] = await sbInsert<Record<string, unknown>>("pastes", {
        id: randomUUID(),
        user_id: String(auth.user.id),
        title,
        content,
        language,
        visibility,
        raw_slug: slug,
      });
      return json({ paste: formatPaste(created) }, 201);
    }

    const pasteIdMatch = path.match(/^\/api\/pastes\/([^/]+)$/);
    if (pasteIdMatch && method === "GET") {
      const key = decodeURIComponent(pasteIdMatch[1]);
      let rows = await sbSelect<Record<string, unknown>>("pastes", `?id=eq.${encodeURIComponent(key)}&limit=1`);
      if (!rows[0]) rows = await sbSelect<Record<string, unknown>>("pastes", `?raw_slug=eq.${encodeURIComponent(key)}&limit=1`);
      const p = rows[0];
      if (!p) return json({ error: "Paste not found." }, 404);
      if (String(p.visibility) === "private") {
        const auth = await resolveAuth(req);
        if (!auth.user || (String(auth.user.id) !== String(p.user_id) && !auth.isAdmin)) {
          return json({ error: "Paste not found." }, 404);
        }
      }
      return json({ paste: formatPaste(p) });
    }

    if (pasteIdMatch && (method === "PATCH" || method === "PUT")) {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const id = decodeURIComponent(pasteIdMatch[1]);
      const body = await readJsonBody(req);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.title === "string") patch.title = body.title.trim().slice(0, 120);
      if (typeof body.content === "string") patch.content = body.content;
      if (typeof body.language === "string") patch.language = body.language.slice(0, 32);
      if (typeof body.visibility === "string" && ["public", "unlisted", "private"].includes(body.visibility)) patch.visibility = body.visibility;
      const updated = await sbUpdate<Record<string, unknown>>(
        "pastes",
        `?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(String(auth.user.id))}`,
        patch
      );
      if (!updated[0]) return json({ error: "Paste not found." }, 404);
      return json({ paste: formatPaste(updated[0]) });
    }

    if (pasteIdMatch && method === "DELETE") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const id = decodeURIComponent(pasteIdMatch[1]);
      await sbDelete("pastes", `?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(String(auth.user.id))}`);
      return json({ ok: true });
    }

    const pasteCopyMatch = path.match(/^\/api\/pastes\/([^/]+)\/copy$/);
    if (pasteCopyMatch && method === "POST") {
      const id = decodeURIComponent(pasteCopyMatch[1]);
      const rows = await sbSelect<Record<string, unknown>>("pastes", `?id=eq.${encodeURIComponent(id)}&limit=1`);
      if (rows[0]) {
        await sbUpdate("pastes", `?id=eq.${encodeURIComponent(id)}`, { copy_count: Number(rows[0].copy_count || 0) + 1 }).catch(() => {});
      }
      return json({ ok: true });
    }

    const pasteReportMatch = path.match(/^\/api\/pastes\/([^/]+)\/report$/);
    if (pasteReportMatch && method === "POST") {
      const auth = await resolveAuth(req);
      const id = decodeURIComponent(pasteReportMatch[1]);
      const body = await readJsonBody(req);
      await sbInsert("paste_reports", {
        id: randomUUID(),
        paste_id: id,
        reporter_user_id: auth.user ? String(auth.user.id) : null,
        reason: String(body.reason || "other").slice(0, 80),
        details: typeof body.details === "string" ? body.details.slice(0, 500) : null,
      }).catch(() => {});
      return json({ ok: true });
    }

    // ── Notifications ────────────────────────────────────────────────────────
    if (method === "GET" && path === "/api/notifications") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ notifications: [], unreadCount: 0 });
      const uid = String(auth.user.id);
      const [notes, reads] = await Promise.all([
        sbSelect<Record<string, unknown>>("notifications", `?or=(target_user_id.is.null,target_user_id.eq.${encodeURIComponent(uid)})&order=created_at.desc&limit=30`).catch(() => []),
        sbSelect<Record<string, unknown>>("notification_reads", `?user_id=eq.${encodeURIComponent(uid)}`).catch(() => []),
      ]);
      const readMap = new Map<string, Record<string, unknown>>();
      for (const r of reads) readMap.set(String(r.notification_id), r);
      const formatted = notes
        .filter((n) => !readMap.get(String(n.id))?.dismissed)
        .map((n) => {
          const rd = readMap.get(String(n.id));
          return {
            id: String(n.id),
            type: String(n.type || "system"),
            title: String(n.title),
            message: String(n.message),
            actionUrl: n.action_url ? String(n.action_url) : null,
            read: Boolean(rd?.read_at),
            createdAt: String(n.created_at),
          };
        });
      return json({ notifications: formatted, unreadCount: formatted.filter((n) => !n.read).length });
    }

    if (method === "POST" && path === "/api/notifications/read-all") {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      const uid = String(auth.user.id);
      const notes = await sbSelect<Record<string, unknown>>("notifications", `?or=(target_user_id.is.null,target_user_id.eq.${encodeURIComponent(uid)})&select=id`).catch(() => []);
      if (notes.length > 0) {
        await sbInsert(
          "notification_reads",
          notes.map((n) => ({ id: `${n.id}:${uid}`, notification_id: String(n.id), user_id: uid, read_at: new Date().toISOString() })),
          { upsert: true, onConflict: "notification_id,user_id" }
        ).catch(() => {});
      }
      return json({ ok: true });
    }

    // ── Support Report (Resend) ──────────────────────────────────────────────
    if (method === "POST" && path === "/api/support/report") {
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim();
      const subject = String(body.subject || "Support Request").trim().slice(0, 140);
      const message = String(body.message || "").trim().slice(0, 4000);
      if (!message) return json({ error: "Message is required." }, 400);
      const targetInbox = SUPPORT_INBOX_EMAIL || FORTRESS_ADMIN_EMAIL;
      if (!targetInbox) return json({ error: "Support inbox is not configured." }, 503);
      const mail = await sendResendEmail({
        to: targetInbox,
        replyTo: validateEmail(email) ? email : undefined,
        subject: `[Naero Support] ${subject}`,
        html: renderEmailFrame(
          subject,
          `New support message from ${email || "visitor"}`,
          `<p style="margin:0 0 12px;font-size:13px;color:#a1a1aa;">From: ${escapeHtml(email || "Not provided")}</p><p style="margin:0;font-size:14px;line-height:1.65;color:#e4e4e7;">${escapeHtml(message).replace(/\r?\n/g, "<br/>")}</p>`,
          "Sent via Naero Support form"
        ),
      });
      if (!mail.sent) return json({ error: mail.error || "Failed to send message." }, 502);
      return json({ ok: true, message: "Support message sent." });
    }

    // ── Fortress Admin Routes ────────────────────────────────────────────────
    if (path.startsWith("/api/fortress/")) {
      const auth = await resolveAuth(req);
      if (!auth.user) return json({ error: "Authentication required." }, 401);
      if (!auth.isAdmin) return json({ error: "Admin access required." }, 403);

      if (method === "GET" && path === "/api/fortress/get-key-config") {
        const [defaults, plans, providers] = await Promise.all([getKeyDefaults(), getPlans(true), getProvidersSummary()]);
        return json({ config: defaults, plans, providers });
      }

      if (method === "PUT" && path === "/api/fortress/get-key-config") {
        const body = await readJsonBody(req);
        const preferredProvider = normalizeProvider(typeof body.preferredProvider === "string" ? body.preferredProvider : "lootlabs");
        const plans = await getPlans(false);
        const matched =
          plans.find((p) => p.id === body.preferredPlanId) ||
          plans.find((p) => p.slug.toLowerCase() === String(body.preferredPlanSlug || "").toLowerCase()) ||
          plans.find((p) => p.durationHours === Number(body.preferredDurationHours)) ||
          plans[0];
        const nextConfig = {
          preferredProvider,
          preferredPlanId: matched?.id || "",
          preferredPlanSlug: matched?.slug || "24h",
          preferredDurationHours: matched?.durationHours || 24,
          autoStart: body.autoStart !== false,
          autoLaunch: Boolean(body.autoLaunch),
          buttonLabel: String(body.buttonLabel || "Get Key").trim().slice(0, 48) || "Get Key",
          description: String(body.description || "Complete a quick verification to unlock your key.").trim().slice(0, 220),
        };
        await upsertSecret("ui", "GET_KEY_LINK_CONFIG", "Get Key Link Config", JSON.stringify(nextConfig), String(auth.user.id));
        await logAudit("get_key_config_updated", auth, "ui", "GET_KEY_LINK_CONFIG", "success", nextConfig);
        return json({ ok: true, config: nextConfig });
      }

      if (method === "GET" && path === "/api/fortress/status") {
        const [usersCount, keysCount, activeKeysCount, settings] = await Promise.all([
          sbCount("users"),
          sbCount("access_keys"),
          sbCount("access_keys", "?status=eq.active&select=id"),
          getAppSettings(),
        ]);
        return json({
          ok: true,
          database: { connected: true, engine: "Supabase PostgreSQL" },
          email: { configured: Boolean(RESEND_API_KEY), provider: "resend", from: EMAIL_FROM },
          totals: { users: usersCount, keys: keysCount, activeKeys: activeKeysCount },
          maintenanceMode: Boolean(settings.maintenance_mode),
        });
      }

      if (method === "GET" && path === "/api/fortress/plans") {
        return json({ plans: await getPlans(false) });
      }

      const planMatch = path.match(/^\/api\/fortress\/plans\/([^/]+)$/);
      if (planMatch && (method === "PUT" || method === "PATCH")) {
        const id = decodeURIComponent(planMatch[1]);
        const body = await readJsonBody(req);
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof body.name === "string") patch.name = body.name.trim();
        if (typeof body.description === "string") patch.description = body.description.trim();
        if (Number.isFinite(Number(body.durationHours))) patch.duration_hours = Number(body.durationHours);
        if (Number.isFinite(Number(body.checkpointCount))) patch.checkpoint_count = Number(body.checkpointCount);
        if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
        const updated = await sbUpdate("access_plans", `?id=eq.${encodeURIComponent(id)}`, patch);
        return json({ ok: true, plan: updated[0] || null });
      }

      if (method === "GET" && path === "/api/fortress/keys") {
        const rows = await sbSelect<Record<string, unknown>>("access_keys", "?order=created_at.desc&limit=100");
        return json({
          keys: rows.map((k) => ({
            id: String(k.id),
            keyPreview: String(k.key_preview),
            tier: String(k.tier || "Standard"),
            status: String(k.status),
            userId: k.user_id ? String(k.user_id) : null,
            expiresAt: String(k.expires_at),
            createdAt: String(k.created_at),
          })),
        });
      }

      if (method === "POST" && path === "/api/fortress/keys/generate") {
        const body = await readJsonBody(req);
        const count = Math.min(25, Math.max(1, Number(body.count) || 1));
        const durationHours = Math.max(1, Number(body.durationHours) || 24);
        const prefix = String(body.prefix || "NR").trim();
        const tier = String(body.tier || "Standard").trim();
        const generated = [];
        for (let i = 0; i < count; i++) {
          const rawKey = generateAccessKey(prefix);
          const id = randomUUID();
          const expiresAt = new Date(Date.now() + durationHours * 3600_000).toISOString();
          await sbInsert("access_keys", {
            id,
            key_hash: hmacKeyHash(rawKey),
            key_preview: maskAccessKey(rawKey),
            key_prefix: prefix.toUpperCase().slice(0, 10) || "NR",
            tier,
            status: "active",
            created_by_admin_id: String(auth.user.id),
            expires_at: expiresAt,
          });
          generated.push({ id, keyValue: rawKey, keyPreview: maskAccessKey(rawKey), tier, expiresAt, status: "active" });
        }
        return json({ ok: true, keys: generated }, 201);
      }

      const fKeyRevoke = path.match(/^\/api\/fortress\/keys\/([^/]+)\/revoke$/);
      if (fKeyRevoke && method === "POST") {
        const id = decodeURIComponent(fKeyRevoke[1]);
        await sbUpdate("access_keys", `?id=eq.${encodeURIComponent(id)}`, { status: "revoked" });
        await sbUpdate("license_keys", `?id=eq.${encodeURIComponent(id)}`, { status: "revoked" });
        return json({ ok: true });
      }

      if (method === "GET" && path === "/api/fortress/users") {
        const rows = await sbSelect<Record<string, unknown>>("users", "?order=created_at.desc&limit=100");
        return json({ users: rows.map((u) => sanitizeUser(u, String(u.role) === "admin")) });
      }

      if (method === "GET" && path === "/api/fortress/logs") {
        const rows = await sbSelect<Record<string, unknown>>("audit_logs", "?order=created_at.desc&limit=100").catch(() => []);
        return json({ logs: rows });
      }

      if (method === "GET" && path === "/api/fortress/settings/general") {
        return json({ settings: await getAppSettings() });
      }

      if (method === "PUT" && path === "/api/fortress/settings/general") {
        const body = await readJsonBody(req);
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by_admin_id: String(auth.user.id) };
        if (typeof body.appName === "string") patch.app_name = body.appName.trim();
        if (typeof body.websiteUrl === "string") patch.website_url = body.websiteUrl.trim();
        if (typeof body.maintenanceMode === "boolean") patch.maintenance_mode = body.maintenanceMode;
        if (typeof body.maintenanceMessage === "string") patch.maintenance_message = body.maintenanceMessage.trim();
        if (typeof body.allowRegistrations === "boolean") patch.allow_registrations = body.allowRegistrations;
        if (typeof body.requireEmailVerification === "boolean") patch.require_email_verification = body.requireEmailVerification;
        const [updated] = await sbUpdate("app_settings", "?id=eq.default", patch);
        return json({ ok: true, settings: updated });
      }

      if (method === "GET" && path === "/api/fortress/support/config") {
        return json({ configured: Boolean(RESEND_API_KEY), provider: "resend", from: EMAIL_FROM });
      }

      if (method === "GET" && path === "/api/fortress/support/emails") {
        const rows = await sbSelect<Record<string, unknown>>("support_emails", "?order=created_at.desc&limit=50").catch(() => []);
        return json({ emails: rows });
      }

      if (method === "POST" && path === "/api/fortress/support/send-email") {
        const body = await readJsonBody(req);
        const to = String(body.to || body.recipientEmail || "").trim();
        const subject = String(body.subject || "Naero Support").trim();
        const messageBody = String(body.messageBody || body.body || "").trim();
        if (!validateEmail(to) || !messageBody) return json({ error: "Valid recipient email and message required." }, 400);
        const mail = await sendResendEmail({
          to,
          subject,
          html: renderEmailFrame(
            subject,
            String(body.summary || subject),
            `<p style="margin:0;font-size:14px;line-height:1.65;color:#e4e4e7;">${escapeHtml(messageBody).replace(/\r?\n/g, "<br/>")}</p>`,
            "Naero Support · Reply directly to this email if you need anything else."
          ),
        });
        await sbInsert("support_emails", {
          id: randomUUID(),
          recipient_email: to,
          from_email: EMAIL_FROM,
          subject,
          message_body: messageBody,
          provider: "resend",
          status: mail.sent ? "sent" : "failed",
          provider_message_id: mail.messageId || null,
          error_message: mail.error || null,
          sent_by_admin_id: String(auth.user.id),
          sent_by_label: String(auth.user.username),
        }).catch(() => {});
        if (!mail.sent) return json({ error: mail.error || "Email delivery failed." }, 502);
        return json({ ok: true, messageId: mail.messageId });
      }

      if (method === "GET" && path === "/api/fortress/analytics") {
        const [usersCount, keysCount, sessionsCount, pastesCount] = await Promise.all([
          sbCount("users"),
          sbCount("access_keys"),
          sbCount("verification_sessions"),
          sbCount("pastes").catch(() => 0),
        ]);
        return json({
          totals: { users: usersCount, keys: keysCount, sessions: sessionsCount, pastes: pastesCount },
          events: [],
        });
      }

      const provMatch = path.match(/^\/api\/fortress\/providers\/([^/]+)$/);
      if (provMatch && method === "GET") {
        const provider = normalizeProvider(decodeURIComponent(provMatch[1]));
        if (provider === "lootlabs") {
          const rows = await sbSelect<Record<string, unknown>>("lootlabs_settings", "?id=eq.default&limit=1").catch(() => []);
          const s = rows[0] || {};
          return json({
            provider,
            enabled: Boolean(s.enabled),
            configured: Boolean(s.api_token_encrypted),
            apiKeyPreview: s.api_token_encrypted ? "••••••••" : null,
            checkpointLinks: Array.isArray(s.checkpoint_links) ? s.checkpoint_links : [],
            dynamicLinkEnabled: s.dynamic_link_enabled !== false,
          });
        }
        const rows = await sbSelect<Record<string, unknown>>("monetization_provider_settings", `?provider=eq.${encodeURIComponent(provider)}&limit=1`).catch(() => []);
        const s = rows[0] || {};
        return json({
          provider,
          enabled: Boolean(s.enabled),
          configured: Boolean(s.api_key_encrypted || s.link_url),
          apiKeyPreview: s.api_key_preview || null,
          linkUrl: String(s.link_url || ""),
          checkpointLinks: Array.isArray(s.checkpoint_links) ? s.checkpoint_links : [],
        });
      }

      if (provMatch && (method === "PUT" || method === "PATCH")) {
        const provider = normalizeProvider(decodeURIComponent(provMatch[1]));
        const body = await readJsonBody(req);
        const links = Array.isArray(body.checkpointLinks) ? body.checkpointLinks : undefined;
        if (provider === "lootlabs") {
          const patch: Record<string, unknown> = {
            id: "default",
            updated_by_admin_id: String(auth.user.id),
            updated_at: new Date().toISOString(),
          };
          if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
          if (typeof body.apiToken === "string" && body.apiToken.trim()) {
            patch.api_token_encrypted = sealSecret(body.apiToken.trim());
          }
          if (links) patch.checkpoint_links = links;
          if (typeof body.dynamicLinkEnabled === "boolean") patch.dynamic_link_enabled = body.dynamicLinkEnabled;
          await sbInsert("lootlabs_settings", {
            public_verification_url: `${APP_URL_ENV}/get-access`,
            return_url: `${APP_URL_ENV}/get-access`,
            postback_url: `${APP_URL_ENV}/api/access/lootlabs/postback`,
            claim_url: `${APP_URL_ENV}/api/keys/claim`,
            loader_url: `${APP_URL_ENV}/api/loader`,
            ...patch,
          }, { upsert: true, onConflict: "id" });
          return json({ ok: true, provider });
        }
        const patch: Record<string, unknown> = {
          provider,
          updated_by_admin_id: String(auth.user.id),
          updated_at: new Date().toISOString(),
        };
        if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
        if (typeof body.linkUrl === "string") patch.link_url = body.linkUrl.trim();
        if (typeof body.apiKey === "string" && body.apiKey.trim()) {
          patch.api_key_encrypted = sealSecret(body.apiKey.trim());
          patch.api_key_preview = maskSecret(body.apiKey.trim());
        }
        if (links) patch.checkpoint_links = links;
        await sbInsert("monetization_provider_settings", patch, { upsert: true, onConflict: "provider" });
        return json({ ok: true, provider });
      }

      if (method === "GET" && path === "/api/fortress/notifications") {
        const rows = await sbSelect<Record<string, unknown>>("notifications", "?order=created_at.desc&limit=50").catch(() => []);
        return json({ notifications: rows });
      }

      if (method === "POST" && path === "/api/fortress/notifications") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim().slice(0, 120);
        const message = String(body.message || "").trim().slice(0, 1000);
        if (!title || !message) return json({ error: "Title and message required." }, 400);
        const [created] = await sbInsert("notifications", {
          id: randomUUID(),
          type: String(body.type || "system"),
          title,
          message,
          target_user_id: typeof body.targetUserId === "string" && body.targetUserId ? body.targetUserId : null,
          action_url: typeof body.actionUrl === "string" && body.actionUrl ? body.actionUrl : null,
          created_by_admin_id: String(auth.user.id),
          created_by_label: String(auth.user.username),
        });
        return json({ ok: true, notification: created }, 201);
      }

      return json({ error: "This admin endpoint requires the Node backend." }, 501);
    }

    return json({ error: "Not found." }, 404);
  } catch (err) {
    console.error("[Naero Edge API Error]", path, err);
    return json({ error: "Internal server error." }, 500);
  }
});

function formatPaste(p: Record<string, unknown>) {
  return {
    id: String(p.id),
    userId: String(p.user_id),
    title: String(p.title),
    content: String(p.content),
    language: String(p.language || "luau"),
    visibility: String(p.visibility || "public"),
    rawSlug: String(p.raw_slug),
    views: Number(p.views || 0),
    copyCount: Number(p.copy_count || 0),
    createdAt: String(p.created_at),
    updatedAt: String(p.updated_at),
    expiresAt: p.expires_at ? String(p.expires_at) : null,
  };
}
