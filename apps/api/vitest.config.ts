import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests run against the separate jobradar_test database, never the dev one.
// Locally it comes from the root .env; in CI from the TEST_DATABASE_URL variable.
const envFile = new URL("../../.env", import.meta.url);
const rootEnv = Object.fromEntries(
  (existsSync(envFile) ? readFileSync(envFile, "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const testDb = process.env.TEST_DATABASE_URL ?? rootEnv.TEST_DATABASE_URL;

export default defineConfig({
  test: {
    env: { NODE_ENV: "test", DATABASE_URL: testDb ?? "", AI_ENABLED: "false", GEMINI_API_KEY: "", PUBLIC_URL: "http://localhost:5173" },
    globalSetup: ["./test/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 20000,
  },
});
