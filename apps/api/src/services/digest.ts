import { and, eq, inArray } from "drizzle-orm";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { connections, interactions, profiles, user } from "../db/schema.js";
import { sendTelegram } from "./notify.js";
import { logger } from "../lib/logger.js";
import { buildFeed } from "./feed.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    logger.info({ to: to.replace(/(.).+(@.*)/, "$1***$2"), subject }, "digest (email not configured; skipped sending)");
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, html }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) logger.warn({ status: res.status }, "resend send failed");
  return res.ok;
}

/** Daily email: up to 5 fresh, eligible, strong matches the user hasn't been told about. */
export async function sendDailyDigests(): Promise<{ users: number; emailed: number }> {
  const rows = await db
    .select({ userId: profiles.userId, data: profiles.data, email: user.email, name: user.name, chatId: connections.telegramChatId })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .leftJoin(connections, eq(connections.userId, profiles.userId));
  let emailed = 0;
  for (const r of rows) {
    const feed = await buildFeed(r.userId, r.data, { freshOnly: true, bucket: "strong" });
    const candidates = feed.items.filter((i) => i.eligibility !== "mismatch");
    if (!candidates.length) continue;
    const already = new Set(
      (
        await db
          .select({ id: interactions.jobId })
          .from(interactions)
          .where(and(eq(interactions.userId, r.userId), eq(interactions.type, "notified"), inArray(interactions.jobId, candidates.map((c) => c.id))))
      ).map((x) => x.id),
    );
    const top = candidates.filter((c) => !already.has(c.id)).slice(0, 5);
    if (!top.length) continue;
    const list = top
      .map((j) => `<li><a href="${esc(env.PUBLIC_URL)}/jobs/${j.id}">${esc(j.title)}</a> at ${esc(j.companyName)} (${j.score}% match). ${esc(j.reasons[0] ?? "")}${j.source === "adzuna" ? ' Jobs by <a href="https://www.adzuna.in/">Adzuna</a>' : ""}</li>`)
      .join("");
    const html = `<p>Hi ${esc(r.name || "there")},</p><p>${top.length} new job${top.length > 1 ? "s" : ""} posted in the last 24 hours that fit your profile:</p><ul>${list}</ul><p>Apply early; fresh postings get reviewed first.</p>`;
    await sendEmail(r.email, `${top.length} fresh job${top.length > 1 ? "s" : ""} you're eligible for`, html);
    if (r.chatId) await sendTelegram(r.chatId, [`${top.length} fresh job${top.length > 1 ? "s" : ""} that fit your profile:`, ...top.map((j) => `• ${j.title} at ${j.companyName} (${j.score}%)${j.source === "adzuna" ? " · Jobs by Adzuna (https://www.adzuna.in/)" : ""}\n  ${env.PUBLIC_URL}/jobs/${j.id}`)].join("\n"));
    await db.insert(interactions).values(top.map((j) => ({ userId: r.userId, jobId: j.id, type: "notified" as const }))).onConflictDoNothing();
    emailed++;
  }
  return { users: rows.length, emailed };
}
