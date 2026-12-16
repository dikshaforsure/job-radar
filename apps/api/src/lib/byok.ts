import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { env } from "../config.js";
import { db } from "../db/client.js";
import { byokKeys } from "../db/schema.js";

/**
 * Envelope encryption for user-supplied AI keys. Each key is sealed with its own random data key
 * (AES-256-GCM); the data key is sealed with the master key. Rotating the master key means
 * re-wrapping the data keys only. Plaintext keys are never logged or returned by the API.
 */

const b64 = (b: Buffer) => b.toString("base64");

function seal(key: Buffer, plaintext: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return [b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}

function open(key: Buffer, sealed: string): Buffer {
  const [iv, tag, ct] = sealed.split(".").map((s) => Buffer.from(s, "base64"));
  if (!iv || !tag || !ct) throw new Error("malformed sealed value");
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** 32-byte master key from BYOK_MASTER_KEY (base64 or any long secret, hashed down). */
export function masterKey(): Buffer | null {
  const raw = env.BYOK_MASTER_KEY;
  if (!raw) return null;
  const asB64 = Buffer.from(raw, "base64");
  return asB64.length === 32 ? asB64 : createHash("sha256").update(raw).digest();
}

export const byokEnabled = () => masterKey() !== null;

export function encryptSecret(secret: string, master: Buffer): { secret: string; wrappedKey: string } {
  const dataKey = randomBytes(32);
  return { secret: seal(dataKey, Buffer.from(secret, "utf8")), wrappedKey: seal(master, dataKey) };
}

export function decryptSecret(row: { secret: string; wrappedKey: string }, master: Buffer): string {
  return open(open(master, row.wrappedKey), row.secret).toString("utf8");
}

export async function saveUserKey(userId: string, apiKey: string) {
  const master = masterKey();
  if (!master) throw new Error("BYOK is not configured on this server.");
  const sealed = encryptSecret(apiKey, master);
  const last4 = apiKey.slice(-4);
  await db
    .insert(byokKeys)
    .values({ userId, ...sealed, last4 })
    .onConflictDoUpdate({ target: byokKeys.userId, set: { ...sealed, last4, createdAt: new Date(), lastUsedAt: null } });
  return { last4 };
}

/** The user's own Gemini key, or null. Errors (bad master key, tampering) count as "no key". */
export async function userApiKey(userId: string | null): Promise<string | null> {
  const master = masterKey();
  if (!userId || !master) return null;
  const [row] = await db.select().from(byokKeys).where(eq(byokKeys.userId, userId)).limit(1);
  if (!row) return null;
  try {
    const key = decryptSecret(row, master);
    void db.update(byokKeys).set({ lastUsedAt: new Date() }).where(eq(byokKeys.userId, userId)).catch(() => undefined);
    return key;
  } catch {
    return null;
  }
}
