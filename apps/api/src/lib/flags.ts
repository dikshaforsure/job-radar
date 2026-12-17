import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { featureFlags } from "../db/schema.js";

/**
 * Feature flags and kill switches, kept in Postgres so both API copies and the worker agree.
 * Read through a 30 s cache. `KILL_SWITCHES` in the environment (comma-separated keys, `ai:*` for all
 * AI tasks) turns things off even when the database is unreachable.
 */
export const FLAGS = {
  "ai:extract_resume": { default: true, label: "AI resume reading", group: "AI" },
  "ai:extract_jd": { default: true, label: "AI job description reading", group: "AI" },
  "ai:fit_check": { default: true, label: "AI fit check", group: "AI" },
  "feature:digest": { default: true, label: "Email digests", group: "Notifications" },
  "feature:telegram": { default: true, label: "Telegram bot", group: "Integrations" },
  "feature:inbound_email": { default: true, label: "Inbound email tracking", group: "Integrations" },
  "feature:referrals": { default: true, label: "Alumni referrals", group: "Community" },
} as const satisfies Record<string, { default: boolean; label: string; group: string }>;
export type FlagKey = keyof typeof FLAGS;

type Row = { enabled: boolean; rollout: number };
const TTL_MS = env.NODE_ENV === "test" ? 0 : 30_000;
let cache: { at: number; rows: Map<string, Row> } | null = null;

async function rows(): Promise<Map<string, Row>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  try {
    const all = await db.select({ key: featureFlags.key, enabled: featureFlags.enabled, rollout: featureFlags.rollout }).from(featureFlags);
    cache = { at: Date.now(), rows: new Map(all.map((r) => [r.key, r])) };
  } catch {
    // Database trouble: keep the last known values (or defaults) rather than failing every request.
    cache = { at: Date.now(), rows: cache?.rows ?? new Map() };
  }
  return cache.rows;
}

export const clearFlagCache = () => {
  cache = null;
};

const killed = (key: string) => {
  const list = (process.env.KILL_SWITCHES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.some((k) => k === key || (k.endsWith(":*") && key.startsWith(k.slice(0, -1))));
};

/** Stable 0..99 bucket per user and flag, so a 20% rollout always picks the same 20%. */
export const bucketOf = (userId: string, key: string) => createHash("sha256").update(`${key}|${userId}`).digest().readUInt16BE(0) % 100;

export async function isEnabled(key: FlagKey, userId?: string | null): Promise<boolean> {
  if (killed(key)) return false;
  const row = (await rows()).get(key);
  const on = row ? row.enabled : FLAGS[key].default;
  if (!on) return false;
  const rollout = row?.rollout ?? 100;
  return rollout >= 100 || (userId ? bucketOf(userId, key) < rollout : false);
}

/** AI tasks without a flag of their own (new tasks) follow only the `ai:*` kill switch. */
export async function aiTaskEnabled(task: string): Promise<boolean> {
  const key = `ai:${task}`;
  if (key in FLAGS) return isEnabled(key as FlagKey);
  return !killed(key);
}

/** Express middleware: answer 503 while a feature is switched off. */
export function flagGate(key: FlagKey) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (await isEnabled(key, (req as Request & { userId?: string }).userId)) return next();
      res.status(503).json({ error: "This feature is switched off for now. Try again later." });
    } catch (e) {
      next(e);
    }
  };
}

export async function setFlag(key: FlagKey, enabled: boolean, rollout: number, updatedBy: string | null, note = "") {
  await db
    .insert(featureFlags)
    .values({ key, enabled, rollout, updatedBy, note })
    .onConflictDoUpdate({ target: featureFlags.key, set: { enabled, rollout, updatedBy, note, updatedAt: new Date() } });
  clearFlagCache();
}

export async function listFlags() {
  const r = await rows();
  return (Object.keys(FLAGS) as FlagKey[]).map((key) => ({
    key,
    ...FLAGS[key],
    enabled: r.get(key)?.enabled ?? FLAGS[key].default,
    rollout: r.get(key)?.rollout ?? 100,
    killedByEnv: killed(key),
  }));
}
