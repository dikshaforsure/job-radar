import { randomUUID } from "node:crypto";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { toNodeHandler } from "better-auth/node";
import { auth, requireAdmin, requireUser } from "./auth.js";
import { pool } from "./db/client.js";
import { errorHandler } from "./lib/http.js";
import { logger } from "./lib/logger.js";
import { adminRouter } from "./routes/admin.js";
import { applicationsRouter } from "./routes/applications.js";
import { jobsRouter } from "./routes/jobs.js";
import { profileRouter } from "./routes/profile.js";
import { accountRouter, calendarRouter, phase2PublicRouter, referralsRouter } from "./routes/phase2.js";
import { directoryPublicRouter, directoryRouter } from "./routes/directory.js";
import { eventsHandler } from "./services/live.js";
import { httpMetrics, metricsHandler } from "./services/metrics.js";
import { answersRouter, connectionsRouter, drivesRouter, queueRouter, remindersRouter, resumesRouter } from "./routes/apply.js";
import { flagGate } from "./lib/flags.js";
import { extRouter, inboundRouter, publicRouter, resumeLinkHandler, telegramRouter } from "./routes/integrations.js";
import { aiAvailable, env } from "./config.js";
import { clientIpFrom } from "./lib/clientIp.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // Caddy / Cloudflare Tunnel in front
  if (env.CLIENT_IP_HEADER) {
    const header = env.CLIENT_IP_HEADER;
    app.use((req, _res, next) => {
      const ip = clientIpFrom(req.headers, header, env.PROXY_SECRET);
      if (ip) Object.defineProperty(req, "ip", { value: ip, configurable: true });
      next();
    });
  }

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers["x-request-id"] as string) || randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === "/api/health" },
    }),
  );
  app.use(helmet({ contentSecurityPolicy: false })); // The API serves JSON only; the web app sets its own CSP.
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: env.API_RATE_LIMIT, standardHeaders: "draft-8", legacyHeaders: false }));

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("select 1");
      res.json({ ok: true, ai: aiAvailable(), google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use("/api", httpMetrics);
  app.get("/metrics", metricsHandler);

  // Better Auth reads the raw body itself, so it is mounted before express.json().
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: env.AUTH_RATE_LIMIT, standardHeaders: "draft-8", legacyHeaders: false });
  app.use("/api/auth/sign-in", authLimit);
  app.use("/api/auth/sign-up", authLimit);
  app.all("/api/auth/*splat", toNodeHandler(auth));

  // Signed or token-authenticated integrations read their own bodies (raw for HMAC).
  app.use("/api/inbound", flagGate("feature:inbound_email"), inboundRouter);
  app.use("/api/telegram", flagGate("feature:telegram"), telegramRouter);
  app.use("/api/ext", extRouter);
  app.use("/api/public", publicRouter);
  app.use("/api/public", phase2PublicRouter);
  app.use("/api/public", directoryPublicRouter);
  app.use("/cal", calendarRouter);
  app.get("/r/:token", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }), resumeLinkHandler);

  app.use(express.json({ limit: "200kb" }));
  app.use("/api/profile", requireUser, profileRouter);
  app.use("/api/jobs", requireUser, jobsRouter);
  app.use("/api/applications", requireUser, applicationsRouter);
  app.use("/api/answers", requireUser, answersRouter);
  app.use("/api/queue", requireUser, queueRouter);
  app.use("/api/resumes", requireUser, resumesRouter);
  app.use("/api/connections", requireUser, connectionsRouter);
  app.use("/api/reminders", requireUser, remindersRouter);
  app.use("/api/drives", requireUser, drivesRouter);
  app.use("/api/account", requireUser, accountRouter);
  app.use("/api/referrals", requireUser, flagGate("feature:referrals"), referralsRouter);
  app.use("/api/directory", requireUser, directoryRouter);
  app.use("/api/events", requireUser, eventsHandler);
  app.use("/api/admin", requireUser, requireAdmin, adminRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "not_found", message: "No such endpoint." }));
  app.use(errorHandler);
  return app;
}
