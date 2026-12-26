export type PromptActionType =
  | 'create_channel'
  | 'create_category'
  | 'rename_channel'
  | 'update_channel'
  | 'move_channel'
  | 'delete_channel'
  | 'create_role'
  | 'rename_role'
  | 'delete_role'
  | 'send_message';

export interface PlannedAction {
  type: PromptActionType;
  name?: string;
  targetName?: string;
  channelType?: 'text' | 'voice' | 'announcement' | 'forum';
  categoryName?: string;
  createCategoryIfMissing?: boolean;
  position?: number;
  topic?: string;
  slowmodeSeconds?: number;
  nsfw?: boolean;
  isPrivate?: boolean;
  colorHex?: string;
  hoist?: boolean;
  mentionable?: boolean;
  messageTitle?: string;
  messageContent?: string;
  embed?: boolean;
  mentionEveryone?: boolean;
}

export interface PlannedResponse {
  summary: string;
  actions: PlannedAction[];
}

const NAMED_COLORS: Record<string, string> = {
  red: '#E05D5D',
  crimson: '#DC143C',
  blue: '#3B82F6',
  navy: '#1E3A8A',
  blurple: '#5865F2',
  cyan: '#06B6D4',
  aqua: '#00FFFF',
  teal: '#14B8A6',
  green: '#22C55E',
  emerald: '#10B981',
  lime: '#84CC16',
  gold: '#D6AD72',
  yellow: '#EAB308',
  amber: '#F59E0B',
  orange: '#F97316',
  purple: '#A855F7',
  violet: '#8B5CF6',
  indigo: '#6366F1',
  pink: '#EC4899',
  magenta: '#D946EF',
  rose: '#F43F5E',
  white: '#FFFFFF',
  silver: '#C0C0C0',
  gray: '#747A87',
  grey: '#747A87',
  black: '#111827',
};

function stripQuotes(s: string): string {
  return s.trim().replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '').trim();
}

function cleanNameToken(raw: string): string {
  return stripQuotes(raw)
    .replace(/^[#@]+/, '')
    .replace(/\s+(?:channel|channels|category|role|please|pls|bro|now)\s*$/i, '')
    .trim();
}

function parseColorHex(text: string): string | undefined {
  const hexMatch = text.match(/#([0-9a-fA-F]{6})\b/);
  if (hexMatch) return `#${hexMatch[1].toUpperCase()}`;

  const colorPhrase = text.match(/\b(?:color|colour|in)\s+([a-z]+)\b/i);
  if (colorPhrase && NAMED_COLORS[colorPhrase[1].toLowerCase()]) {
    return NAMED_COLORS[colorPhrase[1].toLowerCase()];
  }

  for (const [name, hex] of Object.entries(NAMED_COLORS)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(text)) {
      return hex;
    }
  }
  return undefined;
}

function parseDurationSeconds(text: string): number | undefined {
  const m = text.match(/\b(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)?\b/i);
  if (!m) return undefined;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 0) return undefined;
  const unit = (m[2] || 's').toLowerCase();
  if (unit.startsWith('h')) return Math.min(21600, n * 3600);
  if (unit.startsWith('m')) return Math.min(21600, n * 60);
  return Math.min(21600, n);
}

function detectChannelType(text: string): 'text' | 'voice' | 'announcement' | 'forum' {
  if (/\b(?:voice|vc)\b/i.test(text)) return 'voice';
  if (/\b(?:announcement|announcements|news)\b/i.test(text)) return 'announcement';
  if (/\bforum\b/i.test(text)) return 'forum';
  return 'text';
}

function splitNameList(raw: string): string[] {
  return raw
    .replace(/\b(?:channels?|called|named)\b/gi, '')
    .split(/\s*(?:,|\band\b|&)\s*/i)
    .map((item) => cleanNameToken(item))
    .filter((item) => item.length > 0 && item.length <= 100);
}

function splitClauses(prompt: string): string[] {
  return prompt
    .replace(/\r\n/g, '\n')
    .split(/(?:;|\n+|\s+\bthen\b\s+|\s+\band\s+(?=(?:also\s+)?(?:make|create|add|new|build|rename|change|update|set|move|delete|remove|post|send|say|put)\b))/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function parseSingleClause(clause: string): PlannedAction[] {
  const c = clause.trim().replace(/[.!]+$/, '').trim();
  if (!c) return [];

  const isPrivate = /\b(?:private|staff[- ]only|locked|hidden)\b/i.test(c);
  const mentionEveryone = /\b(?:@everyone|ping\s+everyone|mention\s+everyone)\b/i.test(c);
  const hoist = /\b(?:hoist|hoisted|separate(?:ly)?\s+in\s+sidebar|display\s+separately)\b/i.test(c);
  const mentionable = /\bmentionable\b/i.test(c);

  // 1) Delete role
  const delRole = c.match(/\b(?:delete|remove|rm)\s+(?:the\s+)?role\s+["'`]?@?([^"'`]+?)["'`]?$/i);
  if (delRole) {
    return [{ type: 'delete_role', targetName: stripQuotes(delRole[1]).replace(/^@+/, '').trim() }];
  }

  // 2) Delete channel or category
  const delCh = c.match(
    /\b(?:delete|remove|rm)\s+(?:the\s+)?(?:(?:text|voice|vc|announcement|news|forum)\s+)?(?:channel|category)\s+["'`]?#?([^"'`]+?)["'`]?$/i
  );
  if (delCh) {
    return [{ type: 'delete_channel', targetName: cleanNameToken(delCh[1]) }];
  }
  const delHash = c.match(/\b(?:delete|remove|rm)\s+(?:the\s+)?#([a-z0-9\-_]+)\b/i);
  if (delHash) {
    return [{ type: 'delete_channel', targetName: cleanNameToken(delHash[1]) }];
  }

  // 3) Rename role
  const renRole = c.match(/\brename\s+(?:the\s+)?role\s+["'`]?@?([^"'`]+?)["'`]?\s+(?:to|as|into)\s+["'`]?([^"'`]+?)["'`]?$/i);
  if (renRole) {
    const colorHex = parseColorHex(c);
    return [{ type: 'rename_role', targetName: cleanNameToken(renRole[1]), name: cleanNameToken(renRole[2]), ...(colorHex ? { colorHex } : {}) }];
  }

  // 4) Rename channel / category
  const renCh = c.match(
    /\brename\s+(?:the\s+)?(?:(?:text|voice|vc|announcement|forum)\s+)?(?:channel|category)?\s*["'`]?#?([^"'`]+?)["'`]?\s+(?:to|as|into)\s+["'`]?#?([^"'`]+?)["'`]?$/i
  );
  if (renCh) {
    return [{ type: 'rename_channel', targetName: cleanNameToken(renCh[1]), name: cleanNameToken(renCh[2]) }];
  }

  // 5) Send / post / say message
  if (/^\s*(?:please\s+)?(?:post|send|say|announce|write|message)\b/i.test(c)) {
    const embed = /\bembed\b/i.test(c);
    const titleMatch = c.match(/\b(?:titled|title)\s+["'`]?([^"'`]+?)["'`]?(?:\s+(?:in|to|saying|with|:)|$)/i);
    const messageTitle = titleMatch ? stripQuotes(titleMatch[1]) : undefined;

    // Extract target channel ("in #hello" or "to #hello" or "in channel hello")
    const inChannelMatch = c.match(/\b(?:in|to|into)\s+(?:the\s+)?(?:channel\s+)?#?([a-z0-9\-_]+)(?=\s*(?:$|:|saying|with|that\s+says))/i);
    const targetName = inChannelMatch ? cleanNameToken(inChannelMatch[1]) : undefined;

    // Extract explicit message content
    let messageContent: string | undefined;
    const colonIdx = c.indexOf(':');
    const quotedMatch = c.match(/["'`]([^"'`]+)["'`]/);
    const sayingMatch = c.match(/\b(?:saying|that\s+says|with\s+(?:text|message|body|content))\s+(.+)$/i);
    const sayDirectMatch = c.match(/^\s*(?:please\s+)?say\s+(.+?)\s+(?:in|to)\s+(?:channel\s+)?#?([a-z0-9\-_]+)$/i);

    if (sayDirectMatch) {
      messageContent = stripQuotes(sayDirectMatch[1]);
      return [
        {
          type: 'send_message',
          targetName: cleanNameToken(sayDirectMatch[2]),
          messageContent,
          embed,
          mentionEveryone,
        },
      ];
    } else if (colonIdx !== -1 && colonIdx < c.length - 1) {
      messageContent = stripQuotes(c.slice(colonIdx + 1));
    } else if (sayingMatch) {
      messageContent = stripQuotes(sayingMatch[1]);
    } else if (quotedMatch && (!messageTitle || quotedMatch[1] !== messageTitle)) {
      messageContent = stripQuotes(quotedMatch[1]);
    } else if (/\bwelcome\s+message\b/i.test(c)) {
      messageContent = 'Welcome to the server! Feel free to look around and say hello.';
    } else if (/\bhello\s+message\b/i.test(c)) {
      messageContent = 'Hello everyone!';
    } else if (/\brules?\s+message\b/i.test(c)) {
      messageContent = 'Please be respectful, follow Discord Terms of Service, and keep chats friendly.';
    }

    if (targetName && (messageContent || messageTitle)) {
      return [
        {
          type: 'send_message',
          targetName,
          ...(messageTitle ? { messageTitle } : {}),
          messageContent: messageContent || messageTitle,
          embed,
          mentionEveryone,
        },
      ];
    }
  }

  // 6) Update channel (topic, slowmode, privacy, move, nsfw)
  const setTopic = c.match(/\bset\s+(?:the\s+)?topic\s+(?:of|for|on|in)\s+(?:channel\s+)?#?([a-z0-9\-_]+)\s+to\s+(.+)$/i);
  if (setTopic) {
    return [{ type: 'update_channel', targetName: cleanNameToken(setTopic[1]), topic: stripQuotes(setTopic[2]) }];
  }

  const setSlowmode = c.match(/\bset\s+(?:the\s+)?slowmode\s+(?:of|for|on|in)\s+(?:channel\s+)?#?([a-z0-9\-_]+)\s+to\s+(.+)$/i);
  if (setSlowmode) {
    const secs = /\boff|none|disable|0\b/i.test(setSlowmode[2]) ? 0 : parseDurationSeconds(setSlowmode[2]);
    if (secs !== undefined) {
      return [{ type: 'update_channel', targetName: cleanNameToken(setSlowmode[1]), slowmodeSeconds: secs }];
    }
  }

  const moveCh = c.match(/\bmove\s+(?:channel\s+)?#?([a-z0-9\-_]+)\s+(?:to|into|under)\s+(?:category\s+)?["'`]?([^"'`]+?)["'`]?$/i);
  if (moveCh) {
    return [{ type: 'move_channel', targetName: cleanNameToken(moveCh[1]), categoryName: cleanNameToken(moveCh[2]), createCategoryIfMissing: true }];
  }

  const makePrivacy = c.match(
    /\bmake\s+(?:the\s+)?(?:channel\s+)?#?(?!a\b|an\b|the\b|me\b|new\b)([a-z0-9\-_]+)\s+(private|public|nsfw|sfw)$/i
  );
  if (makePrivacy) {
    const mode = makePrivacy[2].toLowerCase();
    if (mode === 'private' || mode === 'public') {
      return [{ type: 'update_channel', targetName: cleanNameToken(makePrivacy[1]), isPrivate: mode === 'private' }];
    }
    return [{ type: 'update_channel', targetName: cleanNameToken(makePrivacy[1]), nsfw: mode === 'nsfw' }];
  }

  // 7) Update / recolor role
  const recolorRole = c.match(/\b(?:set|change|update)\s+(?:the\s+)?role\s+["'`]?@?([^"'`]+?)["'`]?\s+(?:color|colour)\s+(?:to\s+)?(.+)$/i);
  if (recolorRole) {
    const colorHex = parseColorHex(recolorRole[2]);
    if (colorHex) {
      return [{ type: 'rename_role', targetName: stripQuotes(recolorRole[1]).replace(/^@+/, '').trim(), colorHex }];
    }
  }

  // 8) Create category (with optional nested channels!)
  const catWithChannels =
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:private\s+|staff[- ]only\s+)?category\s+(?:called\s+|named\s+)?["'`]?([^"'`]+?)["'`]?\s+with\s+(.+)$/i
    ) ||
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:private\s+|staff[- ]only\s+)?["'`]?([^"'`]+?)["'`]?\s+category\s+with\s+(.+)$/i
    );
  if (catWithChannels) {
    const catName = cleanNameToken(catWithChannels[1]);
    const listPart = catWithChannels[2].trim();
    const actions: PlannedAction[] = [{ type: 'create_category', name: catName, isPrivate }];
    const channelNames = splitNameList(listPart);
    for (const rawItem of channelNames) {
      const explicitType = /\b(?:voice|vc)\b/i.test(rawItem)
        ? 'voice'
        : /\b(?:announcement|announcements)\b/i.test(rawItem)
          ? 'announcement'
          : /\bforum\b/i.test(rawItem)
            ? 'forum'
            : 'text';
      const cleanedItem = rawItem.replace(/\b(?:text|voice|vc|announcement|announcements|forum)\b/gi, '').trim();
      if (!cleanedItem) continue;
      actions.push({
        type: 'create_channel',
        channelType: explicitType,
        name: cleanedItem,
        categoryName: catName,
        isPrivate,
      });
    }
    return actions;
  }

  const catOnly =
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:private\s+|staff[- ]only\s+)?category\s+(?:called\s+|named\s+)?["'`]?([^"'`]+?)["'`]?$/i
    ) ||
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:private\s+|staff[- ]only\s+)?["'`]?([^"'`]+?)["'`]?\s+category$/i
    );
  if (catOnly) {
    return [{ type: 'create_category', name: cleanNameToken(catOnly[1]), isPrivate }];
  }

  // 9) Create role ("create role VIP ..." or "add a VIP role ...")
  const createRole =
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:(?:hoisted|mentionable|colored)\s+)*role\s+(?:called\s+|named\s+)?["'`]?@?([^"'`]+?)["'`]?(?:\s+(?:with|in|color|colour|hoisted|mentionable).*)?$/i
    ) ||
    c.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+)?(?:(?:hoisted|mentionable|colored)\s+)*["'`]?@?([^"'`]+?)["'`]?\s+role(?:\s+(?:with|in|color|colour|hoisted|mentionable).*)?$/i
    );
  if (createRole) {
    let roleName = stripQuotes(createRole[1]).replace(/^@+/, '').trim();
    roleName = roleName.replace(/\s+(?:with|in|color|colour|hoist|hoisted|mentionable)\b.*$/i, '').trim();
    if (roleName) {
      const colorHex = parseColorHex(c);
      return [
        {
          type: 'create_role',
          name: roleName,
          ...(colorHex ? { colorHex } : {}),
          hoist,
          mentionable,
        },
      ];
    }
  }

  // 10) Create channel(s)
  const createVerb = /\b(?:make|create|add|build|new|setup)\b/i.test(c);
  if (createVerb && /\b(?:channel|channels|vc|chat)\b/i.test(c)) {
    // Check optional parent category ("under Gaming" / "in category Gaming" / "in Gaming")
    let categoryName: string | undefined;
    let working = c;
    const underMatch = working.match(/\s+\b(?:under|inside|in)\s+(?:the\s+)?(?:category\s+)?["'`]?([^"'`]+?)["'`]?$/i);
    if (underMatch && !/\b(?:color|colour|topic|slowmode)\b/i.test(underMatch[1])) {
      categoryName = cleanNameToken(underMatch[1]);
      working = working.slice(0, underMatch.index).trim();
    }

    // Check optional topic
    let topic: string | undefined;
    const topicMatch = working.match(/\s+\bwith\s+topic\s+["'`]?([^"'`]+?)["'`]?$/i);
    if (topicMatch) {
      topic = stripQuotes(topicMatch[1]);
      working = working.slice(0, topicMatch.index).trim();
    }

    // Check optional slowmode
    let slowmodeSeconds: number | undefined;
    const slowMatch = working.match(/\s+\bwith\s+slowmode\s+(\d+\s*[a-z]*)$/i);
    if (slowMatch) {
      slowmodeSeconds = parseDurationSeconds(slowMatch[1]);
      working = working.slice(0, slowMatch.index).trim();
    }

    const channelType = detectChannelType(working);
    const nsfw = /\bnsfw\b/i.test(working);

    // Pattern A: "make a voice channel called Chill Lounge"
    const calledMatch = working.match(/\b(?:called|named)\s+["'`]?#?([^"'`]+?)["'`]?$/i);
    if (calledMatch) {
      const names = splitNameList(calledMatch[1]);
      return names.map((name) => ({
        type: 'create_channel',
        channelType,
        name,
        ...(categoryName ? { categoryName } : {}),
        ...(topic ? { topic } : {}),
        ...(slowmodeSeconds !== undefined ? { slowmodeSeconds } : {}),
        ...(nsfw ? { nsfw } : {}),
        isPrivate,
      }));
    }

    // Pattern B: "make text channels hello, bye, and rules"
    const multiMatch = working.match(/\bchannels\s+(.+)$/i);
    if (multiMatch) {
      const prefixType = detectChannelType(working.slice(0, multiMatch.index));
      const names = splitNameList(multiMatch[1]);
      return names.map((name) => ({
        type: 'create_channel',
        channelType: prefixType,
        name,
        ...(categoryName ? { categoryName } : {}),
        isPrivate,
      }));
    }

    // Pattern C: "make a hello text channel" / "create a private mod-chat channel"
    const beforeChannelMatch = working.match(
      /\b(?:make|create|add|build|new)\s+(?:a\s+|an\s+|the\s+|me\s+)?(?:(?:private|public|staff[- ]only|locked|nsfw|text|voice|vc|announcement|announcements|news|forum)\s+)*#?([^"'`]+?)\s+(?:(?:text|voice|vc|announcement|announcements|news|forum)\s+)?(?:channel|vc|chat)$/i
    );
    if (beforeChannelMatch) {
      const name = cleanNameToken(beforeChannelMatch[1]);
      if (name) {
        return [
          {
            type: 'create_channel',
            channelType,
            name,
            ...(categoryName ? { categoryName } : {}),
            ...(topic ? { topic } : {}),
            ...(slowmodeSeconds !== undefined ? { slowmodeSeconds } : {}),
            ...(nsfw ? { nsfw } : {}),
            isPrivate,
          },
        ];
      }
    }

    // Pattern D: "make a text channel hello"
    const afterChannelMatch = working.match(
      /\b(?:text|voice|vc|announcement|announcements|news|forum)?\s*channel\s+["'`]?#?([^"'`]+?)["'`]?$/i
    );
    if (afterChannelMatch) {
      const name = cleanNameToken(afterChannelMatch[1]);
      if (name) {
        return [
          {
            type: 'create_channel',
            channelType,
            name,
            ...(categoryName ? { categoryName } : {}),
            ...(topic ? { topic } : {}),
            ...(slowmodeSeconds !== undefined ? { slowmodeSeconds } : {}),
            ...(nsfw ? { nsfw } : {}),
            isPrivate,
          },
        ];
      }
    }
  }

  return [];
}

export function parseDiscordPrompt(prompt: string): PlannedResponse {
  const clauses = splitClauses(prompt);
  const actions: PlannedAction[] = [];

  for (const clause of clauses) {
    const parsed = parseSingleClause(clause);
    actions.push(...parsed);
    if (actions.length >= 30) break;
  }

  const capped = actions.slice(0, 30);
  if (capped.length === 0) {
    return {
      summary:
        'Could not match a command. Try phrases like "move #support under SUPPORT", "create a Gaming category with general and clips channels", "add a VIP role with color #B51F32", or "post a welcome message in #hello".',
      actions: [],
    };
  }

  const summaryParts = capped.map((a) => {
    if (a.type === 'create_channel') return `create ${a.channelType || 'text'} channel "${a.name}"`;
    if (a.type === 'create_category') return `create category "${a.name}"`;
    if (a.type === 'rename_channel') return `rename "${a.targetName}" to "${a.name}"`;
    if (a.type === 'update_channel') return `update "${a.targetName}"`;
    if (a.type === 'move_channel') return `move "${a.targetName}" to "${a.categoryName}"`;
    if (a.type === 'delete_channel') return `delete "${a.targetName}"`;
    if (a.type === 'create_role') return `create role "@${a.name}"`;
    if (a.type === 'rename_role') return `update role "@${a.targetName}"`;
    if (a.type === 'delete_role') return `delete role "@${a.targetName}"`;
    if (a.type === 'send_message') return `post message in #${a.targetName}`;
    return a.type;
  });

  const summary =
    summaryParts.length === 1
      ? `Planned: ${summaryParts[0]}.`
      : `Planned ${summaryParts.length} actions: ${summaryParts.slice(0, 4).join(', ')}${summaryParts.length > 4 ? '...' : ''}.`;

  return { summary, actions: capped };
}
