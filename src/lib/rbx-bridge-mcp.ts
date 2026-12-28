import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { createRateLimiter, getAuthBaseUrl } from './auth.ts';
import { verifyMcpOAuthAccessToken } from './mcp-oauth.ts';
import {
  disconnectBridgeSessionById,
  enqueueBridgeCommand,
  getBridgeCommand,
  getBridgeStatusSnapshot,
  listBridgeLogs,
  listBridgeSessions,
  MAX_BRIDGE_WAIT_MS,
  MAX_EXECUTE_LUA_BYTES,
  verifyMcpBearerToken,
  waitForBridgeCommandResult,
  type RbxBridgeCommandAction,
} from './rbx-bridge.ts';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const MCP_SERVER_INFO = {
  name: 'naero-rbx-bridge',
  version: '1.0.0',
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-03-26', '2024-11-05']);

const ALLOWED_ACTIONS = new Set<RbxBridgeCommandAction>([
  'ping',
  'get_player_info',
  'get_workspace_summary',
  'explore_game',
  'notify',
  'set_overlay_text',
  'execute_lua',
  'disconnect',
]);

const MCP_TOOLS = [
  {
    name: 'rbx_bridge_status',
    description:
      'Get live Naero RBX Bridge connection status, active session count, heartbeat, uptime, and request metrics.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'rbx_list_sessions',
    description: 'List Roblox client sessions connected through Naero RBX Bridge.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'connected', 'stale', 'disconnected'],
          description: 'Optional status filter.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rbx_get_activity_logs',
    description: 'Retrieve recent RBX Bridge activity events (handshakes, commands, heartbeats, errors).',
    inputSchema: {
      type: 'object',
      properties: {
        level: {
          type: 'string',
          enum: ['all', 'success', 'info', 'warning', 'error'],
          description: 'Optional severity filter.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum number of log entries to return (default 25).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'rbx_send_command',
    description:
      'Send a command to a connected Roblox client session running the Naero RBX Bridge loadstring loader and wait briefly for the response.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Target session ID. Omit to use the most recently active connected session.',
        },
        action: {
          type: 'string',
          enum: [
            'ping',
            'get_player_info',
            'get_workspace_summary',
            'explore_game',
            'notify',
            'set_overlay_text',
            'execute_lua',
            'disconnect',
          ],
          description: 'Action to run on the Roblox client.',
        },
        args: {
          type: 'object',
          description:
            'Action parameters: notify ({ title, text, duration }), set_overlay_text ({ text }), execute_lua ({ code } — up to 20 MB UTF-8).',
        },
        waitForResultMs: {
          type: 'integer',
          minimum: 500,
          maximum: 30000,
          description: 'How long to wait for the Roblox client to return the result (default 8000ms, or 20000ms for large scripts).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'rbx_get_command_result',
    description: 'Check the execution status and result of a previously queued command.',
    inputSchema: {
      type: 'object',
      properties: {
        commandId: {
          type: 'string',
          description: 'Command ID returned by rbx_send_command.',
        },
      },
      required: ['commandId'],
      additionalProperties: false,
    },
  },
  {
    name: 'rbx_disconnect_session',
    description: 'Disconnect a Roblox client session by session ID.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Session ID to disconnect.',
        },
      },
      required: ['sessionId'],
      additionalProperties: false,
    },
  },
];

function toolText(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError,
  };
}

async function handleToolCall(name: string, rawArgs: unknown) {
  const args = rawArgs && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : {};

  switch (name) {
    case 'rbx_bridge_status': {
      const status = await getBridgeStatusSnapshot(true);
      return toolText({
        state: status.state,
        connected: status.connected,
        statusLabel: status.statusLabel,
        activeSessions: status.activeSessions,
        totalSessions: status.totalSessions,
        totalRequests: status.totalRequests,
        successfulRequests: status.successfulRequests,
        failedRequests: status.failedRequests,
        uptimeSeconds: status.uptimeSeconds,
        lastHeartbeatAt: status.lastHeartbeatAt,
        lastCommunicationAt: status.lastCommunicationAt,
      });
    }

    case 'rbx_list_sessions': {
      const statusFilter = typeof args.status === 'string' ? args.status : undefined;
      const sessions = await listBridgeSessions(statusFilter);
      return toolText({ count: sessions.length, sessions });
    }

    case 'rbx_get_activity_logs': {
      const level = typeof args.level === 'string' ? args.level : undefined;
      const limit = typeof args.limit === 'number' ? args.limit : 25;
      const logs = await listBridgeLogs({ level, limit });
      return toolText({ count: logs.length, logs });
    }

    case 'rbx_send_command': {
      const action = String(args.action || '') as RbxBridgeCommandAction;
      if (!ALLOWED_ACTIONS.has(action)) {
        return toolText({ error: `Unsupported action "${action}".` }, true);
      }
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : undefined;
      const cmdArgs = args.args && typeof args.args === 'object' ? (args.args as Record<string, unknown>) : {};
      let executeBytes = 0;
      if (action === 'execute_lua') {
        if (typeof cmdArgs.code !== 'string' || cmdArgs.code.trim().length === 0) {
          return toolText({ error: 'args.code (non-empty Lua string) is required for execute_lua.' }, true);
        }
        executeBytes = Buffer.byteLength(cmdArgs.code, 'utf8');
        if (executeBytes > MAX_EXECUTE_LUA_BYTES) {
          return toolText({ error: 'args.code exceeds maximum size of 20 MB.' }, true);
        }
      }

      const queued = await enqueueBridgeCommand({
        sessionId,
        action,
        args: cmdArgs,
        actorLabel: 'MCP server',
      });
      if (!queued.ok) {
        return toolText({ error: queued.error }, true);
      }

      const defaultWait = executeBytes > 256 * 1024 ? 20_000 : 8_000;
      const waitMs =
        typeof args.waitForResultMs === 'number' && Number.isFinite(args.waitForResultMs)
          ? Math.max(500, Math.min(MAX_BRIDGE_WAIT_MS, Math.round(args.waitForResultMs)))
          : defaultWait;
      const settled = await waitForBridgeCommandResult(queued.command.id, waitMs);
      return toolText(
        settled ?? queued.command,
        settled?.status === 'failed'
      );
    }

    case 'rbx_get_command_result': {
      const commandId = typeof args.commandId === 'string' ? args.commandId.trim() : '';
      if (!commandId) {
        return toolText({ error: 'commandId is required.' }, true);
      }
      const cmd = getBridgeCommand(commandId);
      if (!cmd) {
        return toolText({ error: `Command "${commandId}" not found or expired.` }, true);
      }
      return toolText(cmd, cmd.status === 'failed');
    }

    case 'rbx_disconnect_session': {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
      if (!sessionId) {
        return toolText({ error: 'sessionId is required.' }, true);
      }
      const out = await disconnectBridgeSessionById(sessionId, 'MCP server');
      if (!out.ok) {
        return toolText({ error: out.error }, true);
      }
      return toolText({ ok: true, session: out.session });
    }

    default:
      return toolText({ error: `Unknown tool "${name}".` }, true);
  }
}

async function processRpcMessage(
  msg: unknown
): Promise<{ notification: true } | { notification: false; response: JsonRpcResponse; sessionId?: string }> {
  if (!msg || typeof msg !== 'object') {
    return {
      notification: false,
      response: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } },
    };
  }
  const rpc = msg as Partial<JsonRpcRequest>;
  const id = rpc.id ?? null;
  if (rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
    return {
      notification: false,
      response: { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request' } },
    };
  }

  // Notifications carry no id and expect no response body
  if (rpc.method === 'notifications/initialized' || rpc.method.startsWith('notifications/')) {
    return { notification: true };
  }

  const params = rpc.params && typeof rpc.params === 'object' ? rpc.params : {};

  switch (rpc.method) {
    case 'initialize': {
      const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : '2025-03-26';
      return {
        notification: false,
        sessionId: crypto.randomUUID(),
        response: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: MCP_SERVER_INFO,
          },
        },
      };
    }

    case 'ping':
      return { notification: false, response: { jsonrpc: '2.0', id, result: {} } };

    case 'tools/list':
      return { notification: false, response: { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } } };

    case 'tools/call': {
      const toolName = typeof params.name === 'string' ? params.name : '';
      if (!toolName) {
        return {
          notification: false,
          response: { jsonrpc: '2.0', id, error: { code: -32602, message: 'Tool name is required.' } },
        };
      }
      const result = await handleToolCall(toolName, params.arguments);
      return { notification: false, response: { jsonrpc: '2.0', id, result } };
    }

    default:
      return {
        notification: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${rpc.method}` },
        },
      };
  }
}

const mcpLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 120,
  keyPrefix: 'rbx-mcp',
});

export function createMcpRouter(): Router {
  const router = Router();

  router.get('/mcp', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      protocol: 'mcp',
      transport: 'streamable-http',
      server: MCP_SERVER_INFO.name,
      version: MCP_SERVER_INFO.version,
      authRequired: true,
      toolsCount: MCP_TOOLS.length,
    });
  });

  router.delete('/mcp', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  router.post('/mcp', mcpLimiter, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = String(req.headers.authorization || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const oauthValid = bearer ? verifyMcpOAuthAccessToken(bearer) : false;
    const staticValid = oauthValid ? false : await verifyMcpBearerToken(req);
    if (!oauthValid && !staticValid) {
      const issuer = getAuthBaseUrl(req).replace(/\/+$/, '');
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource", scope="rbx:bridge"`
      );
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized: provide a valid MCP bearer or OAuth token.' },
      });
      return;
    }

    try {
      const body = req.body;
      if (Array.isArray(body)) {
        if (body.length === 0 || body.length > 20) {
          res.status(400).json({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid JSON-RPC batch.' },
          });
          return;
        }
        const results: JsonRpcResponse[] = [];
        for (const item of body) {
          const out = await processRpcMessage(item);
          if (!out.notification) {
            if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
            results.push(out.response);
          }
        }
        if (results.length === 0) {
          res.status(202).end();
          return;
        }
        res.json(results);
        return;
      }

      const out = await processRpcMessage(body);
      if (out.notification) {
        res.status(202).end();
        return;
      }
      if (out.sessionId) {
        res.setHeader('Mcp-Session-Id', out.sessionId);
      }
      res.json(out.response);
    } catch (err) {
      console.error('MCP server error:', err);
      res.status(500).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal MCP server error.' },
      });
    }
  });

  return router;
}
