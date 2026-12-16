import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// The single .env lives at the repo root (F:/JobHunter/.env). Real environment variables win.
loadDotenv({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });

const bool = (def: "true" | "false") => z.enum(["true", "false"]).default(def).transform((v) => v === "true");

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  /** Public origin users load the app from, e.g. https://jobradar.example (web and /api share it). */
  PUBLIC_URL: z.string().url().default("http://localhost:5173"),
  BETTER_AUTH_SECRET: z.string().min(32).default("dev-only-secret-change-me-dev-only-secret"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  ADMIN_EMAILS: z.string().default("").transform((s) => s.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),

  GEMINI_API_KEY: z.string().optional(),
  /** Model ids change often; set the current one in .env. */
  GEMINI_MODEL: z.string().default("gemini-flash-latest"),
  /** USD per 1M tokens, used only to estimate spend for the budget cap. */
  AI_PRICE_IN_PER_M: z.coerce.number().default(0.3),
  AI_PRICE_OUT_PER_M: z.coerce.number().default(2.5),
  AI_DAILY_BUDGET_USD: z.coerce.number().default(1),
  AI_USER_DAILY_LIMIT: z.coerce.number().default(30),
  AI_ENABLED: bool("true"),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Job Radar <alerts@example.com>"),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
  /** Hours a company board waits between fetches. */
  POLL_HOURS: z.coerce.number().default(1),
});

export const env = Env.parse(process.env);
export type AppEnv = typeof env;
export const aiAvailable = () => env.AI_ENABLED && !!env.GEMINI_API_KEY;
