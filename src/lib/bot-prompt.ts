import { fortressStore } from '../db/fortress-store.ts';
import { discordApiRequest, loadDecryptedBotEnv, pushLog } from './bot-host.ts';
import {
  parseDiscordPrompt,
  type PlannedAction,
  type PlannedResponse,
  type PromptActionType,
} from './bot-prompt-parser.ts';

export interface ExecutedPromptAction {
  type: PromptActionType;
  status: 'ok' | 'error' | 'skipped' | 'planned';
  label: string;
  detail: string;
  targetId?: string;
}

export interface BotPromptResult {
  guildId: string;
  guildName: string;
  summary: string;
  planner: 'openrouter' | 'local';
  model: string | null;
  fallbackReason?: string;
  preview: boolean;
  actions: ExecutedPromptAction[];
}

export interface BotPromptEngineStatus {
  openrouterConfigured: boolean;
  model: string;
  maxPromptLength: number;
  maxActions: number;
}

interface DiscordGuildSummary {
  id: string;
  name: string;
}

interface DiscordChannelRaw {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
  position?: number;
  topic?: string | null;
}

interface DiscordRoleRaw {
  id: string;
  name: string;
  color: number;
  managed?: boolean;
  position: number;
}

const CHANNEL_TYPE_MAP: Record<string, number> = {
  text: 0,
  voice: 2,
  category: 4,
  announcement: 5,
  forum: 15,
};

const ALLOWED_ACTION_TYPES = new Set<PromptActionType>([
  'create_channel',
  'create_category',
  'rename_channel',
  'update_channel',
  'move_channel',
  'delete_channel',
  'create_role',
  'rename_role',
  'delete_role',
  'send_message',
]);

const MAX_PROMPT_LENGTH = 3000;
const MAX_ACTIONS = 30;
const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-4o-mini';
const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';

async function resolveOpenRouterCredentials(): Promise<{ apiKey: string | null; model: string }> {
  const envKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const envModel = (process.env.OPENROUTER_MODEL || '').trim();

  let apiKey = envKey || null;
  if (!apiKey) {
    try {
      const vaultKey = await fortressStore.getUnsealedIntegrationSecret('custom', 'OPENROUTER_API_KEY');
      if (vaultKey && vaultKey.trim()) apiKey = vaultKey.trim();
    } catch {
      apiKey = null;
    }
  }

  let model = envModel;
  if (!model) {
    try {
      const vaultModel = await fortressStore.getUnsealedIntegrationSecret('custom', 'OPENROUTER_MODEL');
      if (vaultModel && vaultModel.trim()) model = vaultModel.trim();
    } catch {
      model = '';
    }
  }

  if (!model || !/^[a-zA-Z0-9._:/-]{2,120}$/.test(model)) {
    model = DEFAULT_OPENROUTER_MODEL;
  }

  return { apiKey, model };
}

export async function getBotPromptEngineStatus(): Promise<BotPromptEngineStatus> {
  const { apiKey, model } = await resolveOpenRouterCredentials();
  return {
    openrouterConfigured: Boolean(apiKey),
    model,
    maxPromptLength: MAX_PROMPT_LENGTH,
    maxActions: MAX_ACTIONS,
  };
}

function sanitizeTextChannelName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-_\p{Extended_Pictographic}\u2500-\u257f\u2503]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'new-channel').slice(0, 100);
}

function sanitizeDisplayName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/^#+/, '').slice(0, 100);
  return cleaned || fallback;
}

function normalizeLookup(raw: string): string {
  return raw
    .trim()
    .replace(/^[#@]+/, '')
    .replace(/^[▸•·\s]+/u, '')
    .replace(/^[^a-z0-9]*[┃│|\-]+\s*/iu, '')
    .replace(/^[^a-z0-9]+/iu, '')
    .toLowerCase()
    .trim();
}

function parseHexColorInt(raw?: string): number | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(normalized)) return undefined;
  return parseInt(normalized.slice(1), 16);
}

function findChannelByName(
  channels: DiscordChannelRaw[],
  name: string,
  categoryOnly = false
): DiscordChannelRaw | undefined {
  const rawTrim = name.trim();
  const target = normalizeLookup(rawTrim);
  const rawLower = rawTrim.replace(/^[#@]+/, '').toLowerCase();
  if (!target && !rawLower) return undefined;
  const pool = categoryOnly ? channels.filter((c) => c.type === 4) : channels;
  return (
    pool.find((c) => c.id === rawTrim) ||
    pool.find((c) => c.name.toLowerCase() === rawLower) ||
    pool.find((c) => normalizeLookup(c.name) === target) ||
    pool.find((c) => target.length >= 2 && normalizeLookup(c.name).includes(target)) ||
    pool.find((c) => rawLower.length >= 2 && c.name.toLowerCase().includes(rawLower))
  );
}

function findRoleByName(roles: DiscordRoleRaw[], name: string): DiscordRoleRaw | undefined {
  const rawTrim = name.trim();
  const target = normalizeLookup(rawTrim);
  if (!target) return undefined;
  return (
    roles.find((r) => r.id === rawTrim) ||
    roles.find((r) => r.name.toLowerCase() === target) ||
    roles.find((r) => r.name.toLowerCase().includes(target))
  );
}

function extractJsonObject(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

function sanitizePlannedAction(raw: unknown): PlannedAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type.trim() : '';
  if (!ALLOWED_ACTION_TYPES.has(type as PromptActionType)) return null;

  const str = (key: string, maxLen: number): string | undefined => {
    const val = obj[key];
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, maxLen) : undefined;
  };

  const action: PlannedAction = { type: type as PromptActionType };
  const name = str('name', 100);
  const targetName = str('targetName', 100);
  const categoryName = str('categoryName', 100);
  const topic = str('topic', 1024);
  const colorHex = str('colorHex', 7);
  const messageTitle = str('messageTitle', 256);
  const messageContent = str('messageContent', 2000);

  if (name) action.name = name;
  if (targetName) action.targetName = targetName;
  if (categoryName) action.categoryName = categoryName;
  if (topic !== undefined) action.topic = topic;
  if (colorHex && /^#[0-9a-fA-F]{6}$/.test(colorHex)) action.colorHex = colorHex.toUpperCase();
  if (messageTitle) action.messageTitle = messageTitle;
  if (messageContent) action.messageContent = messageContent;

  if (
    typeof obj.channelType === 'string' &&
    ['text', 'voice', 'announcement', 'forum'].includes(obj.channelType)
  ) {
    action.channelType = obj.channelType as PlannedAction['channelType'];
  }
  if (typeof obj.slowmodeSeconds === 'number' && Number.isFinite(obj.slowmodeSeconds)) {
    action.slowmodeSeconds = Math.max(0, Math.min(21600, Math.round(obj.slowmodeSeconds)));
  }
  if (typeof obj.position === 'number' && Number.isFinite(obj.position)) {
    action.position = Math.max(0, Math.min(200, Math.round(obj.position)));
  }
  if (typeof obj.nsfw === 'boolean') action.nsfw = obj.nsfw;
  if (typeof obj.isPrivate === 'boolean') action.isPrivate = obj.isPrivate;
  if (typeof obj.hoist === 'boolean') action.hoist = obj.hoist;
  if (typeof obj.mentionable === 'boolean') action.mentionable = obj.mentionable;
  if (typeof obj.embed === 'boolean') action.embed = obj.embed;
  if (typeof obj.mentionEveryone === 'boolean') action.mentionEveryone = obj.mentionEveryone;
  if (typeof obj.createCategoryIfMissing === 'boolean') {
    action.createCategoryIfMissing = obj.createCategoryIfMissing;
  }

  return action;
}

function describeAction(action: PlannedAction): { label: string; detail: string } {
  switch (action.type) {
    case 'create_category':
      return {
        label: `Create category "${action.name || action.targetName || 'New Category'}"`,
        detail: action.isPrivate ? 'Private category.' : 'Category.',
      };
    case 'create_channel':
      return {
        label: `Create ${action.channelType || 'text'} channel "${action.name || action.targetName || 'new-channel'}"`,
        detail: action.categoryName
          ? `Inside "${action.categoryName}"${action.isPrivate ? ' (private)' : ''}.`
          : action.isPrivate
            ? 'Private channel.'
            : 'Root level.',
      };
    case 'move_channel':
      return {
        label: `Move "${action.targetName || action.name || 'channel'}" → "${action.categoryName || 'category'}"`,
        detail: action.createCategoryIfMissing ? 'Creates category if missing.' : 'Reorganizes channel.',
      };
    case 'rename_channel':
      return {
        label: `Rename "${action.targetName || 'channel'}" → "${action.name || 'new-name'}"`,
        detail: 'Updates channel name.',
      };
    case 'update_channel': {
      const bits: string[] = [];
      if (action.categoryName) bits.push(`category: ${action.categoryName}`);
      if (typeof action.position === 'number') bits.push(`position: ${action.position}`);
      if (typeof action.topic === 'string') bits.push('topic');
      if (typeof action.slowmodeSeconds === 'number') bits.push(`slowmode: ${action.slowmodeSeconds}s`);
      if (typeof action.isPrivate === 'boolean') bits.push(action.isPrivate ? 'private' : 'public');
      if (typeof action.nsfw === 'boolean') bits.push(action.nsfw ? 'nsfw' : 'sfw');
      return {
        label: `Update "${action.targetName || action.name || 'channel'}"`,
        detail: bits.length > 0 ? bits.join(', ') : 'Channel update.',
      };
    }
    case 'delete_channel':
      return {
        label: `Delete "${action.targetName || action.name || 'channel'}"`,
        detail: 'Removes channel or category.',
      };
    case 'create_role':
      return {
        label: `Create role @${action.name || 'New Role'}`,
        detail: action.colorHex ? `Color ${action.colorHex}.` : 'Role creation.',
      };
    case 'rename_role':
      return {
        label: `Update role @${action.targetName || 'role'}`,
        detail: action.name ? `Rename to @${action.name}.` : 'Updates role settings.',
      };
    case 'delete_role':
      return {
        label: `Delete role @${action.targetName || action.name || 'role'}`,
        detail: 'Removes role.',
      };
    case 'send_message':
      return {
        label: `Post message in #${action.targetName || action.name || 'channel'}`,
        detail: action.embed ? 'Formatted embed.' : 'Plain text.',
      };
  }
}

async function planWithOpenRouter(input: {
  prompt: string;
  apiKey: string;
  model: string;
  guildName: string;
  channels: DiscordChannelRaw[];
  roles: DiscordRoleRaw[];
}): Promise<PlannedResponse> {
  const categories = input.channels
    .filter((c) => c.type === 4)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  const categoryById = new Map(categories.map((c) => [c.id, c.name]));
  const channelSummary = input.channels
    .filter((c) => c.type !== 4)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .slice(0, 120)
    .map((c) => {
      const typeLabel = c.type === 2 ? 'voice' : c.type === 5 ? 'announcement' : c.type === 15 ? 'forum' : 'text';
      const parent = c.parent_id ? categoryById.get(c.parent_id) || c.parent_id : 'NONE';
      return `- [${typeLabel}] "${c.name}" (category: "${parent}", pos: ${c.position ?? 0})`;
    })
    .join('\n');

  const categorySummary = categories
    .slice(0, 40)
    .map((c) => `- "${c.name}" (pos: ${c.position ?? 0})`)
    .join('\n');

  const roleSummary = input.roles
    .filter((r) => !r.managed && r.name !== '@everyone')
    .sort((a, b) => b.position - a.position)
    .slice(0, 40)
    .map((r) => `- @${r.name} (color: #${r.color.toString(16).padStart(6, '0').toUpperCase()})`)
    .join('\n');

  const systemPrompt = [
    'You are the NAERO Discord server architect planner.',
    'Convert the user request into a strict JSON object describing Discord actions.',
    'Return ONLY valid JSON with no markdown fences and no extra commentary:',
    '{ "summary": "Short plain-English summary", "actions": [ ... ] }',
    '',
    'Allowed action objects (max 30 actions):',
    '1. { "type": "create_category", "name": string, "isPrivate"?: boolean }',
    '2. { "type": "create_channel", "name": string, "channelType": "text"|"voice"|"announcement"|"forum", "categoryName"?: string, "topic"?: string, "slowmodeSeconds"?: number, "nsfw"?: boolean, "isPrivate"?: boolean }',
    '3. { "type": "move_channel", "targetName": string, "categoryName": string, "createCategoryIfMissing"?: boolean, "position"?: number }',
    '4. { "type": "rename_channel", "targetName": string, "name": string }',
    '5. { "type": "update_channel", "targetName": string, "categoryName"?: string, "position"?: number, "topic"?: string, "slowmodeSeconds"?: number, "nsfw"?: boolean, "isPrivate"?: boolean }',
    '6. { "type": "delete_channel", "targetName": string }',
    '7. { "type": "create_role", "name": string, "colorHex"?: "#RRGGBB", "hoist"?: boolean, "mentionable"?: boolean }',
    '8. { "type": "rename_role", "targetName": string, "name"?: string, "colorHex"?: "#RRGGBB", "hoist"?: boolean, "mentionable"?: boolean }',
    '9. { "type": "delete_role", "targetName": string }',
    '10. { "type": "send_message", "targetName": string, "messageTitle"?: string, "messageContent": string, "embed"?: boolean, "mentionEveryone"?: boolean }',
    '',
    'Guidelines:',
    '- Always create a category before creating/moving channels into it, OR set "createCategoryIfMissing": true on move_channel.',
    '- When asked to organize the server or channels, prefer move_channel to group related channels cleanly (Information, Verification, Key & Loader, Community, Support, Tickets, Voice Channels, Staff HQ & Logs) rather than deleting channels.',
    '- Only emit delete_channel or delete_role if the user explicitly asks to delete/remove something.',
    '- Preserve existing emoji/prefix style when referencing existing channels/categories by name.',
    '- If the request is unclear or requires no changes, return { "summary": "brief explanation", "actions": [] }.',
  ].join('\n');

  const userPrompt = [
    `Discord Server: "${input.guildName}"`,
    '',
    'Existing Categories:',
    categorySummary || '(none)',
    '',
    'Existing Channels:',
    channelSummary || '(none)',
    '',
    'Existing Roles:',
    roleSummary || '(none)',
    '',
    `Admin Instruction: ${input.prompt}`,
  ].join('\n');

  const appUrl = (process.env.APP_URL || '').trim();
  const res = await fetch(OPENROUTER_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
      ...(appUrl && /^https?:\/\//i.test(appUrl) ? { 'HTTP-Referer': appUrl } : {}),
      'X-Title': 'NAERO Fortress Bot',
    },
    body: JSON.stringify({
      model: input.model,
      temperature: 0.15,
      max_tokens: 1800,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  const bodyText = await res.text().catch(() => '');
  if (!res.ok) {
    let errMsg = `OpenRouter returned HTTP ${res.status}`;
    try {
      const errJson = JSON.parse(bodyText) as { error?: { message?: string } };
      if (typeof errJson?.error?.message === 'string' && errJson.error.message.trim()) {
        errMsg = errJson.error.message.trim().slice(0, 180);
      }
    } catch {
      // ignore parse failure
    }
    throw new Error(errMsg);
  }

  const parsedBody = JSON.parse(bodyText) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const rawContent = parsedBody.choices?.[0]?.message?.content;
  const contentText =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
        : '';

  const jsonSlice = extractJsonObject(contentText);
  if (!jsonSlice) {
    throw new Error('OpenRouter response did not contain a valid JSON plan.');
  }

  const planObj = JSON.parse(jsonSlice) as { summary?: unknown; actions?: unknown };
  const rawActions = Array.isArray(planObj.actions) ? planObj.actions : [];
  const actions = rawActions
    .map((item) => sanitizePlannedAction(item))
    .filter((item): item is PlannedAction => item !== null)
    .slice(0, MAX_ACTIONS);

  const summary =
    typeof planObj.summary === 'string' && planObj.summary.trim()
      ? planObj.summary.trim().slice(0, 320)
      : actions.length > 0
        ? `Planned ${actions.length} action${actions.length === 1 ? '' : 's'} with OpenRouter.`
        : 'No server changes were needed.';

  return { summary, actions };
}

export async function runBotPrompt(input: {
  prompt: string;
  adminId: string;
  mode?: 'preview' | 'execute';
}): Promise<BotPromptResult> {
  const prompt = input.prompt.trim();
  const preview = input.mode === 'preview';
  if (!prompt) {
    throw new Error('Enter an instruction for your Discord server.');
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    throw new Error(`Prompt is too long (max ${MAX_PROMPT_LENGTH} characters).`);
  }

  const { vars, validationError } = await loadDecryptedBotEnv();
  if (validationError) {
    throw new Error(validationError);
  }
  const token = vars['DISCORD_TOKEN'];
  const guildId = vars['GUILD_ID'];

  // Fetch current guild state first so OpenRouter and execution share accurate live context.
  const [guild, channels, roles] = await Promise.all([
    discordApiRequest<DiscordGuildSummary>(token, 'GET', `/guilds/${guildId}`),
    discordApiRequest<DiscordChannelRaw[]>(token, 'GET', `/guilds/${guildId}/channels`),
    discordApiRequest<DiscordRoleRaw[]>(token, 'GET', `/guilds/${guildId}/roles`),
  ]);

  const { apiKey, model } = await resolveOpenRouterCredentials();
  let planned: PlannedResponse;
  let planner: 'openrouter' | 'local' = 'local';
  let activeModel: string | null = null;
  let fallbackReason: string | undefined;

  if (apiKey) {
    try {
      planned = await planWithOpenRouter({
        prompt,
        apiKey,
        model,
        guildName: guild.name,
        channels,
        roles,
      });
      planner = 'openrouter';
      activeModel = model;
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : 'OpenRouter request failed.';
      pushLog('host', `OpenRouter planner failed (${fallbackReason}); falling back to local parser.`);
      planned = parseDiscordPrompt(prompt);
    }
  } else {
    planned = parseDiscordPrompt(prompt);
  }

  if (planned.actions.length === 0) {
    return {
      guildId,
      guildName: guild.name,
      summary: planned.summary,
      planner,
      model: activeModel,
      ...(fallbackReason ? { fallbackReason } : {}),
      preview,
      actions: [],
    };
  }

  if (preview) {
    const previewActions: ExecutedPromptAction[] = planned.actions.map((action) => {
      const desc = describeAction(action);
      return {
        type: action.type,
        status: 'planned',
        label: desc.label,
        detail: desc.detail,
      };
    });
    return {
      guildId,
      guildName: guild.name,
      summary: planned.summary,
      planner,
      model: activeModel,
      ...(fallbackReason ? { fallbackReason } : {}),
      preview: true,
      actions: previewActions,
    };
  }

  const results: ExecutedPromptAction[] = [];

  for (const action of planned.actions) {
    try {
      if (action.type === 'create_category') {
        const name = sanitizeDisplayName(action.name || action.targetName || '', 'New Category');
        const existing = findChannelByName(channels, name, true);
        if (existing) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Category "${existing.name}" already exists`,
            detail: 'Reused existing category.',
            targetId: existing.id,
          });
          continue;
        }
        const body: Record<string, unknown> = { name, type: 4 };
        if (action.isPrivate) {
          body.permission_overwrites = [{ id: guildId, type: 0, allow: '0', deny: String(1024) }];
        }
        const created = await discordApiRequest<DiscordChannelRaw>(
          token,
          'POST',
          `/guilds/${guildId}/channels`,
          body
        );
        channels.push(created);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Created category "${created.name}"`,
          detail: action.isPrivate ? 'Private category created.' : 'Category created.',
          targetId: created.id,
        });
        continue;
      }

      if (action.type === 'create_channel') {
        const chTypeKey =
          action.channelType && CHANNEL_TYPE_MAP[action.channelType] !== undefined
            ? action.channelType
            : 'text';
        const discordType = CHANNEL_TYPE_MAP[chTypeKey];
        const rawName = action.name || action.targetName || 'new-channel';
        const name =
          discordType === 2 ? sanitizeDisplayName(rawName, 'Voice Channel') : sanitizeTextChannelName(rawName);
        const body: Record<string, unknown> = { name, type: discordType };

        if (action.categoryName) {
          let parent = findChannelByName(channels, action.categoryName, true);
          if (!parent && action.createCategoryIfMissing) {
            parent = await discordApiRequest<DiscordChannelRaw>(token, 'POST', `/guilds/${guildId}/channels`, {
              name: sanitizeDisplayName(action.categoryName, 'Category'),
              type: 4,
            });
            channels.push(parent);
          }
          if (parent) body.parent_id = parent.id;
        }
        if (typeof action.topic === 'string' && action.topic.trim() && discordType !== 2) {
          body.topic = action.topic.trim().slice(0, 1024);
        }
        if (
          typeof action.slowmodeSeconds === 'number' &&
          Number.isFinite(action.slowmodeSeconds) &&
          discordType !== 2
        ) {
          body.rate_limit_per_user = Math.max(0, Math.min(21600, Math.round(action.slowmodeSeconds)));
        }
        if (typeof action.nsfw === 'boolean' && discordType !== 2) {
          body.nsfw = action.nsfw;
        }
        if (action.isPrivate) {
          body.permission_overwrites = [{ id: guildId, type: 0, allow: '0', deny: String(1024) }];
        }

        const created = await discordApiRequest<DiscordChannelRaw>(
          token,
          'POST',
          `/guilds/${guildId}/channels`,
          body
        );
        channels.push(created);
        const parentNote = body.parent_id
          ? ` under "${channels.find((c) => c.id === body.parent_id)?.name || action.categoryName}"`
          : '';
        results.push({
          type: action.type,
          status: 'ok',
          label: `Created ${chTypeKey} channel ${discordType === 2 ? created.name : `#${created.name}`}`,
          detail: `Created${parentNote}${action.isPrivate ? ' (private)' : ''}.`,
          targetId: created.id,
        });
        continue;
      }

      if (action.type === 'move_channel') {
        const target = findChannelByName(channels, action.targetName || action.name || '');
        if (!target || target.type === 4) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Move "${action.targetName || action.name || 'unknown'}"`,
            detail: 'Matching non-category channel not found.',
          });
          continue;
        }
        const catName = action.categoryName || '';
        let parent = catName ? findChannelByName(channels, catName, true) : undefined;
        if (!parent && catName && action.createCategoryIfMissing !== false) {
          parent = await discordApiRequest<DiscordChannelRaw>(token, 'POST', `/guilds/${guildId}/channels`, {
            name: sanitizeDisplayName(catName, 'Category'),
            type: 4,
          });
          channels.push(parent);
        }
        if (!parent) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Move "${target.name}"`,
            detail: `Target category "${catName}" not found.`,
          });
          continue;
        }
        const patch: Record<string, unknown> = { parent_id: parent.id };
        if (typeof action.position === 'number' && Number.isFinite(action.position)) {
          patch.position = Math.max(0, Math.min(200, Math.round(action.position)));
        }
        const updated = await discordApiRequest<DiscordChannelRaw>(token, 'PATCH', `/channels/${target.id}`, patch);
        Object.assign(target, updated);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Moved "${target.name}" → "${parent.name}"`,
          detail: typeof patch.position === 'number' ? `Set position ${patch.position}.` : 'Organized into category.',
          targetId: target.id,
        });
        continue;
      }

      if (action.type === 'rename_channel') {
        const target = findChannelByName(channels, action.targetName || '');
        if (!target) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Rename "${action.targetName || 'unknown'}"`,
            detail: 'Matching channel or category not found.',
          });
          continue;
        }
        const rawNew = action.name || '';
        const newName =
          target.type === 2 || target.type === 4
            ? sanitizeDisplayName(rawNew, target.name)
            : sanitizeTextChannelName(rawNew);
        const updated = await discordApiRequest<DiscordChannelRaw>(token, 'PATCH', `/channels/${target.id}`, {
          name: newName,
        });
        target.name = updated.name;
        results.push({
          type: action.type,
          status: 'ok',
          label: `Renamed to "${updated.name}"`,
          detail: `Updated channel ID ${updated.id}.`,
          targetId: updated.id,
        });
        continue;
      }

      if (action.type === 'update_channel') {
        const target = findChannelByName(channels, action.targetName || action.name || '');
        if (!target) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Update "${action.targetName || action.name || 'unknown'}"`,
            detail: 'Matching channel not found.',
          });
          continue;
        }
        const patch: Record<string, unknown> = {};
        if (typeof action.topic === 'string' && target.type !== 2 && target.type !== 4) {
          patch.topic = action.topic.trim().slice(0, 1024);
        }
        if (
          typeof action.slowmodeSeconds === 'number' &&
          Number.isFinite(action.slowmodeSeconds) &&
          target.type !== 2 &&
          target.type !== 4
        ) {
          patch.rate_limit_per_user = Math.max(0, Math.min(21600, Math.round(action.slowmodeSeconds)));
        }
        if (typeof action.nsfw === 'boolean' && target.type !== 2 && target.type !== 4) {
          patch.nsfw = action.nsfw;
        }
        if (typeof action.position === 'number' && Number.isFinite(action.position)) {
          patch.position = Math.max(0, Math.min(200, Math.round(action.position)));
        }
        if (action.categoryName && target.type !== 4) {
          const parent = findChannelByName(channels, action.categoryName, true);
          if (parent) patch.parent_id = parent.id;
        }
        if (typeof action.isPrivate === 'boolean') {
          patch.permission_overwrites = action.isPrivate
            ? [{ id: guildId, type: 0, allow: '0', deny: String(1024) }]
            : [];
        }
        if (Object.keys(patch).length === 0) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Update "${target.name}"`,
            detail: 'No supported channel settings specified.',
          });
          continue;
        }
        const updated = await discordApiRequest<DiscordChannelRaw>(token, 'PATCH', `/channels/${target.id}`, patch);
        Object.assign(target, updated);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Updated "${target.name}"`,
          detail: `Applied: ${Object.keys(patch).join(', ')}.`,
          targetId: target.id,
        });
        continue;
      }

      if (action.type === 'delete_channel') {
        const target = findChannelByName(channels, action.targetName || action.name || '');
        if (!target) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Delete "${action.targetName || action.name || 'unknown'}"`,
            detail: 'Matching channel or category not found.',
          });
          continue;
        }
        await discordApiRequest(token, 'DELETE', `/channels/${target.id}`);
        const idx = channels.findIndex((c) => c.id === target.id);
        if (idx >= 0) channels.splice(idx, 1);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Deleted "${target.name}"`,
          detail: 'Removed from Discord server.',
          targetId: target.id,
        });
        continue;
      }

      if (action.type === 'create_role') {
        const name = sanitizeDisplayName(action.name || action.targetName || '', 'New Role');
        const body: Record<string, unknown> = {
          name,
          hoist: Boolean(action.hoist),
          mentionable: Boolean(action.mentionable),
        };
        const colorInt = parseHexColorInt(action.colorHex);
        if (colorInt !== undefined) body.color = colorInt;
        const created = await discordApiRequest<DiscordRoleRaw>(token, 'POST', `/guilds/${guildId}/roles`, body);
        roles.push(created);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Created role @${created.name}`,
          detail:
            action.colorHex && colorInt !== undefined ? `Color ${action.colorHex.toUpperCase()}.` : 'Role created.',
          targetId: created.id,
        });
        continue;
      }

      if (action.type === 'rename_role') {
        const target = findRoleByName(roles, action.targetName || '');
        if (!target || target.id === guildId || target.managed) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Update role "${action.targetName || 'unknown'}"`,
            detail: target?.managed ? 'Cannot modify managed bot/integration roles.' : 'Matching role not found.',
          });
          continue;
        }
        const patch: Record<string, unknown> = {};
        if (action.name?.trim()) patch.name = sanitizeDisplayName(action.name, target.name);
        const colorInt = parseHexColorInt(action.colorHex);
        if (colorInt !== undefined) patch.color = colorInt;
        if (typeof action.hoist === 'boolean') patch.hoist = action.hoist;
        if (typeof action.mentionable === 'boolean') patch.mentionable = action.mentionable;
        const updated = await discordApiRequest<DiscordRoleRaw>(
          token,
          'PATCH',
          `/guilds/${guildId}/roles/${target.id}`,
          patch
        );
        Object.assign(target, updated);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Updated role @${updated.name}`,
          detail: `Applied: ${Object.keys(patch).join(', ')}.`,
          targetId: target.id,
        });
        continue;
      }

      if (action.type === 'delete_role') {
        const target = findRoleByName(roles, action.targetName || action.name || '');
        if (!target || target.id === guildId || target.managed) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Delete role "${action.targetName || action.name || 'unknown'}"`,
            detail: target?.managed ? 'Cannot delete managed bot/integration roles.' : 'Matching role not found.',
          });
          continue;
        }
        await discordApiRequest(token, 'DELETE', `/guilds/${guildId}/roles/${target.id}`);
        const idx = roles.findIndex((r) => r.id === target.id);
        if (idx >= 0) roles.splice(idx, 1);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Deleted role @${target.name}`,
          detail: 'Removed from Discord server.',
          targetId: target.id,
        });
        continue;
      }

      if (action.type === 'send_message') {
        const target = findChannelByName(channels, action.targetName || action.name || '');
        if (!target || (target.type !== 0 && target.type !== 5)) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Post message to "${action.targetName || action.name || 'unknown'}"`,
            detail: 'Matching text channel not found.',
          });
          continue;
        }
        const content = (action.messageContent || '').trim().slice(0, 2000);
        const title = (action.messageTitle || '').trim().slice(0, 256);
        if (!content && !title) {
          results.push({
            type: action.type,
            status: 'skipped',
            label: `Post message to #${target.name}`,
            detail: 'Message content was empty.',
          });
          continue;
        }
        const pingEveryone = Boolean(action.mentionEveryone);
        const body: Record<string, unknown> = action.embed
          ? {
              ...(pingEveryone ? { content: '@everyone' } : {}),
              embeds: [
                {
                  ...(title ? { title } : {}),
                  ...(content ? { description: content } : {}),
                  color: 0xb51f32,
                },
              ],
              allowed_mentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
            }
          : {
              content: `${pingEveryone ? '@everyone ' : ''}${title ? `**${title}**\n` : ''}${content}`.trim(),
              allowed_mentions: pingEveryone ? { parse: ['everyone'] } : { parse: [] },
            };
        await discordApiRequest(token, 'POST', `/channels/${target.id}/messages`, body);
        results.push({
          type: action.type,
          status: 'ok',
          label: `Posted message in #${target.name}`,
          detail: action.embed ? 'Sent as formatted embed.' : 'Sent as plain text.',
          targetId: target.id,
        });
        continue;
      }
    } catch (err) {
      results.push({
        type: action.type,
        status: 'error',
        label: action.name || action.targetName || action.type,
        detail: err instanceof Error ? err.message : 'Discord rejected this action.',
      });
    }
  }

  const okCount = results.filter((r) => r.status === 'ok').length;
  pushLog(
    'host',
    `Prompt executed via ${planner}${activeModel ? ` (${activeModel})` : ''} (${okCount}/${results.length} succeeded): ${prompt.slice(0, 100)}`
  );

  return {
    guildId,
    guildName: guild.name,
    summary: planned.summary,
    planner,
    model: activeModel,
    ...(fallbackReason ? { fallbackReason } : {}),
    preview: false,
    actions: results,
  };
}
