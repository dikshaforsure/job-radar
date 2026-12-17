/**
 * Loads the built extension (run `pnpm --filter @jobradar/extension build` first) into Chromium,
 * serves fixture forms on the real ATS origins, and points it at a local fake API.
 */
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { FIXTURES, type Fixture } from "./fixtures.js";

const EXT = fileURLToPath(new URL("../../dist", import.meta.url));
const TOKEN = "jrx_" + "a".repeat(32);
const PDF = "%PDF-1.4\n%%EOF\n";

let api: Server;
let ctx: BrowserContext;
let base = "";
const calls: { method: string; path: string; auth: string; body: string }[] = [];
const applied = () => calls.filter((c) => c.method === "POST" && c.path === "/api/ext/applied");

test.beforeAll(async () => {
  api = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
      res.setHeader("access-control-allow-headers", "authorization, content-type");
      if (req.method === "OPTIONS") return void res.writeHead(204).end();
      const path = new URL(req.url!, "http://x").pathname;
      calls.push({ method: req.method!, path, auth: String(req.headers.authorization ?? ""), body });
      if (path === "/api/ext/resume.pdf") return void res.writeHead(200, { "content-type": "application/pdf" }).end(PDF);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          path === "/api/ext/applied"
            ? { applied: true }
            : {
                fields: { fullName: "Asha Rao", firstName: "Asha", lastName: "Rao", email: "asha@example.test", phone: "9876500001", linkedin: "https://linkedin.com/in/asha", github: "https://github.com/asha", portfolio: null, city: "Bengaluru", degree: "B.Tech", branch: "CSE", institution: "Test Institute", batch: 2026, cgpa: "8.1" },
                answers: [{ key: "notice_period", question: "What is your notice period?", answer: "Immediate" }, { key: "relocate", question: "Relocate?", answer: "Yes" }],
                resumeUrl: "/api/ext/resume.pdf",
              },
        ),
      );
    });
  });
  await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  ctx = await chromium.launchPersistentContext("", { channel: "chromium", args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  await worker.evaluate(([apiBase, token]) => (globalThis as any).chrome.storage.local.set({ apiBase, token }), [base, TOKEN]);
});
test.afterAll(async () => {
  await ctx?.close();
  api?.close();
});
test.beforeEach(() => {
  calls.length = 0;
});

async function open(f: Fixture): Promise<Page> {
  const page = await ctx.newPage();
  await page.route(`${new URL(f.url).origin}/**`, (route) => route.fulfill({ contentType: "text/html", body: route.request().url().includes("confirmation") ? "<h1>Thank you for applying</h1>" : f.html }));
  await page.goto(f.url);
  return page;
}
/** The button lives in a closed shadow root, so click where it is drawn. */
async function fill(page: Page) {
  const box = (await page.locator("#jobradar-host").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 26);
}

for (const f of FIXTURES) {
  test(`${f.name}: fills mapped fields, leaves sensitive ones, never submits`, async () => {
    const page = await open(f);
    // form.submit() from the content script's isolated world bypasses the page spy, but not the network.
    const sent: string[] = [];
    page.on("request", (r) => r.url().includes("/submit") && sent.push(r.url()));
    await fill(page);
    for (const [selector, value] of Object.entries(f.filled)) await expect(page.locator(selector), selector).toHaveValue(value);
    if (f.resume) await expect.poll(() => page.locator(f.resume!).evaluate((el: HTMLInputElement) => el.files?.[0]?.name ?? "")).toMatch(/\.pdf$/);
    await page.waitForTimeout(500);
    for (const selector of f.untouched) await expect(page.locator(selector), selector).toHaveValue("");
    expect(await page.locator('input[type="radio"][data-sensitive]:checked, input[type="checkbox"]:checked').count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__submits)).toEqual([]);
    expect(sent).toEqual([]);
    expect(page.url()).toBe(f.url);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(applied()).toHaveLength(0);
    await page.close();
  });
}

test("confirmation page after a fill reports applied once, even after the worker idles out", async () => {
  const f = FIXTURES[0]!;
  const page = await open(f);
  await fill(page);
  await expect(page.locator(Object.keys(f.filled)[0]!)).not.toHaveValue("");
  await page.waitForTimeout(40_000); // reviewing the form: longer than the MV3 idle timeout
  await page.goto(`${f.url}/confirmation`);
  await expect.poll(() => applied().length).toBe(1);
  expect(JSON.parse(applied()[0]!.body).url).toBe(f.url);
  await page.close();
});

test("a confirmation page with no fill reports nothing", async () => {
  const f = FIXTURES[0]!;
  const page = await open({ ...f, url: `${f.url}/confirmation` });
  await page.waitForTimeout(1500);
  expect(applied()).toHaveLength(0);
  await page.close();
});

test("the popup reports a bad token instead of failing silently", async () => {
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await page.fill("#api", "https://jobradar.example");
  await page.fill("#token", "not-a-token");
  await page.click("button");
  await expect(page.getByRole("status")).toContainText("extension token");
  await page.close();
});
