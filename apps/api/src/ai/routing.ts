import { env } from "../config.js";
import routesFile from "./routes.json" with { type: "json" };
import { logger } from "../lib/logger.js";

export interface Route {
  provider: string;
  model: string;
}

/** USD per 1M input/output tokens. Check providers' price pages; override with AI_PRICES. */
const PRICES: Record<string, [number, number]> = {
  "gemini:gemini-flash-latest": [0.3, 2.5],
  "gemini:gemini-flash-lite-latest": [0.1, 0.4],
  "groq:llama-3.3-70b-versatile": [0.59, 0.79],
  "groq:llama-3.1-8b-instant": [0.05, 0.08],
};

const parseJson = <T>(raw: string, what: string): T | null => {
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    logger.warn({ what }, "ignoring invalid JSON setting");
    return null;
  }
};

// Bundled into the build, so the deployed image needs no extra file.
const fromFile = routesFile as unknown as Record<string, string[]>;

export function priceOf(r: Route): [number, number] {
  const override = parseJson<Record<string, [number, number]>>(env.AI_PRICES, "AI_PRICES");
  const id = `${r.provider}:${r.model}`;
  return override?.[id] ?? PRICES[id] ?? [env.AI_PRICE_IN_PER_M, env.AI_PRICE_OUT_PER_M];
}

const toRoute = (id: string): Route | null => {
  const i = id.indexOf(":");
  return i > 0 ? { provider: id.slice(0, i), model: id.slice(i + 1) } : null;
};

/**
 * Models to try for a task, in order. AI_ROUTES (env) wins, then routes.json from the eval run, then
 * the configured Gemini model with Groq as fallback. Duplicates are dropped.
 */
export function routeFor(task: string): Route[] {
  const override = parseJson<Record<string, string[]>>(env.AI_ROUTES, "AI_ROUTES");
  const ids = override?.[task] ?? fromFile[task] ?? [`gemini:${env.GEMINI_MODEL}`, `groq:${env.GROQ_MODEL}`];
  const seen = new Set<string>();
  return ids.map(toRoute).filter((r): r is Route => {
    if (!r) return false;
    const k = `${r.provider}:${r.model}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
