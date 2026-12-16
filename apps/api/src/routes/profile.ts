import { Router } from "express";
import multer from "multer";
import { eq, sql } from "drizzle-orm";
import { Profile } from "@jobradar/shared";
import { db } from "../db/client.js";
import { profiles } from "../db/schema.js";
import { handler, HttpError, parse } from "../lib/http.js";
import type { AuthedRequest } from "../auth.js";
import { draftToProfile, extractResume, pdfToText } from "../services/resume.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

export async function getProfile(userId: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return row ?? null;
}

export const profileRouter = Router();

profileRouter.get(
  "/",
  handler(async (req, res) => {
    const row = await getProfile((req as AuthedRequest).userId);
    res.json({ profile: row?.data ?? null, version: row?.version ?? 0 });
  }),
);

/** Save the confirmed profile. The client sends back the version it edited (optimistic locking). */
profileRouter.put(
  "/",
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    const data = parse(Profile, req.body?.profile);
    const expected = Number(req.body?.version ?? 0);
    const existing = await getProfile(userId);
    if (existing && existing.version !== expected) throw new HttpError(409, "Your profile changed in another tab. Reload and try again.", "version_conflict");
    const [row] = await db
      .insert(profiles)
      .values({ userId, data, version: 1 })
      .onConflictDoUpdate({ target: profiles.userId, set: { data, version: sql`${profiles.version} + 1`, updatedAt: new Date() } })
      .returning();
    res.json({ profile: row!.data, version: row!.version });
  }),
);

/** Read a resume PDF into a draft profile. The file is never stored; the user confirms the draft. */
profileRouter.post(
  "/resume",
  upload.single("resume"),
  handler(async (req, res) => {
    const userId = (req as AuthedRequest).userId;
    if (!req.file) throw new HttpError(400, "Attach a PDF in the 'resume' field.", "no_file");
    const text = await pdfToText(req.file.buffer);
    const existing = await getProfile(userId);
    const { draft, source, note } = await extractResume(text, userId);
    res.json({ draft: draftToProfile(draft, existing?.data), source, note: note ?? null, textChars: text.length });
  }),
);
