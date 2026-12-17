import "./env.js";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { expect } from "vitest";
import { extractJobRules, type Profile } from "@jobradar/shared";
import { createApp } from "../../src/app.js";
import { db } from "../../src/db/client.js";
import { jobs } from "../../src/db/schema.js";
import { inArray } from "drizzle-orm";

export const app = createApp();
export const ORIGIN = "http://localhost:5173";
export const uid = () => randomUUID().slice(0, 8);

export async function signUp(email = `u-${uid()}@example.test`, name = "Test User") {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/sign-up/email").set("origin", ORIGIN).send({ email, password: "test-password-123", name });
  expect(res.status, res.text).toBe(200);
  return agent;
}
export type Agent = Awaited<ReturnType<typeof signUp>>;

export const profile: Profile = {
  fullName: "Asha Rao",
  education: { degree: "B.Tech", branch: "CSE", institution: "Test Institute", batch: 2026, cgpa: { value: 8.1, scale: 10 }, activeBacklogs: 0 },
  skills: [
    { name: "React", evidence: "project" },
    { name: "Node.js", evidence: "project" },
    { name: "SQL", evidence: "claimed" },
  ],
  projects: [{ name: "Campus Hub", description: "A React and Node.js app for club events.", skills: ["React", "Node.js"], url: null }],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: ["Software Engineer"], locations: ["Bengaluru"], modes: [], jobTypes: ["full_time"], minStipendMonthly: null, minCtcLpa: null },
};

export async function userWithProfile(name?: string) {
  const agent = await signUp(undefined, name);
  const res = await agent.put("/api/profile").send({ profile, version: 0 });
  expect(res.status, res.text).toBe(200);
  return agent;
}

export const DESC = `We are hiring Software Engineers from the 2025 and 2026 batch.
Requirements: React, Node.js and SQL. B.Tech/B.E. in CSE or IT with minimum 7 CGPA.
Nice to have: Docker.`;

const made: string[] = [];
/** Files share one database: leftover jobs push other files' jobs off the first feed page. */
export const removeJobs = async () => {
  if (made.length) await db.delete(jobs).where(inArray(jobs.id, made));
};

export async function makeJob(over: Partial<typeof jobs.$inferInsert> = {}) {
  const id = uid();
  const title = over.title ?? "Software Engineer, New Grad";
  const companyName = over.companyName ?? `Testco${id}`;
  const url = `https://boards.greenhouse.io/t${id}/jobs/1`;
  const [row] = await db
    .insert(jobs)
    .values({
      source: "greenhouse",
      companyName,
      title,
      url,
      applyUrl: url,
      locationText: "Bengaluru, India",
      descriptionText: DESC,
      rawHash: "h",
      isIndia: true,
      isTech: true,
      isEntry: true,
      dedupeKey: `greenhouse:t${id}:1`,
      externalId: "1",
      structured: extractJobRules({ title, locationText: "Bengaluru, India", descriptionText: over.descriptionText ?? DESC }),
      ...over,
    })
    .returning();
  made.push(row!.id);
  return row!;
}
