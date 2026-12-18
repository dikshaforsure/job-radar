import * as Sentry from "@sentry/node";
import { ensureListener, stopLive } from "./services/live.js";
import { env } from "./config.js";

if (env.SENTRY_DSN) Sentry.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, tracesSampleRate: 0.1 });

const { createApp } = await import("./app.js");
const { logger } = await import("./lib/logger.js");
const { pool } = await import("./db/client.js");
const { onMemoryPressure, startMemoryGuard } = await import("./lib/memoryGuard.js");
const { dropFeedCaches } = await import("./services/feed.js");

const server = createApp().listen(env.PORT, () => logger.info(`API listening on :${env.PORT}`));

const shutdown = (signal: string) => {
  logger.info({ signal }, "shutting down");
  void stopLive(); // open SSE streams would otherwise keep server.close() waiting
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// On a small host the feed caches are the first thing to give back when memory runs short.
onMemoryPressure("feedUsers", dropFeedCaches);
startMemoryGuard();

// Start LISTEN at boot: the feed cache relies on it even when no one has a live tab open.
void ensureListener();
