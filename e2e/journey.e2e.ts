import { expect, test } from "@playwright/test";

/**
 * The core loop through the real UI: create an account → profile → see an eligible job → prepare the
 * application → approve the resume → mark it submitted → it's on the board. Plus the public checker.
 */
const email = `e2e-${Date.now()}@example.test`;
const PROFILE = {
  fullName: "Asha Verma",
  education: { degree: "B.Tech", branch: "CSE", institution: "Test Institute", batch: 2026, cgpa: { value: 8.4, scale: 10 }, activeBacklogs: 0 },
  skills: [
    { name: "React", evidence: "project" },
    { name: "Node.js", evidence: "project" },
    { name: "SQL", evidence: "claimed" },
  ],
  projects: [{ name: "Campus Hub", description: "A React and Node.js app for club events.", skills: ["React", "Node.js"], url: null }],
  experienceMonths: 0,
  githubUsername: null,
  preferences: { roles: [], locations: ["Bengaluru"], modes: [], jobTypes: ["full_time"], minStipendMonthly: null, minCtcLpa: null },
  contact: { email: "asha@example.test", phone: null, linkedinUrl: null, portfolioUrl: null, city: "Bengaluru" },
};

test("sign up, find an eligible job, prepare and track the application", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Your name").fill("Asha Verma");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/welcome/);

  // Profile through the API (the resume-upload form has its own tests); the session cookie is shared.
  const put = await page.request.put("/api/profile", { data: { profile: PROFILE, version: 0 } });
  expect(put.ok()).toBeTruthy();

  await page.goto("/");
  const card = page.getByRole("link", { name: "Software Engineer, New Grad" });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.getByRole("heading", { name: "Software Engineer, New Grad" })).toBeVisible();
  await expect(page.getByText("Interview prep from this JD")).toBeVisible();

  await page.getByRole("button", { name: "Prepare application" }).click();
  await expect(page).toHaveURL(/\/queue\/[0-9a-f-]{36}/);
  await page.getByRole("button", { name: "Approve resume" }).click();
  await expect(page.getByText(/approved/i).first()).toBeVisible();
  // The official form opens in a new tab; the company site is stubbed so the test stays offline.
  await page.context().route("https://boards.greenhouse.io/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>Apply</h1>" }));
  const [form] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Open application form" }).or(page.getByRole("button", { name: "Open application form" })).click()]);
  await form.close();
  await page.getByRole("button", { name: "I've submitted it" }).click();

  await page.goto("/board");
  const applied = page.locator("section, div").filter({ has: page.getByRole("heading", { name: /^Applied/ }) }).first();
  await expect(applied.getByText("Software Engineer, New Grad")).toBeVisible();
  await expect(page.getByRole("button", { name: "Follow up" })).toBeVisible();
});

test("public JD checker gives a verdict without an account", async ({ page }) => {
  await page.goto("/check");
  await page.getByLabel("Job description").fill("Hiring Graduate Engineers from the 2025 batch only. B.Tech CSE with minimum 7 CGPA. Skills: Java.");
  await page.getByLabel("Batch").fill("2026");
  await page.getByRole("button", { name: "Check eligibility" }).click();
  await expect(page.getByText("You don't meet at least one stated rule.")).toBeVisible();
  await expect(page.getByText("2025", { exact: false }).first()).toBeVisible();
});

test("fresh jobs and market pages render from live data", async ({ page }) => {
  await page.goto("/fresh");
  await expect(page.getByText("Software Engineer, New Grad")).toBeVisible();
  await page.goto("/insights");
  await expect(page.getByRole("heading", { name: "Most asked-for skills" })).toBeVisible();
});
