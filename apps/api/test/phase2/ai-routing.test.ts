import "./ai-env.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../../src/db/client.js";
import { aiRuns, featureFlags } from "../../src/db/schema.js";
import { AiUnavailableError, runAiTask, type AiTask } from "../../src/ai/runAiTask.js";
import { extractJdTask, extractResumeTask, fitCheckTask } from "../../src/ai/tasks.js";
import { env } from "../../src/config.js";
import { breakerOf, providerOf, ProviderError, setProvidersForTest, type Provider } from "../../src/ai/providers.js";
import { routeFor } from "../../src/ai/routing.js";
import { Breaker } from "../../src/lib/breaker.js";
import { bucketOf, clearFlagCache, isEnabled } from "../../src/lib/flags.js";
import { aiExtractJob, jobsToExtract } from "../../src/services/jobs.js";
import { makeJob, removeJobs, uid } from "../phase1/helpers.js";

const task = (name = "t_route"): AiTask<{ answer: string }> => ({ name, promptVersion: `v-${uid()}`, system: "Answer.", schema: z.object({ answer: z.string() }), maxOutputTokens: 50 });

function fake(name: string, behave: (model: string) => string | Error) {
  const calls: string[] = [];
  const p: Provider = {
    name,
    configured: () => true,
    async call({ model }) {
      calls.push(model);
      const r = behave(model);
      if (r instanceof Error) throw r;
      return { text: r, inputTokens: 100, outputTokens: 20 };
    },
  };
  return { p, calls };
}

afterEach(() => setProvidersForTest(null));

describe("circuit breaker", () => {
  it("opens after the threshold, half-opens after the cool-down, and closes on success", () => {
    const b = new Breaker(3, 60_000, 30_000);
    for (let i = 0; i < 3; i++) b.failure(1000 + i);
    expect(b.state(1003)).toBe("open");
    expect(b.allow(1003)).toBe(false);
    expect(b.allow(31_003)).toBe(true); // one trial
    expect(b.allow(31_004)).toBe(false); // not two
    b.failure(31_005);
    expect(b.state(31_006)).toBe("open");
    expect(b.allow(61_006)).toBe(true);
    b.success();
    expect(b.state(61_007)).toBe("closed");
  });

  it("forgets failures outside the window", () => {
    const b = new Breaker(3, 1000, 5000);
    b.failure(0);
    b.failure(10);
    b.failure(2000);
    expect(b.state(2001)).toBe("closed");
  });
});

describe("model routing and fallback", () => {
  it("routes come from AI_ROUTES, then the defaults", () => {
    expect(routeFor("t_route").map((r) => `${r.provider}:${r.model}`)).toEqual(["gemini:cheap", "gemini:strong", "groq:fallback"]);
    expect(routeFor("unknown_task")[1]?.provider).toBe("groq");
  });

  it("uses the cheapest model when it answers well", async () => {
    const g = fake("gemini", () => JSON.stringify({ answer: "ok" }));
    setProvidersForTest({ gemini: g.p, groq: fake("groq", () => "{}").p });
    expect(await runAiTask(task(), { Q: "hi" }, { cache: false })).toEqual({ answer: "ok" });
    expect(g.calls).toEqual(["cheap"]);
  });

  it("moves to the next model on invalid output, and to the next provider on errors", async () => {
    const g = fake("gemini", (m) => (m === "cheap" ? "not json" : new ProviderError("503", 503)));
    const q = fake("groq", () => JSON.stringify({ answer: "from groq" }));
    setProvidersForTest({ gemini: g.p, groq: q.p });
    const t = task();
    expect(await runAiTask(t, { Q: "hi" }, { cache: false })).toEqual({ answer: "from groq" });
    expect(g.calls).toEqual(["cheap", "strong"]);
    const runs = await db.select().from(aiRuns).where(eq(aiRuns.promptVersion, t.promptVersion));
    expect(runs.map((r) => [r.model, r.ok, r.error])).toEqual([
      ["gemini:cheap", false, "schema_invalid"],
      ["gemini:strong", false, "503"],
      ["groq:fallback", true, null],
    ]);
  });

  it("skips a provider whose circuit is open", async () => {
    const g = fake("gemini", () => JSON.stringify({ answer: "x" }));
    const q = fake("groq", () => JSON.stringify({ answer: "groq" }));
    setProvidersForTest({ gemini: g.p, groq: q.p });
    for (let i = 0; i < 5; i++) breakerOf("gemini").failure();
    expect(await runAiTask(task(), { Q: "hi" }, { cache: false })).toEqual({ answer: "groq" });
    expect(g.calls).toEqual([]);
  });

  it("reports invalid_output when every model answers badly, provider when all fail", async () => {
    setProvidersForTest({ gemini: fake("gemini", () => "{}").p, groq: fake("groq", () => "[]").p });
    await expect(runAiTask(task(), { Q: "x" }, { cache: false })).rejects.toMatchObject({ reason: "invalid_output" });
    setProvidersForTest({ gemini: fake("gemini", () => new ProviderError("down")).p, groq: fake("groq", () => new ProviderError("down")).p });
    await expect(runAiTask(task(), { Q: "x" }, { cache: false })).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it("serves a cached answer without calling any model", async () => {
    const g = fake("gemini", () => JSON.stringify({ answer: "first" }));
    setProvidersForTest({ gemini: g.p, groq: fake("groq", () => "{}").p });
    const t = task();
    await runAiTask(t, { Q: "same" });
    await runAiTask(t, { Q: "same" });
    expect(g.calls).toHaveLength(1);
  });
});

describe("personal data", () => {
  afterEach(() => void (env.GEMINI_PAID_TIER = false));
  const setup = () => {
    const g = fake("gemini", () => JSON.stringify({ answer: "gemini" }));
    const q = fake("groq", () => JSON.stringify({ answer: "groq" }));
    setProvidersForTest({ gemini: g.p, groq: q.p });
    return { g, q };
  };

  it("never goes to a free-tier Gemini key, even when Groq fails", async () => {
    const { g } = setup();
    expect(await runAiTask({ ...task(), personal: true }, { Q: "resume" }, { cache: false })).toEqual({ answer: "groq" });
    setProvidersForTest({ gemini: g.p, groq: fake("groq", () => new ProviderError("down")).p });
    await expect(runAiTask({ ...task(), personal: true }, { Q: "resume" }, { cache: false })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(g.calls).toEqual([]);
  });

  it("may use Gemini once the key is on a paid plan", async () => {
    const { g } = setup();
    env.GEMINI_PAID_TIER = true;
    await runAiTask({ ...task(), personal: true }, { Q: "resume" }, { cache: false });
    expect(g.calls).toEqual(["cheap"]);
  });

  it("resume reading and fit checks are marked personal; job descriptions aren't", () => {
    expect([extractResumeTask.personal, fitCheckTask.personal, extractJdTask.personal]).toEqual([true, true, undefined]);
    expect(routeFor("extract_jd").every((r) => r.provider === "gemini")).toBe(true);
    for (const t of ["extract_resume", "fit_check"]) expect(routeFor(t)[0]?.provider).toBe("groq");
  });
});

describe("reading stored jobs", () => {
  it("picks up a job AI never read, and drops it once read", async () => {
    const job = await makeJob();
    expect(await jobsToExtract(1000)).toContain(job.id);
    const jd = { level: "new_grad", batches: [2026], experienceMin: null, experienceMax: null, degrees: null, branches: null, minCgpa: null, minCgpaScale: null, maxActiveBacklogs: null, mustHaveSkills: ["Java"], niceToHaveSkills: [], stipendMonthlyInr: null, ctcLpaMin: null, ctcLpaMax: null, requiresForeignWorkAuth: false, deadline: null, ambiguities: [] };
    setProvidersForTest({ gemini: fake("gemini", () => JSON.stringify(jd)).p, groq: fake("groq", () => "{}").p });
    expect(await aiExtractJob(job.id)).toBe("done");
    expect(await jobsToExtract(1000)).not.toContain(job.id);
    await removeJobs();
  });
});

describe("gemini request", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("calls the v1beta API with low thinking and room for the answer", async () => {
    const seen: { url: string; body: { generationConfig: { maxOutputTokens: number; thinkingConfig: { thinkingLevel: string } } } }[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"answer":"ok"}' }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const res = await providerOf("gemini")!.call({ model: "gemini-helium", system: "s", prompt: "p", task: task() });
    expect(res.text).toBe('{"answer":"ok"}');
    expect(seen[0]!.url).toContain("/v1beta/models/gemini-helium:generateContent");
    expect(seen[0]!.body.generationConfig.thinkingConfig.thinkingLevel).toBe("MINIMAL");
    expect(seen[0]!.body.generationConfig.maxOutputTokens).toBeGreaterThan(50);
  });
});

describe("kill switches and flags", () => {
  it("a task's flag turns its AI off; KILL_SWITCHES overrides the database", async () => {
    setProvidersForTest({ gemini: fake("gemini", () => JSON.stringify({ answer: "x" })).p, groq: fake("groq", () => "{}").p });
    await db.insert(featureFlags).values({ key: "ai:fit_check", enabled: false }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled: false } });
    clearFlagCache();
    await expect(runAiTask(task("fit_check"), { Q: "x" }, { cache: false })).rejects.toMatchObject({ reason: "disabled" });
    await db.delete(featureFlags).where(eq(featureFlags.key, "ai:fit_check"));

    process.env.KILL_SWITCHES = "ai:*";
    await expect(runAiTask(task(), { Q: "x" }, { cache: false })).rejects.toMatchObject({ reason: "disabled" });
    expect(await isEnabled("feature:telegram")).toBe(true);
    process.env.KILL_SWITCHES = "";
  });

  it("percentage rollouts are stable per user", async () => {
    await db.insert(featureFlags).values({ key: "feature:referrals", enabled: true, rollout: 30 }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled: true, rollout: 30 } });
    clearFlagCache();
    const ids = Array.from({ length: 400 }, (_, i) => `user-${i}`);
    const on = (await Promise.all(ids.map((id) => isEnabled("feature:referrals", id)))).filter(Boolean).length;
    expect(on).toBeGreaterThan(80);
    expect(on).toBeLessThan(160);
    for (const id of ids.slice(0, 20)) expect(await isEnabled("feature:referrals", id)).toBe(bucketOf(id, "feature:referrals") < 30);
    await db.delete(featureFlags).where(eq(featureFlags.key, "feature:referrals"));
  });
});
