import type { Router, Response } from 'express';
import { fortressStore } from '../db/fortress-store.ts';
import type { AuthenticatedRequest, createRateLimiter } from './auth.ts';
import {
  enqueueBridgeCommand,
  listBridgeSessions,
  MAX_EXECUTE_LUA_BYTES,
  waitForBridgeCommandResult,
} from './rbx-bridge.ts';

export interface UiLibrarySpec {
  id: 'rayfield' | 'orion' | 'fluent' | 'windui' | 'naero_minimal';
  name: string;
  tagline: string;
  loadPattern: string;
  styleNote: string;
}

export const UI_LIBRARIES: UiLibrarySpec[] = [
  {
    id: 'rayfield',
    name: 'Rayfield',
    tagline: 'Modern tabbed hub with built-in notifications & config saving',
    loadPattern: 'local Rayfield = loadstring(game:HttpGet("https://sirius.menu/rayfield"))()',
    styleNote: 'Use Rayfield:CreateWindow, Window:CreateTab, Tab:CreateToggle / CreateSlider / CreateButton, and Rayfield:Notify.',
  },
  {
    id: 'orion',
    name: 'Orion Library',
    tagline: 'Lightweight classic executor UI with crisp tabs and toggles',
    loadPattern: 'local OrionLib = loadstring(game:HttpGet("https://raw.githubusercontent.com/shlexware/Orion/main/source"))()',
    styleNote: 'Use OrionLib:MakeWindow, Window:MakeTab, Tab:AddToggle / AddSlider / AddButton, and OrionLib:Init().',
  },
  {
    id: 'fluent',
    name: 'Fluent',
    tagline: 'Sleek acrylic Windows-inspired interface with smooth controls',
    loadPattern: 'local Fluent = loadstring(game:HttpGet("https://github.com/dawid-scripts/Fluent/releases/latest/download/main.lua"))()',
    styleNote: 'Use Fluent:CreateWindow, Window:AddTab, Tabs.Main:AddToggle / AddSlider / AddButton, and Fluent:Notify.',
  },
  {
    id: 'windui',
    name: 'WindUI',
    tagline: 'Minimal dark rounded hub with fast rendering & clean layout',
    loadPattern: 'local WindUI = loadstring(game:HttpGet("https://github.com/Footagesus/WindUI/releases/latest/download/main.lua"))()',
    styleNote: 'Use WindUI:CreateWindow, Window:Tab, Tab:Toggle / Slider / Button, and WindUI:Notify.',
  },
  {
    id: 'naero_minimal',
    name: 'Naero Minimal UI',
    tagline: 'Self-contained dark ScreenGui with zero external dependencies',
    loadPattern: '-- Built-in ScreenGui (no external HttpGet required)',
    styleNote: 'Build a clean draggable dark ScreenGui (#0F1016 background, #41474C UIStroke, #F2F1ED text, rounded UICorner) with tabs, toggle switches, buttons, and a close button.',
  },
];

interface ResolvedAiConfig {
  provider: 'openai' | 'openrouter';
  apiUrl: string;
  apiKey: string;
  model: string;
}

async function resolveAiConfig(): Promise<ResolvedAiConfig | null> {
  const openAiEnv = (process.env['OPENAI_API_KEY'] || '').trim();
  const openAiModelEnv = (process.env['OPENAI_MODEL'] || '').trim();
  if (openAiEnv) {
    return {
      provider: 'openai',
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      apiKey: openAiEnv,
      model: openAiModelEnv || 'gpt-4o-mini',
    };
  }
  const openAiVault = await fortressStore
    .getUnsealedIntegrationSecret('custom', 'OPENAI_API_KEY')
    .catch(() => null);
  if (openAiVault && openAiVault.trim()) {
    const vaultModel = await fortressStore
      .getUnsealedIntegrationSecret('custom', 'OPENAI_MODEL')
      .catch(() => null);
    return {
      provider: 'openai',
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      apiKey: openAiVault.trim(),
      model: openAiModelEnv || vaultModel?.trim() || 'gpt-4o-mini',
    };
  }

  const openRouterEnv = (process.env['OPENROUTER_API_KEY'] || '').trim();
  const openRouterModelEnv = (process.env['OPENROUTER_MODEL'] || '').trim();
  if (openRouterEnv) {
    return {
      provider: 'openrouter',
      apiUrl: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterEnv,
      model: openRouterModelEnv || 'openai/gpt-4o-mini',
    };
  }
  const openRouterVault = await fortressStore
    .getUnsealedIntegrationSecret('custom', 'OPENROUTER_API_KEY')
    .catch(() => null);
  if (openRouterVault && openRouterVault.trim()) {
    const vaultModel = await fortressStore
      .getUnsealedIntegrationSecret('custom', 'OPENROUTER_MODEL')
      .catch(() => null);
    return {
      provider: 'openrouter',
      apiUrl: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterVault.trim(),
      model: openRouterModelEnv || vaultModel?.trim() || 'openai/gpt-4o-mini',
    };
  }

  return null;
}

async function callChatCompletion(
  cfg: ResolvedAiConfig,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  options?: { jsonMode?: boolean; maxTokens?: number; temperature?: number }
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const body: Record<string, unknown> = {
      model: cfg.model,
      messages,
      temperature: options?.temperature ?? 0.35,
      max_tokens: options?.maxTokens ?? 3200,
    };
    if (options?.jsonMode) {
      body.response_format = { type: 'json_object' };
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    if (cfg.provider === 'openrouter') {
      headers['HTTP-Referer'] = process.env['APP_URL'] || 'https://naero.cyou';
      headers['X-Title'] = 'Naero Fortress Roblox Editor';
    }
    const res = await fetch(cfg.apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    } | null;
    if (!res.ok) {
      return {
        ok: false,
        error: data?.error?.message || `${cfg.provider.toUpperCase()} API returned HTTP ${res.status}.`,
      };
    }
    const text = data?.choices?.[0]?.message?.content?.trim() || '';
    if (!text) {
      return { ok: false, error: 'AI returned an empty response.' };
    }
    return { ok: true, text };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort ? 'AI request timed out after 45 seconds.' : 'Failed to reach AI provider.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:lua|luau)?\s*\n([\s\S]*?)\n```$/i);
  return match ? match[1].trim() : trimmed;
}

function trimStructureForPrompt(structure: unknown): string {
  try {
    const raw = JSON.stringify(structure ?? {});
    return raw.length > 22_000 ? `${raw.slice(0, 22_000)}... [truncated]` : raw;
  } catch {
    return '{}';
  }
}

export function registerRbxBridgeEditorRoutes(
  router: Router,
  adminMutationLimiter: ReturnType<typeof createRateLimiter>
): void {
  router.get('/rbx-bridge/editor/status', async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const cfg = await resolveAiConfig();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        aiConfigured: Boolean(cfg),
        provider: cfg?.provider ?? null,
        model: cfg?.model ?? null,
        uiLibraries: UI_LIBRARIES,
      });
    } catch {
      res.status(500).json({ error: 'Unable to check Roblox Editor status.' });
    }
  });

  router.post(
    '/rbx-bridge/editor/verify-session',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const targetPlaceId = Number(body.placeId) > 0 ? Math.floor(Number(body.placeId)) : null;
        const targetName = typeof body.gameName === 'string' ? body.gameName.trim().toLowerCase() : '';
        const sessions = await listBridgeSessions('connected');
        const nativeSessions = sessions.filter((s) => s.source === 'native_handshake');

        if (nativeSessions.length === 0) {
          res.json({
            verified: false,
            reason: 'no_session',
            message: 'No active Roblox executor session is connected yet. Join the game and run your RBX Bridge loadstring.',
            session: null,
          });
          return;
        }

        const matched = nativeSessions.find((s) => {
          if (targetPlaceId && s.placeId === targetPlaceId) return true;
          if (!targetPlaceId && targetName && (s.gameName || '').toLowerCase().includes(targetName)) return true;
          return false;
        });

        if (matched) {
          res.json({
            verified: true,
            reason: 'matched',
            message: `Verified in ${matched.gameName || `Place ${matched.placeId}`} using ${matched.executorName || 'Unknown executor'}.`,
            session: matched,
          });
          return;
        }

        const current = nativeSessions[0];
        if (!targetPlaceId && !targetName) {
          res.json({
            verified: true,
            reason: 'any_connected',
            message: `Connected to ${current.gameName || `Place ${current.placeId}`} using ${current.executorName || 'Unknown executor'}.`,
            session: current,
          });
          return;
        }

        res.json({
          verified: false,
          reason: 'wrong_game',
          message: `You are connected, but currently in "${current.gameName || `Place ${current.placeId}`}" (${current.placeId ?? 'unknown'}) instead of the selected game (${targetPlaceId ?? targetName}).`,
          session: current,
        });
      } catch {
        res.status(500).json({ error: 'Unable to verify game session.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/editor/explore',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : undefined;
        const maxDepth = Math.max(1, Math.min(4, Number(body.maxDepth) || 3));
        const maxNodes = Math.max(40, Math.min(260, Number(body.maxNodes) || 180));

        const queued = await enqueueBridgeCommand({
          sessionId,
          action: 'explore_game',
          args: { maxDepth, maxNodes },
          actorLabel: req.currentUser?.displayUsername || 'Fortress Editor',
        });
        if (!queued.ok) {
          res.status(409).json({ ok: false, error: queued.error });
          return;
        }
        const settled = await waitForBridgeCommandResult(queued.command.id, 12_000);
        if (!settled || settled.status !== 'completed') {
          res.status(504).json({
            ok: false,
            error:
              settled?.error ||
              'Timed out waiting for the Roblox client to return the game structure. Confirm the Naero loader is still running.',
          });
          return;
        }
        res.json({ ok: true, structure: settled.result, commandId: settled.id });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to explore game structure.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/editor/analyze',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cfg = await resolveAiConfig();
        if (!cfg) {
          res.status(503).json({
            ok: false,
            error: 'Set OPENAI_API_KEY (or OPENROUTER_API_KEY) on the server to analyze game structure with AI.',
          });
          return;
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const structure = body.structure;
        if (!structure || typeof structure !== 'object') {
          res.status(400).json({ ok: false, error: 'Explore the game first so structure data is available.' });
          return;
        }
        const gameName = typeof body.gameName === 'string' ? body.gameName.slice(0, 120) : 'Roblox Game';
        const userGoal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 400) : '';

        const ai = await callChatCompletion(
          cfg,
          [
            {
              role: 'system',
              content:
                'You are a senior Roblox Luau tooling engineer analyzing a real scanned game hierarchy. ' +
                'Return strictly valid JSON with shape: ' +
                '{ "summary": string, "highlights": string[], "features": Array<{ "id": string, "name": string, "category": string, "description": string, "controlType": "toggle" | "button" | "slider", "testCode": string, "featureCode": string }> }. ' +
                'Propose 5 to 8 practical, safe, client-side quality-of-life, telemetry, ESP/highlighter, movement, or UI-utility features grounded ONLY in objects/services/remotes/tools actually present in the provided structure. ' +
                'For each feature: "testCode" must be a short, safe Luau snippet that verifies the needed services/objects exist and executes cleanly without freezing or breaking the game, returning a short status string. ' +
                '"featureCode" should be clean modular Luau ready to wire into a script hub callback.',
            },
            {
              role: 'user',
              content:
                `Game: ${gameName}\n` +
                (userGoal ? `User notes: ${userGoal}\n` : '') +
                `Explored structure JSON:\n${trimStructureForPrompt(structure)}`,
            },
          ],
          { jsonMode: true, maxTokens: 2800, temperature: 0.3 }
        );

        if (!ai.ok) {
          res.status(502).json({ ok: false, error: ai.error });
          return;
        }

        let parsed: { summary?: string; highlights?: string[]; features?: unknown[] };
        try {
          parsed = JSON.parse(ai.text);
        } catch {
          res.status(502).json({ ok: false, error: 'AI returned invalid JSON analysis. Try again.' });
          return;
        }

        const features = Array.isArray(parsed.features)
          ? parsed.features.slice(0, 10).map((f, idx) => {
              const rec = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
              return {
                id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 48) : `feat_${idx + 1}`,
                name: typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : `Feature ${idx + 1}`,
                category: typeof rec.category === 'string' ? rec.category.trim().slice(0, 40) : 'Utility',
                description: typeof rec.description === 'string' ? rec.description.trim().slice(0, 260) : '',
                controlType:
                  rec.controlType === 'button' || rec.controlType === 'slider' ? rec.controlType : 'toggle',
                testCode: typeof rec.testCode === 'string' ? rec.testCode.trim().slice(0, 8000) : '',
                featureCode: typeof rec.featureCode === 'string' ? rec.featureCode.trim().slice(0, 12000) : '',
                testStatus: 'untested' as const,
                testOutput: null as string | null,
              };
            })
          : [];

        res.json({
          ok: true,
          provider: cfg.provider,
          model: cfg.model,
          summary: typeof parsed.summary === 'string' ? parsed.summary : 'Game structure analyzed.',
          highlights: Array.isArray(parsed.highlights)
            ? parsed.highlights.filter((x): x is string => typeof x === 'string').slice(0, 8)
            : [],
          features,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to analyze game structure.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/editor/test-feature',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : undefined;
        if (!code) {
          res.status(400).json({ ok: false, error: 'Feature test code is required.' });
          return;
        }
        const codeBytes = Buffer.byteLength(code, 'utf8');
        if (codeBytes > MAX_EXECUTE_LUA_BYTES) {
          res.status(413).json({ ok: false, error: 'Test code exceeds 20 MB limit.' });
          return;
        }

        const queued = await enqueueBridgeCommand({
          sessionId,
          action: 'execute_lua',
          args: { code },
          actorLabel: req.currentUser?.displayUsername || 'Fortress Feature Tester',
        });
        if (!queued.ok) {
          res.status(409).json({ ok: false, error: queued.error });
          return;
        }
        const waitMs = codeBytes > 256 * 1024 ? 30_000 : 12_000;
        const settled = await waitForBridgeCommandResult(queued.command.id, waitMs);
        if (!settled) {
          res.status(504).json({ ok: false, passed: false, error: 'Command expired before result.' });
          return;
        }
        if (settled.status !== 'completed') {
          res.json({
            ok: true,
            passed: false,
            status: settled.status,
            output: null,
            error: settled.error || 'No response from executor within timeout.',
          });
          return;
        }
        const resultObj = settled.result as { output?: unknown } | null;
        res.json({
          ok: true,
          passed: true,
          status: 'completed',
          output: resultObj && resultObj.output !== undefined ? String(resultObj.output) : 'OK',
          error: null,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to test feature in executor.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/editor/run-script',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const code = typeof body.code === 'string' ? body.code : '';
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : undefined;
        if (!code.trim()) {
          res.status(400).json({ ok: false, error: 'Script code is empty.' });
          return;
        }
        const codeBytes = Buffer.byteLength(code, 'utf8');
        if (codeBytes > MAX_EXECUTE_LUA_BYTES) {
          res.status(413).json({ ok: false, error: 'Script exceeds 20 MB limit.' });
          return;
        }
        const queued = await enqueueBridgeCommand({
          sessionId,
          action: 'execute_lua',
          args: { code },
          actorLabel: req.currentUser?.displayUsername || 'Fortress Roblox Editor',
        });
        if (!queued.ok) {
          res.status(409).json({ ok: false, error: queued.error });
          return;
        }
        const waitMs = codeBytes > 256 * 1024 ? 30_000 : 12_000;
        const settled = await waitForBridgeCommandResult(queued.command.id, waitMs);
        if (!settled || settled.status !== 'completed') {
          res.json({
            ok: true,
            ran: false,
            output: null,
            error: settled?.error || 'Timed out waiting for executor result.',
          });
          return;
        }
        const resultObj = settled.result as { output?: unknown } | null;
        res.json({
          ok: true,
          ran: true,
          output: resultObj && resultObj.output !== undefined ? String(resultObj.output) : 'Executed successfully',
          error: null,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to run script in executor.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/editor/generate',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cfg = await resolveAiConfig();
        if (!cfg) {
          res.status(503).json({
            ok: false,
            error: 'Set OPENAI_API_KEY (or OPENROUTER_API_KEY) on the server to generate the script hub.',
          });
          return;
        }
        const body = (req.body ?? {}) as Record<string, unknown>;
        const uiLibId = String(body.uiLibrary || 'rayfield');
        const uiLib = UI_LIBRARIES.find((u) => u.id === uiLibId) ?? UI_LIBRARIES[0];
        const gameName = typeof body.gameName === 'string' ? body.gameName.slice(0, 120) : 'Roblox Game';
        const placeId = Number(body.placeId) > 0 ? Math.floor(Number(body.placeId)) : null;
        const hubTitle = typeof body.hubTitle === 'string' && body.hubTitle.trim() ? body.hubTitle.trim().slice(0, 80) : `Naero · ${gameName}`;
        const features = Array.isArray(body.features) ? body.features.slice(0, 15) : [];
        if (features.length === 0) {
          res.status(400).json({ ok: false, error: 'Select at least one feature before generating the script hub.' });
          return;
        }

        const ai = await callChatCompletion(
          cfg,
          [
            {
              role: 'system',
              content:
                'You are a senior Roblox Luau script-hub architect. Output ONLY valid, clean, runnable Luau source code with NO markdown code fences or prose explanations. ' +
                'Include safe pcall guards around service/instance lookups, clean connection cleanup on close/re-execute, proper Luau comments, and wire every selected feature neatly into tabs inside the requested UI library.',
            },
            {
              role: 'user',
              content:
                `Build a complete Roblox Luau Script Hub file.\n` +
                `Hub title: ${hubTitle}\n` +
                `Target game: ${gameName}${placeId ? ` (PlaceId: ${placeId})` : ''}\n` +
                `UI library: ${uiLib.name}\n` +
                `Loader snippet: ${uiLib.loadPattern}\n` +
                `Library style guidance: ${uiLib.styleNote}\n\n` +
                `Features to include (with their tested status and reference code):\n${JSON.stringify(features, null, 2)}\n\n` +
                `Game structure context:\n${trimStructureForPrompt(body.structure)}`,
            },
          ],
          { maxTokens: 4000, temperature: 0.25 }
        );

        if (!ai.ok) {
          res.status(502).json({ ok: false, error: ai.error });
          return;
        }

        const code = stripMarkdownFences(ai.text);
        const slug = gameName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'roblox-hub';

        res.json({
          ok: true,
          provider: cfg.provider,
          model: cfg.model,
          uiLibrary: uiLib.id,
          filename: `naero-${slug}-${uiLib.id}.luau`,
          code,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to generate script hub.' });
      }
    }
  );

  interface GameLookupInfo {
    name: string;
    placeId: number | null;
    universeId: number | null;
    jobId: string | null;
    playerCount: number | null;
    workspaceChildren: number | null;
    executor: string | null;
    creatorName: string | null;
    playing: number | null;
    visits: number | null;
    description: string | null;
  }

  interface PlayerLookupInfo {
    username: string | null;
    displayName: string | null;
    userId: number | null;
    team: string | null;
    health: number | null;
    maxHealth: number | null;
    position: { x: number; y: number; z: number } | null;
  }

  interface ContextCardPayload {
    connected: boolean;
    sessionId: string | null;
    source: 'live_bridge' | 'roblox_api' | 'combined' | 'none';
    fetchedAt: string;
    game: GameLookupInfo | null;
    player: PlayerLookupInfo | null;
    error?: string | null;
  }

  async function fetchRobloxPlaceDetails(placeId: number): Promise<Partial<GameLookupInfo> | null> {
    if (!Number.isFinite(placeId) || placeId <= 0) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const uniRes = await fetch(
        `https://apis.roblox.com/universes/v1/places/${Math.floor(placeId)}/universe`,
        { signal: controller.signal }
      );
      if (!uniRes.ok) return null;
      const uniJson = (await uniRes.json().catch(() => null)) as { universeId?: number } | null;
      const universeId = Number(uniJson?.universeId || 0);
      if (!universeId) return null;
      const gameRes = await fetch(
        `https://games.roblox.com/v1/games?universeIds=${universeId}`,
        { signal: controller.signal }
      );
      if (!gameRes.ok) return { universeId };
      const gameJson = (await gameRes.json().catch(() => null)) as {
        data?: Array<{
          name?: string;
          description?: string;
          playing?: number;
          visits?: number;
          creator?: { name?: string };
        }>;
      } | null;
      const entry = gameJson?.data?.[0];
      if (!entry) return { universeId };
      return {
        universeId,
        name: typeof entry.name === 'string' ? entry.name : undefined,
        description:
          typeof entry.description === 'string'
            ? entry.description.trim().slice(0, 260)
            : null,
        playing: typeof entry.playing === 'number' ? entry.playing : null,
        visits: typeof entry.visits === 'number' ? entry.visits : null,
        creatorName: entry.creator?.name ?? null,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookupLiveContext(
    actorLabel: string,
    requestedSessionId?: string,
    requestedPlaceId?: number | null
  ): Promise<ContextCardPayload> {
    const fetchedAt = new Date().toISOString();
    const sessions = await listBridgeSessions('connected');
    const session = requestedSessionId
      ? sessions.find((s) => s.id === requestedSessionId) ?? sessions[0] ?? null
      : sessions[0] ?? null;

    let game: GameLookupInfo | null = null;
    let player: PlayerLookupInfo | null = null;
    let hasBridgeData = false;
    let hasApiData = false;

    if (session) {
      const [playerQueue, summaryQueue] = await Promise.all([
        enqueueBridgeCommand({
          sessionId: session.id,
          action: 'get_player_info',
          args: {},
          actorLabel,
        }),
        enqueueBridgeCommand({
          sessionId: session.id,
          action: 'get_workspace_summary',
          args: {},
          actorLabel,
        }),
      ]);

      const [playerSettled, summarySettled] = await Promise.all([
        playerQueue.ok ? waitForBridgeCommandResult(playerQueue.command.id, 9_000) : Promise.resolve(null),
        summaryQueue.ok ? waitForBridgeCommandResult(summaryQueue.command.id, 9_000) : Promise.resolve(null),
      ]);

      const pRes =
        playerSettled?.status === 'completed' && playerSettled.result && typeof playerSettled.result === 'object'
          ? (playerSettled.result as Record<string, unknown>)
          : null;
      const sRes =
        summarySettled?.status === 'completed' && summarySettled.result && typeof summarySettled.result === 'object'
          ? (summarySettled.result as Record<string, unknown>)
          : null;

      if (pRes || sRes) hasBridgeData = true;

      const placeIdVal = Number(pRes?.placeId ?? sRes?.placeId ?? session.placeId ?? 0) || null;
      const posRaw = pRes?.position as { x?: unknown; y?: unknown; z?: unknown } | undefined;
      const pos =
        posRaw &&
        typeof posRaw.x === 'number' &&
        typeof posRaw.y === 'number' &&
        typeof posRaw.z === 'number'
          ? {
              x: Math.round(posRaw.x * 10) / 10,
              y: Math.round(posRaw.y * 10) / 10,
              z: Math.round(posRaw.z * 10) / 10,
            }
          : null;

      player = {
        username:
          typeof pRes?.username === 'string'
            ? pRes.username
            : session.robloxUsername ?? null,
        displayName:
          typeof pRes?.displayName === 'string'
            ? pRes.displayName
            : session.robloxUsername ?? null,
        userId:
          typeof pRes?.userId === 'number'
            ? pRes.userId
            : session.robloxUserId ?? null,
        team: typeof pRes?.team === 'string' ? pRes.team : null,
        health: typeof pRes?.health === 'number' ? Math.round(pRes.health) : null,
        maxHealth: typeof pRes?.maxHealth === 'number' ? Math.round(pRes.maxHealth) : null,
        position: pos,
      };

      const apiDetails = placeIdVal ? await fetchRobloxPlaceDetails(placeIdVal) : null;
      if (apiDetails) hasApiData = true;

      game = {
        name:
          (typeof apiDetails?.name === 'string' && apiDetails.name.trim()) ||
          (typeof sRes?.gameName === 'string' && sRes.gameName.trim() && sRes.gameName !== 'Game' ? sRes.gameName : '') ||
          session.gameName ||
          'Roblox Game',
        placeId: placeIdVal,
        universeId: apiDetails?.universeId ?? null,
        jobId: typeof pRes?.jobId === 'string' && pRes.jobId ? pRes.jobId : null,
        playerCount: typeof sRes?.playerCount === 'number' ? sRes.playerCount : null,
        workspaceChildren: typeof sRes?.workspaceChildren === 'number' ? sRes.workspaceChildren : null,
        executor: session.executorName ?? null,
        creatorName: apiDetails?.creatorName ?? null,
        playing: apiDetails?.playing ?? null,
        visits: apiDetails?.visits ?? null,
        description: apiDetails?.description ?? null,
      };

      return {
        connected: true,
        sessionId: session.id,
        source: hasBridgeData && hasApiData ? 'combined' : hasApiData ? 'roblox_api' : 'live_bridge',
        fetchedAt,
        game,
        player,
        error: null,
      };
    }

    if (requestedPlaceId && requestedPlaceId > 0) {
      const apiDetails = await fetchRobloxPlaceDetails(requestedPlaceId);
      if (apiDetails) {
        return {
          connected: false,
          sessionId: null,
          source: 'roblox_api',
          fetchedAt,
          game: {
            name: apiDetails.name || `Place ${requestedPlaceId}`,
            placeId: requestedPlaceId,
            universeId: apiDetails.universeId ?? null,
            jobId: null,
            playerCount: null,
            workspaceChildren: null,
            executor: null,
            creatorName: apiDetails.creatorName ?? null,
            playing: apiDetails.playing ?? null,
            visits: apiDetails.visits ?? null,
            description: apiDetails.description ?? null,
          },
          player: null,
          error: null,
        };
      }
    }

    return {
      connected: false,
      sessionId: null,
      source: 'none',
      fetchedAt,
      game: null,
      player: null,
      error: 'No Roblox client session is connected yet. Execute the MCP loadstring in your game so I can pull your live game and player info.',
    };
  }

  function looksLikeContextQuery(text: string): boolean {
    const lower = text.toLowerCase();
    return (
      /\b(what game|which game|my game|game info|game name|my info|player info|who am i|check (my )?game|confirm (my )?game|show (me )?(my )?(game|info)|am i in|detect game|pull (my )?info|find (my )?game)\b/.test(
        lower
      ) || /\b\d{6,14}\b/.test(lower)
    );
  }

  router.post(
    '/rbx-bridge/mcp-studio/lookup-context',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const sessionId =
          typeof body.sessionId === 'string' && body.sessionId.trim()
            ? body.sessionId.trim()
            : undefined;
        const placeId = Number(body.placeId) > 0 ? Math.floor(Number(body.placeId)) : null;
        const payload = await lookupLiveContext(
          req.currentUser?.displayUsername || 'MCP Studio Context Check',
          sessionId,
          placeId
        );
        res.json({ ok: true, ...payload });
      } catch {
        res.status(500).json({ ok: false, error: 'Could not look up game and player info.' });
      }
    }
  );

  router.post(
    '/rbx-bridge/mcp-studio/chat',
    adminMutationLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cfg = await resolveAiConfig();
        if (!cfg) {
          res.status(503).json({
            ok: false,
            error: 'Set OPENAI_API_KEY (or OPENROUTER_API_KEY) on the server to chat with the MCP Studio AI builder.',
          });
          return;
        }

        const body = (req.body ?? {}) as Record<string, unknown>;
        const message = typeof body.message === 'string' ? body.message.trim() : '';
        if (!message) {
          res.status(400).json({ ok: false, error: 'Message cannot be empty.' });
          return;
        }
        if (message.length > 6000) {
          res.status(400).json({ ok: false, error: 'Message exceeds 6,000 character limit.' });
          return;
        }

        const sessionId =
          typeof body.sessionId === 'string' && body.sessionId.trim()
            ? body.sessionId.trim()
            : undefined;
        const autoTest = body.autoTest === true;
        const uiLibId = String(body.uiLibrary || 'naero_minimal');
        const uiLib = UI_LIBRARIES.find((u) => u.id === uiLibId) ?? UI_LIBRARIES[4];
        const gameName =
          typeof body.gameName === 'string' && body.gameName.trim()
            ? body.gameName.trim().slice(0, 120)
            : null;
        const placeId = Number(body.placeId) > 0 ? Math.floor(Number(body.placeId)) : null;
        const confirmedContext =
          body.confirmedContext && typeof body.confirmedContext === 'object'
            ? (body.confirmedContext as { game?: GameLookupInfo | null; player?: PlayerLookupInfo | null })
            : null;
        const currentCode =
          typeof body.currentCode === 'string' ? body.currentCode.slice(0, 28_000) : '';
        const historyRaw = Array.isArray(body.history) ? body.history : [];
        const history = historyRaw
          .slice(-10)
          .filter(
            (item): item is { role: string; content: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { role?: unknown }).role === 'string' &&
              typeof (item as { content?: unknown }).content === 'string'
          )
          .map((item) => ({
            role: item.role === 'assistant' ? 'assistant' : 'user',
            content: item.content.slice(0, 2400),
          }));

        // Pull live game & player info automatically when the user asks about a game / their info
        const placeIdMatch = message.match(/\b(\d{6,14})\b/);
        const mentionedPlaceId = placeIdMatch ? Number(placeIdMatch[1]) : null;
        let contextCard: ContextCardPayload | null = null;
        if (looksLikeContextQuery(message)) {
          contextCard = await lookupLiveContext(
            req.currentUser?.displayUsername || 'MCP Studio AI',
            sessionId,
            mentionedPlaceId
          );
        }

        const effectiveGame = contextCard?.game ?? confirmedContext?.game ?? null;
        const effectivePlayer = contextCard?.player ?? confirmedContext?.player ?? null;

        const conversationContext = history
          .map((h) => `${h.role.toUpperCase()}: ${h.content}`)
          .join('\n\n');

        const systemPrompt =
          'You are Naero, a sharp, natural, senior Roblox Luau engineer sitting right beside the user in MCP Studio. ' +
          'Tone: talk naturally like a real pro developer — direct, calm, confident, concise, zero robotic filler, zero corporate buzzwords. ' +
          'When they ask to build a script, actually write complete, clean, well-structured, runnable Luau (with clean UI, pcall guards, connection cleanup on close/re-run, and smooth polish). ' +
          'When they ask about a game or their info, naturally read back the real Game Name, Place ID, player count/executor, and their Username/Display Name/User ID/Team/Health/Position if available, and invite them to click Confirm so you can lock it in and build specifically for it. Never invent game info or player stats that are not in the prompt context. ' +
          'Focus on legitimate Roblox Luau scripting, custom UI hubs, developer/debug HUDs, camera/lighting utilities, animation helpers, workspace inspection, and bug fixing — do NOT generate exploits, cheats, or anti-cheat bypasses. If asked for something abusive, decline briefly and naturally and offer a helpful dev/testing alternative. ' +
          'Respond ONLY with a valid JSON object matching this schema:\n' +
          '{\n' +
          '  "reply": "Natural, concise pro developer reply directly answering the user",\n' +
          '  "planTitle": "Short 2-5 word title for this step",\n' +
          '  "doneItems": ["Concrete item built or checked", ...],\n' +
          '  "code": "Full runnable Luau code string, or null if not needed",\n' +
          '  "testCode": "Safe fast Luau smoke-test returning a short summary string via return (...), or null if no test is needed",\n' +
          '  "notes": ["Optional short caveat or next idea"],\n' +
          '  "needsContextConfirm": false\n' +
          '}\n' +
          'Rules: keep testCode under 2 seconds with no infinite blocking loops, always return a string in testCode, and never wrap the outer JSON in markdown fences.';

        const userPrompt =
          `Confirmed context locked: ${confirmedContext?.game ? 'YES' : 'NO'}\n` +
          `Live/Known game info: ${
            effectiveGame
              ? JSON.stringify(effectiveGame)
              : gameName || placeId
                ? JSON.stringify({ name: gameName, placeId })
                : 'None yet'
          }\n` +
          `Live/Known player info: ${effectivePlayer ? JSON.stringify(effectivePlayer) : 'None yet'}\n` +
          `Preferred UI library: ${uiLib.name} (${uiLib.styleNote})\n` +
          (body.structure ? `Explored game structure:\n${trimStructureForPrompt(body.structure)}\n\n` : '') +
          (currentCode ? `Current script buffer:\n${currentCode}\n\n` : '') +
          (conversationContext ? `Recent conversation:\n${conversationContext}\n\n` : '') +
          `User message:\n${message}`;

        const ai = await callChatCompletion(
          cfg,
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          { jsonMode: true, maxTokens: 3800, temperature: 0.42 }
        );

        if (!ai.ok) {
          res.status(502).json({ ok: false, error: ai.error });
          return;
        }

        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(ai.text) as Record<string, unknown>;
        } catch {
          parsed = {
            reply: ai.text.slice(0, 1200),
            planTitle: 'Response',
            doneItems: [],
            code: null,
            testCode: null,
            notes: ['Output was unstructured — ask again if you want runnable Luau.'],
            needsContextConfirm: false,
          };
        }

        // If AI explicitly asks to confirm game/player context and we hadn't looked it up yet, do it now!
        if (parsed.needsContextConfirm === true && !contextCard) {
          contextCard = await lookupLiveContext(
            req.currentUser?.displayUsername || 'MCP Studio AI',
            sessionId,
            mentionedPlaceId
          );
        }

        const reply =
          typeof parsed.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : 'All set — take a look at the script below.';
        const planTitle =
          typeof parsed.planTitle === 'string' && parsed.planTitle.trim()
            ? parsed.planTitle.trim().slice(0, 80)
            : 'Build Step';
        const doneItems = Array.isArray(parsed.doneItems)
          ? parsed.doneItems
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 160))
              .slice(0, 10)
          : [];
        const notes = Array.isArray(parsed.notes)
          ? parsed.notes
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 200))
              .slice(0, 8)
          : [];
        const codeRaw = typeof parsed.code === 'string' && parsed.code.trim() ? parsed.code : null;
        const code = codeRaw ? stripMarkdownFences(codeRaw) : null;
        const testCodeRaw =
          typeof parsed.testCode === 'string' && parsed.testCode.trim() ? parsed.testCode : null;
        const testCode = testCodeRaw ? stripMarkdownFences(testCodeRaw) : null;

        let testResult: {
          attempted: boolean;
          passed: boolean;
          status: 'completed' | 'failed' | 'timeout' | 'skipped';
          output: string | null;
          error: string | null;
          durationMs: number | null;
        } = {
          attempted: false,
          passed: false,
          status: 'skipped',
          output: null,
          error: null,
          durationMs: null,
        };

        const runnableForTest = testCode || null;
        if (autoTest && runnableForTest) {
          const sessions = await listBridgeSessions('connected');
          const hasConnected = sessionId
            ? sessions.some((s) => s.id === sessionId)
            : sessions.length > 0;
          if (!hasConnected) {
            testResult = {
              attempted: false,
              passed: false,
              status: 'skipped',
              output: null,
              error: 'No Roblox client session connected. Run the MCP loadstring to auto-test.',
              durationMs: null,
            };
          } else {
            const started = Date.now();
            const queued = await enqueueBridgeCommand({
              sessionId,
              action: 'execute_lua',
              args: { code: runnableForTest },
              actorLabel: req.currentUser?.displayUsername || 'MCP Studio AI',
            });
            if (!queued.ok) {
              testResult = {
                attempted: true,
                passed: false,
                status: 'failed',
                output: null,
                error: queued.error,
                durationMs: Date.now() - started,
              };
            } else {
              const settled = await waitForBridgeCommandResult(queued.command.id, 12_000);
              const elapsed = Date.now() - started;
              if (!settled) {
                testResult = {
                  attempted: true,
                  passed: false,
                  status: 'timeout',
                  output: null,
                  error: 'Bridge test timed out waiting for the Roblox client.',
                  durationMs: elapsed,
                };
              } else if (settled.status !== 'completed') {
                testResult = {
                  attempted: true,
                  passed: false,
                  status: settled.status === 'failed' ? 'failed' : 'timeout',
                  output: null,
                  error: settled.error || 'Execution failed on the Roblox client.',
                  durationMs: elapsed,
                };
              } else {
                const resultObj = settled.result as { output?: unknown } | null;
                testResult = {
                  attempted: true,
                  passed: true,
                  status: 'completed',
                  output:
                    resultObj && resultObj.output !== undefined
                      ? String(resultObj.output)
                      : 'OK',
                  error: null,
                  durationMs: elapsed,
                };
              }
            }
          }
        }

        res.json({
          ok: true,
          provider: cfg.provider,
          model: cfg.model,
          reply,
          planTitle,
          doneItems,
          code,
          testCode,
          notes,
          testResult,
          contextCard,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Failed to process MCP Studio chat request.' });
      }
    }
  );
}
