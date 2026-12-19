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
  GEMINI_MODEL: z.string().default("gemini-helium"),
  /** True only when the Gemini key is on a paid API plan. Until then resumes and profiles never go to Gemini. */
  GEMINI_PAID_TIER: bool("false"),
  /** USD per 1M tokens, used only to estimate spend for the budget cap. */
  AI_PRICE_IN_PER_M: z.coerce.number().default(0.3),
  AI_PRICE_OUT_PER_M: z.coerce.number().default(2.5),
  AI_DAILY_BUDGET_USD: z.coerce.number().default(1),
  AI_USER_DAILY_LIMIT: z.coerce.number().default(30),
  AI_ENABLED: bool("true"),
  /** Fallback provider (OpenAI-compatible API). Used when Gemini fails or its circuit is open. */
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  /** Optional JSON {task: ["provider:model", ...]} overriding src/ai/routes.json. */
  AI_ROUTES: z.string().default(""),
  /** Optional JSON {"provider:model": [inPerM, outPerM]} overriding built-in prices. */
  AI_PRICES: z.string().default(""),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Job Radar <alerts@example.com>"),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
  /** Inbound email (Cloudflare Email Worker → HMAC-signed POST). Address: u-<token>@INBOUND_EMAIL_DOMAIN */
  INBOUND_EMAIL_DOMAIN: z.string().optional(),
  INBOUND_EMAIL_SECRET: z.string().min(32).optional(),
  /** Telegram bot (BotFather). The webhook secret is the X-Telegram-Bot-Api-Secret-Token value. */
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_BOT_USERNAME: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** Optional licensed aggregator (Adzuna). Jobs from it are labelled "Partner". */
  ADZUNA_APP_ID: z.string().optional(),
  ADZUNA_APP_KEY: z.string().optional(),
  /** API calls per nightly Adzuna run (50 ads each). Keep it under the limits shown in your Adzuna account. */
  ADZUNA_MAX_CALLS: z.coerce.number().int().min(1).max(1000).default(60),
  /** Master key for BYOK envelope encryption (32 bytes base64, or a long secret). Unset = BYOK off. */
  BYOK_MASTER_KEY: z.string().min(32).optional(),
  /** Requests per 15 minutes per IP for the public eligibility checker. */
  PUBLIC_CHECK_LIMIT: z.coerce.number().default(20),
  /** Requests per IP per 15 min across /api. Raised only for local load tests. */
  API_RATE_LIMIT: z.coerce.number().default(600),
  /** Sign-in and sign-up attempts per IP per 15 min. */
  AUTH_RATE_LIMIT: z.coerce.number().default(30),
  // Behind Cloudflare Tunnel every request arrives from cloudflared, so the visitor's address is in this
  // header (set it to cf-connecting-ip in production). Leave empty when the API is reachable directly:
  // a client could otherwise forge its own address.
  CLIENT_IP_HEADER: z.string().default(""),
  // Set when the API is reachable from the internet behind a proxy (Cloudflare Pages): the header above
  // is then trusted only on requests carrying this value in x-proxy-secret.
  PROXY_SECRET: z.string().min(32).optional(),
  /** Hours a company board waits between fetches. */
  POLL_HOURS: z.coerce.number().default(1),
  // Database connections per process. A hosted pooler caps the total across every process (Supabase's
  // free session pooler allows about 15), so small hosts set these low; see docs/runbooks/memory.md.
  DB_POOL_MAX: z.coerce.number().int().min(1).default(10),
  /** Connections pg-boss may open in the worker. */
  QUEUE_POOL_MAX: z.coerce.number().int().min(1).default(10),
  /** Company boards the worker reads at once. */
  WORKER_BATCH: z.coerce.number().int().min(1).default(4),
  /** Users whose scored feed is kept in memory. Each entry holds up to a few thousand scored jobs. */
  FEED_CACHE_USERS: z.coerce.number().int().min(0).default(5000),
  /** Share of the heap limit at which caches are dropped to make room (percent). */
  MEMORY_SHED_PCT: z.coerce.number().min(10).max(99).default(80),
});

export const env = Env.parse(process.env);
export type AppEnv = typeof env;
export const aiAvailable = () => env.AI_ENABLED && (!!env.GEMINI_API_KEY || !!env.GROQ_API_KEY);
