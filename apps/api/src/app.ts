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
import { aiAvailable, env } from "./config.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // Caddy / Cloudflare Tunnel in front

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
  app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false }));

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("select 1");
      res.json({ ok: true, ai: aiAvailable(), google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // Better Auth reads the raw body itself, so it is mounted before express.json().
  const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
  app.use("/api/auth/sign-in", authLimit);
  app.use("/api/auth/sign-up", authLimit);
  app.all("/api/auth/*splat", toNodeHandler(auth));

  app.use(express.json({ limit: "200kb" }));
  app.use("/api/profile", requireUser, profileRouter);
  app.use("/api/jobs", requireUser, jobsRouter);
  app.use("/api/applications", requireUser, applicationsRouter);
  app.use("/api/admin", requireUser, requireAdmin, adminRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "not_found", message: "No such endpoint." }));
  app.use(errorHandler);
  return app;
}
