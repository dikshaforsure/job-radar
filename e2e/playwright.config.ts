import { readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";

/**
 * Full web journey against a real API and the *_test database. Both servers start here on their
 * own ports, so a running dev setup on 4000/5173 is left alone.
 */
const envFile = (() => {
  try {
    return readFileSync(new URL("../.env", import.meta.url), "utf8");
  } catch {
    return "";
  }
})();
const TEST_DB = process.env.TEST_DATABASE_URL ?? envFile.match(/^TEST_DATABASE_URL=(.*)$/m)?.[1] ?? "";
const WEB = "http://localhost:5180";
process.env.TEST_DATABASE_URL = TEST_DB;

export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  globalSetup: "./seed.ts",
  timeout: 60_000,
  workers: 1,
  reporter: "line",
  outputDir: "../.tooling/tmp/pw-web",
  use: { baseURL: WEB, trace: "retain-on-failure" },
  webServer: [
    {
      command: "pnpm --filter @jobradar/api exec tsx src/server.ts",
      url: "http://localhost:4100/api/health",
      env: { DATABASE_URL: TEST_DB, PORT: "4100", PUBLIC_URL: WEB, AI_ENABLED: "false", GEMINI_API_KEY: "", BETTER_AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e", ADMIN_EMAILS: "", NODE_ENV: "test" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "pnpm --filter @jobradar/web exec vite --strictPort --bypass-lock",
      url: WEB,
      env: { WEB_PORT: "5180", API_PROXY: "http://localhost:4100" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
