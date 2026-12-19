import { Router } from "express";
import { clearFeedCache } from "../services/feed.js";
import { deadLetters, retryDeadLetter } from "../services/metrics.js";
import { and, asc, desc, eq, gte, isNotNull, ne, or, sql } from "drizzle-orm";
import multer from "multer";
import { z } from "zod";
import { detectFromUrl } from "@jobradar/ats";
import { db } from "../db/client.js";
import { aiRuns, careerImportRows, careerImports, companies, drives, jobs, telegramSources } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { feedStats } from "../services/feed.js";
import { addCompany } from "../services/jobs.js";
import { createImport, readSheet } from "../services/careers.js";
import { directoryFileSchema, importDirectory, syncDirectory } from "../services/directory.js";
import { clearPublicCache } from "./integrations.js";
import { FLAGS, listFlags, setFlag, type FlagKey } from "../lib/flags.js";
import { breakerStates } from "../ai/providers.js";

export const adminRouter = Router();

/** Feature flags and kill switches. */
adminRouter.get(
  "/flags",
  handler(async (_req, res) => {
    res.json({ items: await listFlags(), breakers: breakerStates() });
  }),
);

const FlagBody = z.object({ enabled: z.boolean(), rollout: z.number().int().min(0).max(100).default(100), note: z.string().trim().max(200).nullish() });
adminRouter.put(
  "/flags/:key",
  handler(async (req, res) => {
    const key = String(req.params.key);
    if (!(key in FLAGS)) throw new HttpError(404, "No such flag.");
    const b = parse(FlagBody, req.body);
    await setFlag(key as FlagKey, b.enabled, b.rollout, (req as AuthedRequest).userEmail, b.note ?? "");
    res.json({ items: await listFlags() });
  }),
);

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

// ---------------------------------------------------------------- career-page imports
const sheetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

adminRouter.post(
  "/imports",
  sheetUpload.single("file"),
  handler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "Attach an .xlsx or .csv file in the 'file' field.", "no_file");
    const rows = await readSheet(req.file.buffer, req.file.originalname);
    const r = await createImport(req.file.originalname, rows, (req as AuthedRequest).userId);
    res.status(201).json(r);
  }),
);

/** Load the company directory from its exported JSON file (pnpm db:import-directory does the same from a shell). */
adminRouter.post(
  "/directory",
  sheetUpload.single("file"),
  handler(async (req, res) => {
    if (!req.file) throw new HttpError(400, "Attach the directory .json file in the 'file' field.", "no_file");
    let json: unknown;
    try {
      json = JSON.parse(req.file.buffer.toString("utf8"));
    } catch {
      throw new HttpError(422, "That file isn't valid JSON.", "bad_json");
    }
    const { companies: list, resources, source } = parse(directoryFileSchema, json);
    const r = await importDirectory(list, resources, source, (req as AuthedRequest).userId);
    await syncDirectory();
    res.status(201).json(r);
  }),
);

adminRouter.get(
  "/imports",
  handler(async (_req, res) => {
    const imps = await db.select().from(careerImports).orderBy(desc(careerImports.createdAt)).limit(50);
    const counts = await db
      .select({ importId: careerImportRows.importId, status: careerImportRows.status, n: sql<number>`count(*)::int`, jobs: sql<number>`coalesce(sum(${careerImportRows.jobsFound}),0)::int` })
      .from(careerImportRows)
      .groupBy(careerImportRows.importId, careerImportRows.status);
    res.json({
      items: imps.map((i) => {
        const mine = counts.filter((c) => c.importId === i.id);
        return { ...i, counts: Object.fromEntries(mine.map((c) => [c.status, c.n])), jobsFound: mine.reduce((n, c) => n + c.jobs, 0) };
      }),
    });
  }),
);

adminRouter.get(
  "/imports/:id",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const [imp] = await db.select().from(careerImports).where(eq(careerImports.id, id)).limit(1);
    if (!imp) throw new HttpError(404, "Import not found.", "not_found");
    const rows = await db.select().from(careerImportRows).where(eq(careerImportRows.importId, id)).orderBy(asc(careerImportRows.rowNumber));
    res.json({ import: imp, rows });
  }),
);

adminRouter.post(
  "/imports/:id/retry",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const r = await db
      .update(careerImportRows)
      .set({ status: "pending", attempts: 0, updatedAt: new Date() })
      .where(and(eq(careerImportRows.importId, id), or(eq(careerImportRows.status, "failed"), eq(careerImportRows.status, "no_jobs"), eq(careerImportRows.status, "unsupported"))))
      .returning({ id: careerImportRows.id });
    res.json({ requeued: r.length });
  }),
);

// ---------------------------------------------------------------- fresher drives
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().default(null);
const Drive = z.object({
  companyName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  officialUrl: z.string().url().max(2000).refine((u) => u.startsWith("https://"), "Must be an https link to the official page"),
  batches: z.array(z.number().int().min(2015).max(2035)).max(10).default([]),
  eligibility: z.string().max(2000).default(""),
  registrationOpens: isoDate,
  registrationCloses: isoDate,
  examDate: isoDate,
});

adminRouter.get(
  "/drives",
  handler(async (_req, res) => {
    res.json({ items: await db.select().from(drives).orderBy(desc(drives.createdAt)).limit(500) });
  }),
);

adminRouter.post(
  "/drives",
  handler(async (req, res) => {
    const body = parse(Drive, req.body);
    const [row] = await db.insert(drives).values({ ...body, createdBy: (req as AuthedRequest).userId }).returning();
    res.status(201).json(row);
  }),
);

adminRouter.patch(
  "/drives/:id",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const body = parse(Drive.partial(), req.body);
    const [row] = await db.update(drives).set(body).where(eq(drives.id, id)).returning();
    if (!row) throw new HttpError(404, "Drive not found.", "not_found");
    res.json(row);
  }),
);

adminRouter.delete(
  "/drives/:id",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    await db.delete(drives).where(eq(drives.id, id));
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- telegram channels the bot reads
const Source = z.object({ chatId: z.string().regex(/^-?\d{5,20}$|^@[a-z0-9_]{4,64}$/i, "A numeric chat id or @channel"), title: z.string().trim().min(1).max(120), enabled: z.boolean().default(true) });

adminRouter.get(
  "/telegram-sources",
  handler(async (_req, res) => {
    res.json({ items: await db.select().from(telegramSources).orderBy(desc(telegramSources.createdAt)) });
  }),
);

adminRouter.post(
  "/telegram-sources",
  handler(async (req, res) => {
    const body = parse(Source, req.body);
    const [row] = await db.insert(telegramSources).values({ ...body, addedBy: (req as AuthedRequest).userId }).onConflictDoNothing().returning();
    if (!row) throw new HttpError(409, "That channel is already added.", "duplicate");
    res.status(201).json(row);
  }),
);

adminRouter.patch(
  "/telegram-sources/:id",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const body = parse(Source.partial(), req.body);
    const [row] = await db.update(telegramSources).set(body).where(eq(telegramSources.id, id)).returning();
    if (!row) throw new HttpError(404, "Source not found.", "not_found");
    res.json(row);
  }),
);

adminRouter.delete(
  "/telegram-sources/:id",
  handler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    await db.delete(telegramSources).where(eq(telegramSources.id, id));
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------- scam review
adminRouter.get(
  "/scam-review",
  handler(async (_req, res) => {
    const rows = await db
      .select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, applyUrl: jobs.applyUrl, trust: jobs.trust, scam: jobs.scam, hidden: jobs.hidden, firstSeenAt: jobs.firstSeenAt, source: jobs.source })
      .from(jobs)
      .where(or(and(isNotNull(jobs.scam), ne(sql`${jobs.scam}->>'level'`, "ok")), eq(jobs.trust, "community")))
      .orderBy(desc(jobs.firstSeenAt))
      .limit(200);
    res.json({ items: rows });
  }),
);

adminRouter.patch(
  "/jobs/:id",
  handler(async (req, res) => {
    const id = parse(z.string().uuid(), req.params.id);
    const body = parse(z.object({ hidden: z.boolean() }), req.body);
    const [row] = await db.update(jobs).set({ hidden: body.hidden }).where(eq(jobs.id, id)).returning({ id: jobs.id, hidden: jobs.hidden });
    if (!row) throw new HttpError(404, "Job not found.", "not_found");
    clearPublicCache();
    clearFeedCache();
    res.json(row);
  }),
);

// ---------------------------------------------------------------- dead letters
adminRouter.get(
  "/dead-letters",
  handler(async (_req, res) => {
    res.json({ items: await deadLetters() });
  }),
);

adminRouter.post(
  "/dead-letters/:queue/:id/retry",
  handler(async (req, res) => {
    const queue = parse(z.string().regex(/^[a-z0-9-]{1,60}$/), req.params.queue);
    const id = parse(z.string().uuid(), req.params.id);
    await retryDeadLetter(queue, id);
    res.status(204).end();
  }),
);
