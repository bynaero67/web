interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const BACKEND_PREFIXES = ["/api/", "/auth/", "/raw/"];
const HEALTH_PATHS = new Set(["/health", "/healthz"]);

function isBackendPath(pathname: string): boolean {
  return BACKEND_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);

    if (HEALTH_PATHS.has(incoming.pathname)) {
      return jsonResponse(200, { ok: true });
    }

    if (isBackendPath(incoming.pathname)) {
      return jsonResponse(503, {
        error: "Backend API is not hosted on this Cloudflare Worker.",
      });
    }

    return env.ASSETS.fetch(request);
  },
};
