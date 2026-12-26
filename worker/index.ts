interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  NAERO_API_ORIGIN?: string;
}

const DYNAMIC_PREFIXES = ["/api/", "/auth/", "/raw/"];
const DYNAMIC_EXACT = new Set(["/health", "/healthz"]);

function isDynamicPath(pathname: string): boolean {
  return DYNAMIC_EXACT.has(pathname) || DYNAMIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parseSafeOrigin(raw: string | undefined): URL | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "169.254.169.254" ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);

    if (isDynamicPath(incoming.pathname)) {
      const origin = parseSafeOrigin(env.NAERO_API_ORIGIN);
      if (!origin) {
        return jsonError(
          503,
          "API backend origin is not configured yet. Set the NAERO_API_ORIGIN variable on your Cloudflare Worker to your hosted Express server URL."
        );
      }

      try {
        const target = new URL(incoming.pathname + incoming.search, origin.origin);
        const headers = new Headers(request.headers);
        headers.set("X-Forwarded-Host", incoming.host);
        headers.set("X-Forwarded-Proto", incoming.protocol.replace(":", ""));
        headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") || "");
        headers.set("X-Naero-Worker-Proxy", "1");

        const method = request.method.toUpperCase();
        const hasBody = method !== "GET" && method !== "HEAD";
        return await fetch(target.toString(), {
          method,
          headers,
          body: hasBody ? request.body : undefined,
          redirect: "manual",
        });
      } catch (error) {
        console.error("Naero API proxy request failed:", error);
        return jsonError(
          502,
          "Unable to reach the configured API backend. Verify NAERO_API_ORIGIN is online."
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
