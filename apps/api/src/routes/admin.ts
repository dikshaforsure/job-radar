import { Router } from "express";
import { desc, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { detectFromUrl } from "@jobradar/ats";
import { db } from "../db/client.js";
import { aiRuns, companies } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { feedStats } from "../services/feed.js";
import { addCompany } from "../services/jobs.js";

export const adminRouter = Router();

/** Supply health: the north-star input is fresh, open, India, tech, entry-level jobs. */
adminRouter.get(
  "/stats",
  handler(async (_req, res) => {
    const since = new Date(Date.now() - 864e5);
    const [ai] = await db
      .select({
        runs: sql<number>`count(*)::int`,
        failures: sql<number>`count(*) filter (where not ${aiRuns.ok})::int`,
        cacheHits: sql<number>`count(*) filter (where ${aiRuns.cacheHit})::int`,
        costUsd: sql<number>`coalesce(sum(${aiRuns.costMicros}), 0)::float / 1e6`,
      })
      .from(aiRuns)
      .where(gte(aiRuns.createdAt, since));
    const [boards] = await db
      .select({
        active: sql<number>`count(*) filter (where ${companies.active})::int`,
        failing: sql<number>`count(*) filter (where ${companies.failureCount} > 0)::int`,
        stale: sql<number>`count(*) filter (where ${companies.active} and ${companies.lastFetchedAt} < now() - interval '3 hours')::int`,
      })
      .from(companies);
    res.json({ jobs: await feedStats(), boards, ai24h: ai });
  }),
);

adminRouter.get(
  "/companies",
  handler(async (_req, res) => {
    res.json({ items: await db.select().from(companies).orderBy(desc(companies.createdAt)).limit(500) });
  }),
);

adminRouter.post(
  "/companies",
  handler(async (req, res) => {
    const body = parse(
      z.union([
        z.object({ ats: z.enum(["greenhouse", "lever", "ashby"]), token: z.string().regex(/^[a-z0-9._-]{1,80}$/i), name: z.string().max(120).optional() }),
        z.object({ boardUrl: z.string().url() }),
      ]),
      req.body,
    );
    const ref = "boardUrl" in body ? detectFromUrl(body.boardUrl).board : { ats: body.ats, token: body.token };
    if (!ref) throw new HttpError(422, "That isn't a Greenhouse, Lever or Ashby board link.", "unknown_board");
    const row = await addCompany(ref, "name" in body && body.name ? body.name : ref.token, (req as AuthedRequest).userId);
    res.status(201).json(row);
  }),
);
