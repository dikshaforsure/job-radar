import * as Sentry from "@sentry/node";
import { computeCompanyStats } from "./services/phase2.js";
import { PgBoss } from "pg-boss";
import { aiAvailable, env } from "./config.js";
import { logger } from "./lib/logger.js";
import { pool } from "./db/client.js";
import { startMemoryGuard } from "./lib/memoryGuard.js";
import { aiExtractJob, companiesDue, ingestCompany, jobsToExtract } from "./services/jobs.js";
import { sendDailyDigests } from "./services/digest.js";
import { isEnabled } from "./lib/flags.js";
import { processImportBatch } from "./services/careers.js";
import { adzunaNeedsFirstRun, ingestAdzuna } from "./services/adzuna.js";
import { purgeOldEmailBodies, sendDueReminders } from "./services/background.js";

if (env.SENTRY_DSN) Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV });
// The worker keeps no large caches; the guard still logs when the heap nears its limit.
startMemoryGuard();

const Q = {
  scan: "ingest-scan",
  company: "ingest-company",
  extract: "extract-job",
  digest: "daily-digest",
  imports: "career-import",
  reminders: "follow-up-reminders",
  retention: "retention",
  adzuna: "adzuna",
  companyStats: "company-stats",
} as const;

const boss = new PgBoss({ connectionString: env.DATABASE_URL, schema: "pgboss", max: env.QUEUE_POOL_MAX });
boss.on("error", (err) => logger.error({ err }, "pg-boss error"));

await boss.start();
for (const name of Object.values(Q)) await boss.createQueue(name);

// Every 10 minutes, queue the company boards that are due. Each board then runs as its own job
// (retries, backoff and concurrency per job), so one slow board never blocks the rest.
await boss.schedule(Q.scan, "*/10 * * * *");
// 03:30 UTC = 09:00 IST.
await boss.schedule(Q.digest, "30 3 * * *");
await boss.schedule(Q.imports, "* * * * *");
// 04:30 UTC = 10:00 IST, so follow-up nudges arrive in working hours.
await boss.schedule(Q.reminders, "30 4 * * *");
await boss.schedule(Q.retention, "15 2 * * *");
await boss.schedule(Q.adzuna, "0 1 * * *");
await boss.schedule(Q.companyStats, "45 2 * * *");

// Career-page imports: claim pending rows until none are left or the minute is nearly up.
await boss.work(Q.imports, async () => {
  const started = Date.now();
  let n = 0;
  for (;;) {
    const done = await processImportBatch(8);
    n += done;
    if (!done || Date.now() - started > 50_000) break;
  }
  if (n) logger.info({ rows: n }, "career import batch");
});

await boss.work(Q.reminders, async () => logger.info(await sendDueReminders(), "follow-up reminders"));
await boss.work(Q.retention, async () => logger.info(await purgeOldEmailBodies(), "retention"));
await boss.work(Q.adzuna, async () => logger.info(await ingestAdzuna(), "adzuna"));
await boss.work(Q.companyStats, async () => void (await computeCompanyStats()));

await boss.work(Q.scan, async () => {
  const due = await companiesDue(100);
  for (const c of due) await boss.send(Q.company, { companyId: c.id }, { singletonKey: `company-${c.id}`, retryLimit: 2, retryBackoff: true });
  const unread = aiAvailable() ? await jobsToExtract() : [];
  for (const id of unread) await boss.send(Q.extract, { jobId: id }, { singletonKey: `extract-${id}`, singletonSeconds: 600, retryLimit: 1 });
  logger.info({ queued: due.length, aiQueued: unread.length }, "ingest scan");
});

await boss.work<{ companyId: number }>(Q.company, { batchSize: env.WORKER_BATCH }, async (batch) => {
  await Promise.all(
    batch.map(async (job) => {
      const r = await ingestCompany(job.data.companyId);
      for (const id of r.toExtract) await boss.send(Q.extract, { jobId: id }, { singletonKey: `extract-${id}`, retryLimit: 1 });
      logger.info({ companyId: job.data.companyId, status: r.status, total: r.total, toExtract: r.toExtract.length }, "ingested");
    }),
  );
});

// AI extraction is throttled so it stays under provider rate limits and the daily budget.
await boss.work<{ jobId: string }>(Q.extract, { batchSize: 1, pollingIntervalSeconds: 4 }, async ([job]) => {
  if (job) await aiExtractJob(job.data.jobId);
});

await boss.work(Q.digest, async () => {
  if (!(await isEnabled("feature:digest"))) return logger.info("daily digest switched off");
  const r = await sendDailyDigests();
  logger.info(r, "daily digest");
});

// Kick off a scan right away on start.
await boss.send(Q.scan, {});
// Keys just added: read Adzuna now. At most once every 10 minutes, so restarts don't burn the quota.
if (await adzunaNeedsFirstRun()) await boss.send(Q.adzuna, {}, { singletonKey: "first-run", singletonSeconds: 600 });
logger.info("worker started");

const shutdown = async () => {
  await boss.stop({ graceful: true, timeout: 20_000 });
  await pool.end();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
