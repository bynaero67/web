import { Container } from "@cloudflare/containers";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  NAERO_API: {
    getByName(name: string): {
      fetch(request: Request): Promise<Response>;
    };
  };
  [key: string]: unknown;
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

/**
 * Runs the existing Naero Express API inside a Cloudflare Container.
 * Secrets configured on the Worker are forwarded only to this private
 * container process; they are never exposed to browser assets.
 */
export class NaeroApiContainer extends Container {
  defaultPort = 3000;
  sleepAfter = "24h";
  envVars: Record<string, string> = {};

  constructor(ctx: any, env: Env) {
    super(ctx, env);
    const forwarded: Record<string, string> = {
      NODE_ENV: "production",
      PORT: "3000",
    };

    for (const [key, value] of Object.entries(env)) {
      if (typeof value === "string" && value.length > 0 && key !== "NAERO_API_ORIGIN") {
        forwarded[key] = value;
      }
    }

    this.envVars = forwarded;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incoming = new URL(request.url);

    if (isDynamicPath(incoming.pathname)) {
      try {
        const headers = new Headers(request.headers);
        headers.set("X-Forwarded-Host", incoming.host);
        headers.set("X-Forwarded-Proto", incoming.protocol.replace(":", ""));
        headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") || "");
        headers.set("X-Naero-Worker-Proxy", "1");

        const forwarded = new Request(request, { headers });
        const api = env.NAERO_API.getByName("naero-api");
        return await api.fetch(forwarded);
      } catch (error) {
        console.error("Naero API container request failed:", error);
        return jsonError(
          503,
          "Naero API container is starting or unavailable. Check the Cloudflare Containers deployment and logs."
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
};
