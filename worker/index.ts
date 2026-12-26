interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL?: string;
}

const BACKEND_PREFIXES = ["/api/", "/auth/", "/raw/"];
const HEALTH_PATHS = new Set(["/health", "/healthz"]);

function isBackendPath(pathname: string): boolean {
  return HEALTH_PATHS.has(pathname) || BACKEND_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function resolveSupabaseBase(raw: string | undefined): URL | null {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname.toLowerCase().endsWith(".supabase.co")) return null;
    return parsed;
  } catch {
    return null;
  }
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);

    if (isBackendPath(incoming.pathname)) {
      const supabaseBase = resolveSupabaseBase(env.SUPABASE_URL);
      if (!supabaseBase) {
        return jsonError(503, "Supabase URL is not configured on this Worker.");
      }

      const isLoaderEndpoint =
        incoming.pathname === "/api/loader" || incoming.pathname === "/api/loader.lua";
      const targetPath = isLoaderEndpoint
        ? `/functions/v1/loader${incoming.search}`
        : `/functions/v1/api${incoming.pathname}${incoming.search}`;

      const target = new URL(targetPath, supabaseBase.origin);
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.set("X-Forwarded-Host", incoming.host);
      headers.set("X-Forwarded-Proto", incoming.protocol.replace(":", ""));
      headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") || "");

      try {
        const method = request.method.toUpperCase();
        const hasBody = method !== "GET" && method !== "HEAD";
        const upstream = await fetch(target.toString(), {
          method,
          headers,
          body: hasBody ? request.body : undefined,
          redirect: "manual",
        });

        return new Response(upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers: upstream.headers,
        });
      } catch (err) {
        console.error("Supabase Edge proxy error:", err);
        return jsonError(502, "Unable to reach Supabase Edge Functions.");
      }
    }

    return env.ASSETS.fetch(request);
  },
};
