/**
 * Keeps a process inside a small memory limit (a 256 MB container, say).
 *
 * Every 15 s it compares the V8 heap with its limit (set by --max-old-space-size). Past
 * MEMORY_SHED_PCT it calls the registered shedders, which drop caches the next request can rebuild.
 * If memory still runs out, the process exits and the host restarts it: queued jobs retry, and
 * nothing a user saved is lost, because all of it lives in Postgres. See docs/runbooks/memory.md.
 */
import v8 from "node:v8";
import { env } from "../config.js";
import { logger } from "./logger.js";

type Shedder = { name: string; run: () => unknown };
const shedders: Shedder[] = [];
let timer: NodeJS.Timeout | null = null;
let lastShed = 0;

export const onMemoryPressure = (name: string, run: () => unknown) => void shedders.push({ name, run });

export function heapUse() {
  const used = process.memoryUsage().heapUsed;
  const limit = v8.getHeapStatistics().heap_size_limit;
  return { used, limit, pct: (used / limit) * 100, rss: process.memoryUsage().rss };
}

/** Runs the shedders if the heap is past the threshold. Returns what was dropped, for tests and logs. */
export function checkMemory(threshold = env.MEMORY_SHED_PCT) {
  const before = heapUse();
  if (before.pct < threshold) return null;
  const dropped: Record<string, unknown> = {};
  for (const s of shedders) {
    try {
      dropped[s.name] = s.run();
    } catch (err) {
      logger.error({ err, shedder: s.name }, "memory shedder failed");
    }
  }
  // At most one warning a minute, so a process stuck near its limit does not flood the logs.
  if (Date.now() - lastShed > 60_000) {
    const mb = (n: number) => Math.round(n / 1048576);
    logger.warn({ heapMb: mb(before.used), limitMb: mb(before.limit), rssMb: mb(before.rss), pct: Math.round(before.pct), dropped }, "memory pressure: caches dropped");
  }
  lastShed = Date.now();
  return dropped;
}

export function startMemoryGuard(everyMs = 15_000) {
  if (timer) return;
  timer = setInterval(() => checkMemory(), everyMs);
  timer.unref();
}

export function stopMemoryGuard() {
  if (timer) clearInterval(timer);
  timer = null;
}
