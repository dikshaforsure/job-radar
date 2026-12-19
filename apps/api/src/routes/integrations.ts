import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { and, desc, eq, gt, gte, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { checkScam, classifyEmail, evaluateEligibility, extractJobRules, matchEmailToApplication, roleKeys, statusFromEmail, type Profile } from "@jobradar/shared";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { applicationEvents, applications, applyQueue, connections, inboundEmails, jobs, resumeVersions, resumeViews, telegramSources, user } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import { logger } from "../lib/logger.js";
import { baseResume, enqueueJob, markApplied, sha256 } from "../services/apply.js";
import { findJobByUrl } from "../services/lookup.js";
import { sendTelegram } from "../services/notify.js";
import { renderResumePdf } from "../services/pdf.js";
import { resolveLink } from "../services/resolver.js";
import { getProfile } from "./profile.js";
import { DEFAULT_QUESTIONS } from "@jobradar/style";
import { answerBank } from "../db/schema.js";

// ================================================================ inbound email
/**
 * Called by the Cloudflare Email Worker. The body is signed: HMAC-SHA256 over
 * `${timestamp}.${rawBody}` with INBOUND_EMAIL_SECRET, sent as `sha256=<hex>`.
 */
export const inboundRouter = Router();
inboundRouter.use(express.raw({ type: "*/*", limit: "1mb" }));

export function signInbound(secret: string, timestamp: string, raw: string | Buffer) {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest("hex")}`;
}

const InboundBody = z.object({
  to: z.string().max(2000),
  from: z.string().max(500),
  subject: z.string().max(1000).default(""),
  text: z.string().max(200_000).default(""),
  messageId: z.string().max(500).nullable().default(null),
});

inboundRouter.post(
  "/email",
  handler(async (req, res) => {
    if (!env.INBOUND_EMAIL_SECRET) throw new HttpError(503, "Inbound email isn't configured.", "not_configured");
    const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const ts = String(req.headers["x-jobradar-timestamp"] ?? "");
    const sig = String(req.headers["x-jobradar-signature"] ?? "");
    const tsNum = Number(ts);
    if (!ts || !Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) throw new HttpError(401, "Stale or missing timestamp.", "bad_signature");
    const expected = Buffer.from(signInbound(env.INBOUND_EMAIL_SECRET, ts, raw));
    const given = Buffer.from(sig);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new HttpError(401, "Bad signature.", "bad_signature");

    let json: unknown;
    try {
      json = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new HttpError(400, "Body must be JSON.", "invalid_input");
    }
    const mail = parse(InboundBody, json);
    const token = mail.to.toLowerCase().match(/\bu-([a-f0-9]{8,40})@/)?.[1];
    const [conn] = token ? await db.select({ userId: connections.userId }).from(connections).where(eq(connections.inboxToken, token)).limit(1) : [];
    // Unknown address: accept and drop, without saying whether the address exists.
    if (!conn) return void res.status(202).json({ accepted: true });
    const userId = conn.userId;

    if (mail.messageId) {
      const [dupe] = await db.select({ id: inboundEmails.id }).from(inboundEmails).where(and(eq(inboundEmails.userId, userId), eq(inboundEmails.messageId, mail.messageId))).limit(1);
      if (dupe) return void res.json({ matched: false, duplicate: true, kind: null, applicationId: null, moved: null });
    }

    const cls = classifyEmail(mail);
    const apps = await db.select({ id: applications.id, companyName: applications.companyName, title: applications.title, url: applications.url, status: applications.status }).from(applications).where(and(eq(applications.userId, userId), ne(applications.status, "withdrawn")));
    const match = cls.kind === "other" ? null : matchEmailToApplication(mail, apps);
    const app = match ? apps.find((a) => a.id === match.applicationId) : undefined;
    // Only confident classifications move a card; weaker ones are stored as evidence for the user.
    const target = app && cls.confidence >= 0.8 ? statusFromEmail(cls.kind, app.status) : null;
    const now = new Date();

    const recorded = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(inboundEmails)
        .values({ userId, applicationId: app?.id ?? null, messageId: mail.messageId, fromAddr: mail.from.slice(0, 300), subject: mail.subject.slice(0, 500), kind: cls.kind, confidence: Math.round(cls.confidence * 100), evidence: cls.evidence, movedTo: target, body: mail.text.slice(0, 50_000) })
        .onConflictDoNothing()
        .returning({ id: inboundEmails.id });
      // A concurrent redelivery got here first (same Message-ID): it already moved the card.
      if (!inserted.length) return false;
      if (app) {
        await tx
          .update(applications)
          .set({ ...(target ? { status: target } : {}), lastSignalAt: now, updatedAt: now })
          .where(and(eq(applications.id, app.id), eq(applications.userId, userId)));
        await tx.insert(applicationEvents).values({ applicationId: app.id, userId, type: "email", data: { kind: cls.kind, evidence: cls.evidence, from: mail.from.slice(0, 200), movedTo: target } });
      }
      return true;
    });
    if (!recorded) return void res.json({ matched: false, duplicate: true, kind: null, applicationId: null, moved: null });
    res.json({ matched: !!app, kind: cls.kind, applicationId: app?.id ?? null, moved: target });
  }),
);

// ================================================================ telegram
export const telegramRouter = Router();
telegramRouter.use(express.json({ limit: "256kb" }));

interface TgMessage {
  message_id: number;
  chat: { id: number; type: string; username?: string; title?: string };
  text?: string;
  caption?: string;
  entities?: { type: string; offset: number; length: number; url?: string }[];
  caption_entities?: { type: string; offset: number; length: number; url?: string }[];
}

export function linksIn(m: TgMessage): string[] {
  const text = m.text ?? m.caption ?? "";
  const ents = [...(m.entities ?? []), ...(m.caption_entities ?? [])];
  const urls = ents.flatMap((e) => (e.type === "text_link" && e.url ? [e.url] : e.type === "url" ? [text.substr(e.offset, e.length)] : []));
  for (const u of text.match(/https?:\/\/[^\s<>"')]+/gi) ?? []) urls.push(u);
  return [...new Set(urls.map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)))].slice(0, 5);
}

const statusWord = { eligible: "You look eligible", needs_info: "Some rules need your details", mismatch: "You don't meet a stated rule" } as Record<string, string>;

async function handlePrivate(m: TgMessage) {
  const chatId = String(m.chat.id);
  const text = (m.text ?? m.caption ?? "").trim();
  const start = text.match(/^\/start(?:@\w+)?\s+([A-Z0-9]{8})\b/i);
  if (start) {
    const code = start[1]!.toUpperCase();
    const [conn] = await db.select().from(connections).where(and(eq(connections.telegramLinkCode, code), gt(connections.telegramLinkExpiresAt, new Date()))).limit(1);
    if (!conn) return sendTelegram(chatId, "That link code has expired. Open Job Radar → Connections and get a new one.");
    await db.transaction(async (tx) => {
      await tx.update(connections).set({ telegramChatId: null }).where(eq(connections.telegramChatId, chatId));
      await tx.update(connections).set({ telegramChatId: chatId, telegramLinkCode: null, telegramLinkExpiresAt: null }).where(eq(connections.userId, conn.userId));
    });
    return sendTelegram(chatId, "Linked. Forward any job post here and I'll check it against your profile and add it to your apply queue.");
  }
  const [conn] = await db.select({ userId: connections.userId }).from(connections).where(eq(connections.telegramChatId, chatId)).limit(1);
  if (!conn) return sendTelegram(chatId, "This chat isn't linked yet. In Job Radar, open Connections and tap Link Telegram.");

  const links = linksIn(m);
  if (!links.length) return sendTelegram(chatId, "Forward a job post with an apply link, or paste the link.");
  const scam = checkScam({ text, url: links[0] });
  if (scam.level === "block") return sendTelegram(chatId, `Careful: this looks like a scam.\n${scam.reasons.map((r) => `• ${r}`).join("\n")}\nI didn't add it.`);
  try {
    const r = await resolveLink(links[0]!, conn.userId);
    if (!r.jobId) return sendTelegram(chatId, r.message);
    const [job] = await db.select({ title: jobs.title, companyName: jobs.companyName, structured: jobs.structured }).from(jobs).where(eq(jobs.id, r.jobId)).limit(1);
    const profile = (await getProfile(conn.userId))?.data;
    const lines = [`${job!.title} at ${job!.companyName}`];
    if (profile) {
      const el = evaluateEligibility(profile, job!.structured);
      lines.push(`${statusWord[el.overall] ?? el.overall}.`);
      for (const c of el.checks.filter((c) => c.status !== "pass").slice(0, 3)) lines.push(`• ${c.detail}`);
      await enqueueJob(conn.userId, r.jobId);
      lines.push("Added to your apply queue with a tailored resume.");
    } else lines.push("Finish your profile in Job Radar to see eligibility.");
    if (scam.level === "caution") lines.push(`Note: ${scam.reasons[0]}`);
    lines.push(`${env.PUBLIC_URL}/jobs/${r.jobId}`);
    return sendTelegram(chatId, lines.join("\n"));
  } catch (e) {
    return sendTelegram(chatId, e instanceof HttpError ? e.message : "I couldn't read that link.");
  }
}

async function handleChannel(m: TgMessage) {
  const ids = [String(m.chat.id), m.chat.username ? `@${m.chat.username}`.toLowerCase() : ""].filter(Boolean);
  const sources = await db.select({ chatId: telegramSources.chatId }).from(telegramSources).where(eq(telegramSources.enabled, true));
  if (!sources.some((s) => ids.includes(s.chatId.toLowerCase()))) return;
  const text = m.text ?? m.caption ?? "";
  if (checkScam({ text }).level === "block") return;
  for (const url of linksIn(m).slice(0, 3)) {
    if (checkScam({ text, url }).level === "block") continue;
    try {
      await resolveLink(url, null);
    } catch {
      // Expired or unreadable links in channel posts are common; skip them.
    }
  }
}

telegramRouter.post("/webhook", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const secret = env.TELEGRAM_WEBHOOK_SECRET;
    const given = String(req.headers["x-telegram-bot-api-secret-token"] ?? "");
    if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
      res.status(403).json({ error: "forbidden", message: "Bad secret." });
      return;
    }
    const update = req.body as { message?: TgMessage; channel_post?: TgMessage };
    // Answer Telegram right away; work that fails is logged, never retried into a loop.
    res.json({ ok: true });
    try {
      if (update.message && update.message.chat.type === "private") await handlePrivate(update.message);
      else if (update.channel_post) await handleChannel(update.channel_post);
    } catch (e) {
      logger.warn({ err: (e as Error).message }, "telegram update failed");
    }
  } catch (e) {
    next(e);
  }
});

// ================================================================ browser extension
export const extRouter = Router();

/** Extensions call the API from chrome-extension:// origins with a bearer token (no cookies). */
extRouter.use((req, res, next) => {
  const origin = String(req.headers.origin ?? "");
  if (/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "origin");
    res.setHeader("access-control-allow-headers", "authorization, content-type");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-max-age", "600");
  }
  if (req.method === "OPTIONS") return void res.status(204).end();
  next();
});
extRouter.use(express.json({ limit: "32kb" }));

interface ExtRequest extends Request {
  userId: string;
}
extRouter.use(async (req, res, next) => {
  try {
    const token = String(req.headers.authorization ?? "").match(/^Bearer\s+(jrx_[A-Za-z0-9_-]{20,})$/)?.[1];
    if (!token) throw new HttpError(401, "Missing extension token.", "unauthenticated");
    const [c] = await db.select({ userId: connections.userId }).from(connections).where(eq(connections.extensionTokenHash, sha256(token))).limit(1);
    if (!c) throw new HttpError(401, "This extension token was revoked. Create a new one in Job Radar → Connections.", "unauthenticated");
    (req as ExtRequest).userId = c.userId;
    next();
  } catch (e) {
    next(e);
  }
});

const UrlQ = z.object({ url: z.string().url().max(3000) });

async function queueFor(userId: string, jobId: string | null) {
  if (!jobId) return null;
  const [q] = await db.select().from(applyQueue).where(and(eq(applyQueue.userId, userId), eq(applyQueue.jobId, jobId))).limit(1);
  return q ?? null;
}

extRouter.get(
  "/autofill",
  handler(async (req, res) => {
    const userId = (req as ExtRequest).userId;
    const { url } = parse(UrlQ, req.query);
    const profile = (await getProfile(userId))?.data;
    if (!profile) throw new HttpError(409, "Set up your Job Radar profile first.", "no_profile");
    const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
    const jobId = await findJobByUrl(url);
    const q = await queueFor(userId, jobId);
    const bank = await db.select({ key: answerBank.key, question: answerBank.question, answer: answerBank.answer }).from(answerBank).where(eq(answerBank.userId, userId));
    const answers = q?.answers?.length ? q.answers.filter((a) => a.answer) : bank.filter((b) => b.answer);
    const name = profile.fullName ?? "";
    const [firstName, ...rest] = name.split(/\s+/);
    const c = profile.contact;
    const e = profile.education;
    const fromBank = (k: string) => bank.find((b) => b.key === k)?.answer || null;
    res.json({
      fields: {
        fullName: name || null,
        firstName: firstName || null,
        lastName: rest.join(" ") || null,
        email: c?.email ?? u?.email ?? null,
        phone: c?.phone ?? fromBank("phone"),
        linkedin: c?.linkedinUrl ?? fromBank("linkedin"),
        github: profile.githubUsername ? `https://github.com/${profile.githubUsername}` : fromBank("github"),
        portfolio: c?.portfolioUrl ?? fromBank("portfolio"),
        city: c?.city ?? null,
        degree: e.degree,
        branch: e.branch,
        institution: e.institution,
        batch: e.batch,
        cgpa: e.cgpa ? `${e.cgpa.value}` : null,
      },
      answers: answers.map(({ key, question, answer }) => ({ key, question, answer })),
      knownQuestions: DEFAULT_QUESTIONS.map((q) => q.key),
      resumeUrl: `/api/ext/resume.pdf?url=${encodeURIComponent(url)}`,
      jobId,
      queueId: q?.id ?? null,
    });
  }),
);

extRouter.get(
  "/resume.pdf",
  handler(async (req, res) => {
    const userId = (req as ExtRequest).userId;
    const { url } = parse(UrlQ, req.query);
    const q = await queueFor(userId, await findJobByUrl(url));
    let doc = null;
    if (q?.resumeVersionId) {
      const [rv] = await db.select().from(resumeVersions).where(and(eq(resumeVersions.id, q.resumeVersionId), eq(resumeVersions.userId, userId))).limit(1);
      if (rv?.approvedAt) doc = rv.doc;
    }
    doc ??= await baseResume(userId);
    const bytes = await renderResumePdf(doc);
    res.setHeader("content-type", "application/pdf");
    res.setHeader("cache-control", "private, no-store");
    res.end(Buffer.from(bytes));
  }),
);

extRouter.post(
  "/applied",
  handler(async (req, res) => {
    const userId = (req as ExtRequest).userId;
    const { url } = parse(UrlQ, req.body);
    const jobId = await findJobByUrl(url);
    if (!jobId) throw new HttpError(404, "This job isn't on Job Radar yet. Paste its link in Job Radar to track it.", "job_not_tracked");
    const q = await queueFor(userId, jobId);
    const r = await markApplied(userId, jobId, { source: "extension", resumeVersionId: q?.resumeVersionId ?? null });
    res.json({ applied: true, applicationId: r.application.id, created: r.created });
  }),
);

// ================================================================ public pages
export const publicRouter = Router();
publicRouter.use(express.json({ limit: "64kb" }));

const checkLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: () => env.PUBLIC_CHECK_LIMIT, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "rate_limited", message: "Too many checks. Try again in a few minutes." } });

const CheckBody = z.object({
  text: z.string().min(50, "Paste the full job description (at least 50 characters).").max(20_000),
  title: z.string().max(200).default(""),
  batch: z.number().int().min(2015).max(2035).nullable().default(null),
  degree: z.string().max(60).nullable().default(null),
  branch: z.string().max(80).nullable().default(null),
  cgpa: z.number().min(0).max(100).nullable().default(null),
  cgpaScale: z.union([z.literal(4), z.literal(10), z.literal(100)]).default(10),
  activeBacklogs: z.number().int().min(0).max(50).nullable().default(null),
});

publicRouter.post(
  "/check",
  checkLimit,
  handler(async (req, res) => {
    const b = parse(CheckBody, req.body);
    const structured = extractJobRules({ title: b.title, locationText: "", descriptionText: b.text });
    const hasAny = b.batch != null || b.degree || b.cgpa != null;
    let eligibility = null;
    if (hasAny) {
      const profile: Profile = {
        fullName: null,
        education: { degree: b.degree, branch: b.branch, institution: null, batch: b.batch, cgpa: b.cgpa != null ? { value: b.cgpa, scale: b.cgpaScale } : null, activeBacklogs: b.activeBacklogs },
        skills: [],
        projects: [],
        experienceMonths: 0,
        githubUsername: null,
        preferences: { roles: [], locations: [], modes: [], jobTypes: [], minStipendMonthly: null, minCtcLpa: null },
      };
      const r = evaluateEligibility(profile, structured);
      // No profile skills here, so skill checks would always say "missing": leave them out.
      eligibility = { ...r, checks: r.checks.filter((c) => !/skill/i.test(c.key)) };
    }
    res.json({ structured, eligibility });
  }),
);

interface PublicJob {
  id: string;
  title: string;
  companyName: string;
  locationText: string;
  firstSeenAt: Date;
  deadline: string | null;
  cities: string[];
  roles: string[];
  batches: number[];
  level: string;
  jobType: string;
  mode: string;
  pay: unknown;
}

let cache: { at: number; jobs: PublicJob[] } | null = null;
/** Public pages read a 2-minute snapshot so traffic spikes never hit the jobs table directly. Admin hides clear it. */
async function publicJobs(): Promise<PublicJob[]> {
  if (cache && Date.now() - cache.at < 2 * 60_000) return cache.jobs;
  const rows = await db
    .select({ id: jobs.id, title: jobs.title, companyName: jobs.companyName, locationText: jobs.locationText, firstSeenAt: jobs.firstSeenAt, deadline: jobs.deadline, structured: jobs.structured })
    .from(jobs)
    .where(and(isNull(jobs.closedAt), ne(jobs.source, "adzuna"), eq(jobs.hidden, false), eq(jobs.isIndia, true), eq(jobs.isTech, true), eq(jobs.isEntry, true), gte(jobs.firstSeenAt, new Date(Date.now() - 14 * 864e5))))
    .orderBy(desc(jobs.firstSeenAt))
    .limit(3000);
  const list = rows.map(({ structured: s, ...r }) => ({
    ...r,
    cities: [...new Set(s.locations.map((l) => l.city).filter((c): c is string => !!c))],
    roles: roleKeys(r.title),
    batches: s.batches ?? [],
    level: s.level,
    jobType: s.jobType,
    mode: s.mode,
    pay: s.pay,
  }));
  cache = { at: Date.now(), jobs: list };
  return list;
}
export const clearPublicCache = () => {
  cache = null;
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

publicRouter.get(
  "/jobs",
  handler(async (req, res) => {
    const q = parse(z.object({ city: z.string().max(60).optional(), role: z.string().max(60).optional(), batch: z.coerce.number().int().min(2015).max(2035).optional(), page: z.coerce.number().int().min(1).max(100).default(1) }), req.query);
    let list = await publicJobs();
    if (q.city) list = list.filter((j) => j.cities.some((c) => slug(c) === slug(q.city!)));
    if (q.role) list = list.filter((j) => j.roles.some((r) => slug(r) === slug(q.role!)));
    if (q.batch) list = list.filter((j) => j.batches.includes(q.batch!));
    const size = 30;
    res.setHeader("cache-control", "public, max-age=300, stale-while-revalidate=600");
    res.json({ items: list.slice((q.page - 1) * size, q.page * size), total: list.length, page: q.page, hasMore: list.length > q.page * size });
  }),
);

publicRouter.get(
  "/facets",
  handler(async (_req, res) => {
    const list = await publicJobs();
    const count = (vals: (string | number)[]) => {
      const m = new Map<string, number>();
      for (const v of vals) m.set(String(v), (m.get(String(v)) ?? 0) + 1);
      return [...m.entries()].map(([value, n]) => ({ value, slug: slug(value), count: n })).sort((a, b) => b.count - a.count);
    };
    res.setHeader("cache-control", "public, max-age=300, stale-while-revalidate=600");
    res.json({ total: list.length, cities: count(list.flatMap((j) => j.cities)), roles: count(list.flatMap((j) => j.roles)), batches: count(list.flatMap((j) => j.batches)).sort((a, b) => Number(a.value) - Number(b.value)) });
  }),
);

publicRouter.get(
  "/sitemap.xml",
  handler(async (_req, res) => {
    const list = await publicJobs();
    const base = env.PUBLIC_URL.replace(/\/$/, "");
    const paths = new Set(["/check", "/fresh"]);
    for (const j of list) {
      for (const c of j.cities) paths.add(`/fresh/city/${slug(c)}`);
      for (const r of j.roles) paths.add(`/fresh/role/${slug(r)}`);
      for (const b of j.batches) paths.add(`/fresh/batch/${b}`);
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...paths].map((p) => `  <url><loc>${base}${p}</loc><changefreq>daily</changefreq></url>`).join("\n")}\n</urlset>\n`;
    res.setHeader("content-type", "application/xml; charset=utf-8");
    res.setHeader("cache-control", "public, max-age=3600");
    res.send(xml);
  }),
);

// ================================================================ tracked resume links
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python|java\/|go-http|headless|lighthouse|monitor|scan/i;

function uaFamily(ua: string) {
  const mobile = /mobile|android|iphone/i.test(ua) ? " mobile" : "";
  const fam = /edg\//i.test(ua) ? "Edge" : /chrome\//i.test(ua) ? "Chrome" : /firefox\//i.test(ua) ? "Firefox" : /safari\//i.test(ua) ? "Safari" : "Other";
  return `${fam}${mobile}`;
}

/**
 * /r/:token: the resume link you put in an application. A view is logged when a person opens it
 * (bots and link previews skipped; the same visitor within 30 minutes counts once). Only a salted
 * hash of the IP and a browser family are kept.
 */
export async function resumeLinkHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const token = String(req.params.token ?? "");
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(token)) return void res.status(404).type("text").send("Not found");
    const [app] = await db.select({ id: applications.id, userId: applications.userId, resumeVersionId: applications.resumeVersionId }).from(applications).where(eq(applications.linkToken, token)).limit(1);
    if (!app) return void res.status(404).type("text").send("Not found");
    let doc = null;
    if (app.resumeVersionId) {
      const [rv] = await db.select({ doc: resumeVersions.doc }).from(resumeVersions).where(and(eq(resumeVersions.id, app.resumeVersionId), eq(resumeVersions.userId, app.userId))).limit(1);
      doc = rv?.doc ?? null;
    }
    if (!doc) {
      const p = await getProfile(app.userId);
      if (!p) return void res.status(404).type("text").send("Not found");
      doc = await baseResume(app.userId, p.data);
    }
    const ua = String(req.headers["user-agent"] ?? "");
    if (ua && !BOT_UA.test(ua) && req.method === "GET") {
      const ipHash = sha256(`${env.BETTER_AUTH_SECRET}|${req.ip ?? ""}`).slice(0, 32);
      const [recent] = await db
        .select({ id: resumeViews.id })
        .from(resumeViews)
        .where(and(eq(resumeViews.applicationId, app.id), eq(resumeViews.ipHash, ipHash), gte(resumeViews.viewedAt, new Date(Date.now() - 30 * 60_000))))
        .limit(1);
      if (!recent) await db.insert(resumeViews).values({ applicationId: app.id, ipHash, uaFamily: uaFamily(ua) });
    }
    const bytes = await renderResumePdf(doc);
    res.setHeader("content-type", "application/pdf");
    res.setHeader("content-disposition", `inline; filename="${(doc.name || "resume").replace(/[^a-z0-9._-]+/gi, "_")}.pdf"`);
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-robots-tag", "noindex");
    res.end(Buffer.from(bytes));
  } catch (e) {
    next(e);
  }
}

