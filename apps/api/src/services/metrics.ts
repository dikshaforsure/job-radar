import type { NextFunction, Request, Response } from "express";
import { breakerStates } from "../ai/providers.js";
import { PgBoss } from "pg-boss";
import client from "prom-client";
import { env } from "../config.js";
import { pool } from "../db/client.js";
import { liveStreamCount } from "./live.js";

/**
 * Prometheus metrics. /metrics is served on the API port only to the internal Docker network
 * (Grafana Alloy scrapes api1:4000 and api2:4000 directly); Caddy never routes it.
 */
export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

const httpDuration = new client.Histogram({
  name: "http_request_duration_seconds",
  help: "API request duration",
  labelNames: ["method", "route", "status"],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5],
  registers: [registry],
});

/** Times every request; the route label is the matched pattern, never the raw path (no ids in labels). */
export function httpMetrics(req: Request, res: Response, next: NextFunction) {
  const end = httpDuration.startTimer();
  res.on("finish", () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.baseUrl || "unmatched";
    end({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
}

const gauge = (name: string, help: string, labelNames: string[] = []) => new client.Gauge({ name, help, labelNames, registers: [registry] });
const queueDepth = gauge("queue_depth", "Jobs waiting per queue", ["queue"]);
const queueOldest = gauge("queue_oldest_seconds", "Age of the oldest waiting job per queue", ["queue"]);
const queueFailed = gauge("queue_failed_24h", "Jobs that failed in the last 24 h per queue (dead letters)", ["queue"]);
const ingestLag = gauge("ingest_minutes_since_success", "Minutes since any company board was fetched successfully");
const companiesOverdue = gauge("companies_overdue", "Active companies more than 90 min past their next fetch time");
const aiCalls = gauge("ai_calls_today", "AI calls today (UTC), excluding cache hits");
const aiCost = gauge("ai_cost_usd_today", "AI spend today (UTC) on the shared key, USD");
const aiInvalid = gauge("ai_schema_invalid_today", "AI calls today whose output failed schema validation");
const liveStreams = gauge("live_streams", "Open SSE streams on this API copy");
const breakerOpen = gauge("ai_breaker_state", "AI provider circuit breaker: 0 closed, 1 half-open, 2 open", ["provider"]);
const freshJobs = gauge("fresh_india_entry_jobs", "Open India entry-level tech jobs first seen in the last 7 days");

async function collect() {
  const q = await pool.query<{ name: string; waiting: string; oldest: string | null; failed: string }>(`
    select name,
           count(*) filter (where state in ('created', 'retry')) as waiting,
           extract(epoch from now() - min(created_on) filter (where state in ('created', 'retry') and start_after <= now())) as oldest,
           count(*) filter (where state = 'failed' and completed_on > now() - interval '24 hours') as failed
      from pgboss.job where name not like '\\_\\_pgboss%' group by name`);
  queueDepth.reset();
  queueOldest.reset();
  queueFailed.reset();
  for (const r of q.rows) {
    queueDepth.set({ queue: r.name }, Number(r.waiting));
    queueOldest.set({ queue: r.name }, Number(r.oldest ?? 0));
    queueFailed.set({ queue: r.name }, Number(r.failed));
  }
  const c = await pool.query<{ lag: string | null; overdue: string }>(`
    select extract(epoch from now() - max(last_fetched_at) filter (where failure_count = 0)) / 60 as lag,
           count(*) filter (where active and next_fetch_at < now() - interval '90 minutes') as overdue
      from companies`);
  ingestLag.set(Number(c.rows[0]?.lag ?? 0));
  companiesOverdue.set(Number(c.rows[0]?.overdue ?? 0));
  const a = await pool.query<{ calls: string; micros: string; invalid: string }>(`
    select count(*) filter (where not cache_hit) as calls, coalesce(sum(cost_micros), 0) as micros,
           count(*) filter (where schema_valid = false) as invalid
      from ai_runs where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`);
  aiCalls.set(Number(a.rows[0]?.calls ?? 0));
  aiCost.set(Number(a.rows[0]?.micros ?? 0) / 1e6);
  aiInvalid.set(Number(a.rows[0]?.invalid ?? 0));
  const f = await pool.query<{ n: string }>(`
    select count(*) as n from jobs where closed_at is null and not hidden and is_india and is_tech and is_entry and first_seen_at > now() - interval '7 days'`);
  freshJobs.set(Number(f.rows[0]?.n ?? 0));
  liveStreams.set(liveStreamCount());
  for (const { name: provider, state } of breakerStates()) breakerOpen.set({ provider }, state === "open" ? 2 : state === "half_open" ? 1 : 0);
}

export async function metricsHandler(req: Request, res: Response) {
  // Anything that came through Caddy or Cloudflare carries a forwarding header: not for the public.
  if (req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"]) return void res.status(404).end();
  try {
    await collect();
  } catch {
    // Still serve process metrics when the DB is down; the missing gauges are the signal.
  }
  res.setHeader("content-type", registry.contentType);
  res.send(await registry.metrics());
}

// ---------------------------------------------------------------- dead letters (admin)
let boss: PgBoss | null = null;
/** A command-only pg-boss client: no polling, no schedules, no migrations. The worker owns those. */
async function bossClient() {
  if (!boss) {
    boss = new PgBoss({ connectionString: env.DATABASE_URL, supervise: false, schedule: false, migrate: false, max: 2 });
    await boss.start();
  }
  return boss;
}

export async function deadLetters() {
  const r = await pool.query<{ id: string; name: string; created_on: Date; completed_on: Date | null; retry_count: number; output: unknown; data: unknown }>(`
    select id, name, created_on, completed_on, retry_count, output, data from pgboss.job
     where state = 'failed' and completed_on > now() - interval '7 days' and name not like '\\_\\_pgboss%'
     order by completed_on desc limit 100`);
  return r.rows.map((j) => ({
    id: j.id,
    queue: j.name,
    failedAt: j.completed_on,
    attempts: j.retry_count + 1,
    error: typeof j.output === "object" && j.output && "message" in j.output ? String((j.output as { message: unknown }).message).slice(0, 300) : JSON.stringify(j.output ?? null).slice(0, 300),
    data: JSON.stringify(j.data ?? null).slice(0, 200),
  }));
}

export async function retryDeadLetter(queue: string, id: string) {
  const b = await bossClient();
  await b.retry(queue, id);
}
