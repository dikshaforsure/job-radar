import type { Request, Response } from "express";
import pg from "pg";
import { env } from "../config.js";
import type { AuthedRequest } from "../auth.js";
import { logger } from "../lib/logger.js";

/**
 * Live board updates. A trigger on applications / apply_queue runs pg_notify('board_changed', user_id);
 * every API copy LISTENs on one dedicated connection and forwards a "changed" event over SSE to that
 * user's open tabs, which refetch. Events carry no data, so nothing leaks if a stream is misrouted.
 */
const streams = new Map<string, Set<Response>>();
let listener: pg.Client | null = null;
let starting: Promise<void> | null = null;

const listeners: ((userId: string) => void)[] = [];
/** Server-side subscribers (the feed cache) hear every board change, from any API copy or the worker. */
export const onBoardChanged = (fn: (userId: string) => void) => void listeners.push(fn);

function fanOut(userId: string) {
  for (const fn of listeners) fn(userId);
  for (const res of streams.get(userId) ?? []) res.write(`event: changed\ndata: {}\n\n`);
}

async function startListener() {
  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  client.on("notification", (m) => m.payload && fanOut(m.payload));
  client.on("error", (err) => {
    logger.warn({ err: err.message }, "live listener lost its connection; reconnecting");
    listener = null;
    starting = null;
    setTimeout(() => void ensureListener(), 2000);
  });
  await client.connect();
  await client.query("LISTEN board_changed");
  listener = client;
}

export function ensureListener() {
  if (listener) return Promise.resolve();
  starting ??= startListener().catch((err) => {
    starting = null;
    logger.warn({ err: (err as Error).message }, "live listener failed to start");
  });
  return starting;
}

export const liveStreamCount = () => [...streams.values()].reduce((n, s) => n + s.size, 0);
const MAX_STREAMS_PER_USER = 6;

export async function eventsHandler(req: Request, res: Response) {
  const userId = (req as AuthedRequest).userId;
  await ensureListener();
  const set = streams.get(userId) ?? new Set<Response>();
  if (set.size >= MAX_STREAMS_PER_USER) {
    res.status(429).json({ error: "too_many_streams", message: "Too many open tabs." });
    return;
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
  res.write(`retry: 5000\n\n`);
  set.add(res);
  streams.set(userId, set);
  // Proxies drop idle connections; a comment line every 25 s keeps the stream open.
  const beat = setInterval(() => res.write(`: ping\n\n`), 25_000);
  req.on("close", () => {
    clearInterval(beat);
    set.delete(res);
    if (!set.size) streams.delete(userId);
  });
}

export async function stopLive() {
  for (const set of streams.values()) for (const r of set) r.end();
  streams.clear();
  await listener?.end().catch(() => undefined);
  listener = null;
  starting = null;
}
