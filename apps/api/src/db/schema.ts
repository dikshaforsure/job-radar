import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { JobStructured, Profile } from "@jobradar/shared";

const ts = (name: string) => timestamp(name, { withTimezone: true });

// ---------- Better Auth tables (names and columns follow Better Auth's schema) ----------
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: ts("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------- App tables ----------
export const profiles = pgTable("profiles", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Profile>().notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const companies = pgTable(
  "companies",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    ats: text("ats").$type<"greenhouse" | "lever" | "ashby">().notNull(),
    token: text("token").notNull(),
    etag: text("etag"),
    active: boolean("active").notNull().default(true),
    pollMinutes: integer("poll_minutes").notNull().default(60),
    failureCount: integer("failure_count").notNull().default(0),
    lastError: text("last_error"),
    lastFetchedAt: ts("last_fetched_at"),
    nextFetchAt: ts("next_fetch_at").notNull().defaultNow(),
    addedBy: text("added_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("companies_ats_token").on(t.ats, t.token), index("companies_next_fetch").on(t.nextFetchAt)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** source:board:externalId, or jsonld:url. One row per real-world posting. */
    dedupeKey: text("dedupe_key").notNull(),
    source: text("source").notNull(),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    companyName: text("company_name").notNull(),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    applyUrl: text("apply_url").notNull(),
    locationText: text("location_text").notNull().default(""),
    department: text("department"),
    employmentType: text("employment_type"),
    postedAt: ts("posted_at"),
    deadline: text("deadline"),
    descriptionText: text("description_text").notNull().default(""),
    rawHash: text("raw_hash").notNull(),
    structured: jsonb("structured").$type<JobStructured>().notNull(),
    structuredBy: text("structured_by").$type<"rules" | "ai">().notNull().default("rules"),
    structuredHash: text("structured_hash"),
    isIndia: boolean("is_india").notNull().default(false),
    isTech: boolean("is_tech").notNull().default(false),
    isEntry: boolean("is_entry").notNull().default(false),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    addedBy: text("added_by"),
  },
  (t) => [
    uniqueIndex("jobs_dedupe").on(t.dedupeKey),
    index("jobs_feed").on(t.isIndia, t.isTech, t.isEntry, t.firstSeenAt).where(sql`${t.closedAt} is null`),
    index("jobs_company").on(t.companyId),
  ],
);

export const interactions = pgTable(
  "interactions",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    type: text("type").$type<"save" | "dismiss" | "notified">().notNull(),
    reason: text("reason"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("interactions_once").on(t.userId, t.jobId, t.type), index("interactions_user").on(t.userId, t.type)],
);

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    url: text("url"),
    status: text("status").$type<"saved" | "applied" | "interview" | "offer" | "rejected" | "withdrawn">().notNull().default("applied"),
    notes: text("notes").notNull().default(""),
    appliedAt: ts("applied_at"),
    lastSignalAt: ts("last_signal_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("applications_user_job").on(t.userId, t.jobId).where(sql`${t.jobId} is not null`),
    index("applications_user").on(t.userId),
  ],
);

export const applicationEvents = pgTable(
  "application_events",
  {
    id: serial("id").primaryKey(),
    applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    type: text("type").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("application_events_app").on(t.applicationId)],
);

export const aiRuns = pgTable(
  "ai_runs",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id"),
    task: text("task").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costMicros: integer("cost_micros").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    ok: boolean("ok").notNull(),
    schemaValid: boolean("schema_valid").notNull().default(false),
    cacheHit: boolean("cache_hit").notNull().default(false),
    error: text("error"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("ai_runs_user_day").on(t.userId, t.createdAt), index("ai_runs_day").on(t.createdAt)],
);

export const aiCache = pgTable("ai_cache", {
  key: text("key").primaryKey(),
  task: text("task").notNull(),
  result: jsonb("result").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
