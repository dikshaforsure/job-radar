import { and, eq, isNull, lte, lt, sql } from "drizzle-orm";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { applications, connections, inboundEmails, reminders, user } from "../db/schema.js";
import { sendEmail } from "./digest.js";
import { sendTelegram } from "./notify.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Follow-up reminders (day 5 and day 10). Sent only while the application is still "applied"
 * with no newer signal; otherwise they quietly expire.
 */
export async function sendDueReminders(now = new Date()) {
  const due = await db
    .select({ r: reminders, status: applications.status, lastSignalAt: applications.lastSignalAt, appliedAt: applications.appliedAt, title: applications.title, companyName: applications.companyName, email: user.email, chatId: connections.telegramChatId })
    .from(reminders)
    .innerJoin(applications, eq(applications.id, reminders.applicationId))
    .innerJoin(user, eq(user.id, reminders.userId))
    .leftJoin(connections, eq(connections.userId, reminders.userId))
    .where(and(isNull(reminders.sentAt), isNull(reminders.dismissedAt), lte(reminders.dueAt, now)))
    .limit(500);
  let sent = 0;
  let expired = 0;
  for (const d of due) {
    const heardBack = d.lastSignalAt && d.appliedAt && d.lastSignalAt.getTime() > d.appliedAt.getTime() + 60_000;
    if (d.status !== "applied" || heardBack) {
      await db.update(reminders).set({ dismissedAt: now }).where(eq(reminders.id, d.r.id));
      expired++;
      continue;
    }
    const days = d.r.kind === "follow_up_5" ? 5 : 10;
    const text = `No reply from ${d.companyName} about ${d.title} after ${days} days. A short follow-up is reasonable now. Job Radar has a draft ready: ${env.PUBLIC_URL}/board`;
    const viaTg = d.chatId ? await sendTelegram(d.chatId, text) : false;
    const viaMail = env.RESEND_API_KEY ? await sendEmail(d.email, `Follow up with ${d.companyName}?`, `<p>${esc(text)}</p>`) : false;
    // Mark sent even when no channel is configured: the board shows due reminders either way.
    await db.update(reminders).set({ sentAt: now }).where(eq(reminders.id, d.r.id));
    if (viaTg || viaMail) sent++;
  }
  return { due: due.length, sent, expired };
}

/** Email bodies are kept 30 days so the user can check evidence; only the classification stays after. */
export async function purgeOldEmailBodies(now = new Date()) {
  const r = await db
    .update(inboundEmails)
    .set({ body: null })
    .where(and(lt(inboundEmails.receivedAt, new Date(now.getTime() - 30 * 864e5)), sql`${inboundEmails.body} is not null`))
    .returning({ id: inboundEmails.id });
  return { purged: r.length };
}
