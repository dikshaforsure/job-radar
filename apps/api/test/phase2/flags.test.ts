import "./env.js";
import { ADMIN3_EMAIL } from "../phase1/env.js";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { signUp } from "../phase1/helpers.js";
import { db } from "../../src/db/client.js";
import { featureFlags } from "../../src/db/schema.js";

afterAll(async () => {
  await db.delete(featureFlags).where(eq(featureFlags.key, "feature:referrals"));
});

describe("feature switches", () => {
  it("lets an admin switch referrals off, which answers 503, and back on", async () => {
    const admin = await signUp(ADMIN3_EMAIL);
    const user = await signUp();
    expect((await user.get("/api/admin/flags")).status).toBe(403);

    const list = await admin.get("/api/admin/flags");
    expect(list.status).toBe(200);
    expect(list.body.items.find((f: { key: string }) => f.key === "feature:referrals")).toMatchObject({ enabled: true, rollout: 100, killedByEnv: false });
    expect(list.body.breakers.map((b: { name: string }) => b.name)).toEqual(expect.arrayContaining(["gemini", "groq"]));

    expect((await admin.put("/api/admin/flags/feature:nope").send({ enabled: false })).status).toBe(404);
    expect((await admin.put("/api/admin/flags/feature:referrals").send({ enabled: false })).status).toBe(200);
    const off = await user.get("/api/referrals");
    expect(off.status).toBe(503);
    expect(off.body.error).toMatch(/switched off/);

    await admin.put("/api/admin/flags/feature:referrals").send({ enabled: true, rollout: 100 });
    expect((await user.get("/api/referrals")).status).not.toBe(503);
  });
});
