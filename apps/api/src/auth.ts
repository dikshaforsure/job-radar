import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { fromNodeHeaders } from "better-auth/node";
import type { NextFunction, Request, Response } from "express";
import { env } from "./config.js";
import { db } from "./db/client.js";
import { account, session, user, verification } from "./db/schema.js";

export const auth = betterAuth({
  baseURL: env.PUBLIC_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.PUBLIC_URL],
  database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification } }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  socialProviders:
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {},
  // No cookieCache: it would keep a signed-out or deleted account's session valid for its maxAge.
  // The session lookup is one indexed read; the feed's cost is in scoring, which is cached instead.
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  advanced: { useSecureCookies: env.PUBLIC_URL.startsWith("https://") },
});

export interface AuthedRequest extends Request {
  userId: string;
  userEmail: string;
}

/** Rejects requests without a valid session; every query downstream is scoped to req.userId. */
export async function requireUser(req: Request, res: Response, next: NextFunction) {
  try {
    const s = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!s) return res.status(401).json({ error: "unauthenticated", message: "Please sign in." });
    (req as AuthedRequest).userId = s.user.id;
    (req as AuthedRequest).userEmail = s.user.email.toLowerCase();
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!env.ADMIN_EMAILS.includes((req as AuthedRequest).userEmail)) return res.status(403).json({ error: "forbidden", message: "Admins only." });
  next();
}
