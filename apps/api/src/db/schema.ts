import { sql } from "drizzle-orm";
import {
  boolean,
  date,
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
import type { JobStructured, Profile, ScamResult } from "@jobradar/shared";
import type { ResumeDoc } from "@jobradar/style";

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
    ats: text("ats").$type<"greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "workday" | "keka" | "jsonld">().notNull(),
    /** Board token, or the careers page URL for `jsonld`. */
    token: text("token").notNull(),
    careersUrl: text("careers_url"),
    /** Career platform label detected on import (darwinbox, keka, workday…), for the report. */
    platform: text("platform"),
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
    trust: text("trust").$type<"official" | "partner" | "community">().notNull().default("official"),
    scam: jsonb("scam").$type<ScamResult>(),
    hidden: boolean("hidden").notNull().default(false),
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
    /** Token for the tracked resume link /r/:token. */
    linkToken: text("link_token").notNull().default(sql`replace(gen_random_uuid()::text, '-', '')`),
    resumeVersionId: uuid("resume_version_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("applications_user_job").on(t.userId, t.jobId).where(sql`${t.jobId} is not null`),
    uniqueIndex("applications_link_token").on(t.linkToken),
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

// ---------- Phase 1 ----------
export const careerImports = pgTable("career_imports", {
  id: serial("id").primaryKey(),
  createdBy: text("created_by"),
  fileName: text("file_name").notNull(),
  total: integer("total").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type ImportRowStatus = "pending" | "working" | "tracked" | "jsonld" | "unsupported" | "no_jobs" | "failed" | "duplicate" | "invalid";

export const careerImportRows = pgTable(
  "career_import_rows",
  {
    id: serial("id").primaryKey(),
    importId: integer("import_id").notNull().references(() => careerImports.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    companyName: text("company_name"),
    url: text("url").notNull(),
    status: text("status").$type<ImportRowStatus>().notNull().default("pending"),
    platform: text("platform"),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    jobsFound: integer("jobs_found").notNull().default(0),
    message: text("message"),
    attempts: integer("attempts").notNull().default(0),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("career_import_rows_import").on(t.importId), index("career_import_rows_pending").on(t.status).where(sql`${t.status} = 'pending'`)],
);

export const drives = pgTable("drives", {
  id: serial("id").primaryKey(),
  companyName: text("company_name").notNull(),
  title: text("title").notNull(),
  officialUrl: text("official_url").notNull(),
  batches: integer("batches").array().notNull().default(sql`'{}'::int[]`),
  eligibility: text("eligibility").notNull().default(""),
  registrationOpens: date("registration_opens"),
  registrationCloses: date("registration_closes"),
  examDate: date("exam_date"),
  createdBy: text("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const telegramSources = pgTable("telegram_sources", {
  id: serial("id").primaryKey(),
  chatId: text("chat_id").notNull().unique(),
  title: text("title").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  addedBy: text("added_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const connections = pgTable("connections", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  inboxToken: text("inbox_token").notNull().unique(),
  telegramChatId: text("telegram_chat_id").unique(),
  telegramLinkCode: text("telegram_link_code").unique(),
  telegramLinkExpiresAt: ts("telegram_link_expires_at"),
  extensionTokenHash: text("extension_token_hash").unique(),
  extensionTokenCreatedAt: ts("extension_token_created_at"),
  /** SHA-256 of the private calendar feed token (/cal/<token>.ics). */
  calendarTokenHash: text("calendar_token_hash").unique(),
});

export const answerBank = pgTable(
  "answer_bank",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("answer_bank_user_key").on(t.userId, t.key)],
);

export const resumeVersions = pgTable(
  "resume_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    doc: jsonb("doc").$type<ResumeDoc>().notNull(),
    source: text("source").$type<"base" | "tailored" | "ai" | "edited">().notNull(),
    lint: jsonb("lint").$type<{ ok: boolean; issues: number }>(),
    approvedAt: ts("approved_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("resume_versions_user").on(t.userId)],
);

export interface QueueAnswer {
  key: string;
  question: string;
  answer: string;
  source: "bank" | "profile" | "draft" | "empty" | "edited";
}
export interface QueueChecklist {
  resume: boolean;
  answers: boolean;
  opened: boolean;
  submitted: boolean;
}

export const applyQueue = pgTable(
  "apply_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
    resumeVersionId: uuid("resume_version_id").references(() => resumeVersions.id, { onDelete: "set null" }),
    answers: jsonb("answers").$type<QueueAnswer[]>().notNull().default([]),
    checklist: jsonb("checklist").$type<QueueChecklist>().notNull().default({ resume: false, answers: false, opened: false, submitted: false }),
    status: text("status").$type<"preparing" | "ready" | "applied" | "dropped">().notNull().default("preparing"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("apply_queue_user_job").on(t.userId, t.jobId)],
);

export const resumeViews = pgTable(
  "resume_views",
  {
    id: serial("id").primaryKey(),
    applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
    viewedAt: ts("viewed_at").notNull().defaultNow(),
    ipHash: text("ip_hash").notNull(),
    uaFamily: text("ua_family").notNull(),
  },
  (t) => [index("resume_views_app").on(t.applicationId, t.viewedAt)],
);

export const inboundEmails = pgTable(
  "inbound_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").references(() => applications.id, { onDelete: "set null" }),
    messageId: text("message_id"),
    fromAddr: text("from_addr").notNull(),
    subject: text("subject").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    kind: text("kind").notNull(),
    confidence: integer("confidence").notNull().default(0),
    evidence: text("evidence").notNull().default(""),
    movedTo: text("moved_to"),
    body: text("body"),
  },
  (t) => [index("inbound_emails_user").on(t.userId, t.receivedAt), uniqueIndex("inbound_emails_msg").on(t.userId, t.messageId)],
);

export const reminders = pgTable(
  "reminders",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"follow_up_5" | "follow_up_10">().notNull(),
    dueAt: ts("due_at").notNull(),
    sentAt: ts("sent_at"),
    dismissedAt: ts("dismissed_at"),
  },
  (t) => [uniqueIndex("reminders_once").on(t.applicationId, t.kind), index("reminders_due").on(t.dueAt).where(sql`${t.sentAt} is null and ${t.dismissedAt} is null`)],
);

// ---------- Phase 2 ----------

/** Employer Responsiveness Index, recomputed nightly from inbox-confirmed outcomes. */
export const companyStats = pgTable("company_stats", {
  slug: text("slug").primaryKey(),
  name: text("name").notNull(),
  applications: integer("applications").notNull(),
  users: integer("users").notNull(),
  replied: integer("replied").notNull(),
  /** Percentages 0 to 100; null when nothing is old enough to judge. */
  replyRate: integer("reply_rate"),
  ghostRate: integer("ghost_rate"),
  /** Tenths of a day. */
  medianReplyDays10: integer("median_reply_days10"),
  publishable: boolean("publishable").notNull().default(false),
  openJobs: integer("open_jobs").notNull().default(0),
  computedAt: ts("computed_at").notNull().defaultNow(),
});

/** Bring-your-own AI key: the key is encrypted with a per-user data key, which is wrapped by BYOK_MASTER_KEY. */
export const byokKeys = pgTable("byok_keys", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider").$type<"gemini">().notNull().default("gemini"),
  /** base64 iv.tag.ciphertext of the API key under the data key. */
  secret: text("secret").notNull(),
  /** base64 iv.tag.ciphertext of the data key under the master key. */
  wrappedKey: text("wrapped_key").notNull(),
  last4: text("last4").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastUsedAt: ts("last_used_at"),
});

/** Opt-in: "I work at X and take referral requests from batchmates." */
export const referralProfiles = pgTable("referral_profiles", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  companyName: text("company_name").notNull(),
  companySlug: text("company_slug").notNull(),
  role: text("role").notNull().default(""),
  open: boolean("open").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("referral_profiles_company").on(t.companySlug)]);

export const referralRequests = pgTable(
  "referral_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromUserId: text("from_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    toUserId: text("to_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    jobUrl: text("job_url").notNull(),
    jobTitle: text("job_title").notNull(),
    companySlug: text("company_slug").notNull(),
    note: text("note").notNull(),
    status: text("status").$type<"pending" | "referred" | "declined" | "reported">().notNull().default("pending"),
    createdAt: ts("created_at").notNull().defaultNow(),
    answeredAt: ts("answered_at"),
  },
  (t) => [index("referral_requests_to").on(t.toUserId, t.status), index("referral_requests_from").on(t.fromUserId, t.createdAt)],
);

/** Feature flags and kill switches. A missing row means the flag's default (see lib/flags.ts). */
export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull(),
  /** Percent of users who get it (by a stable hash of the user id); 100 = everyone. */
  rollout: integer("rollout").notNull().default(100),
  note: text("note").notNull().default(""),
  updatedBy: text("updated_by"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/**
 * The curated company directory: Indian hiring companies with their careers page and what they hire
 * for. Each row is sent through career-page discovery; once a board is found it links to `companies`.
 */
export const companyDirectory = pgTable(
  "company_directory",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    careersUrl: text("careers_url").notNull(),
    category: text("category"),
    employerType: text("employer_type").notNull(),
    sector: text("sector"),
    hubs: text("hubs").array().notNull().default(sql`'{}'::text[]`),
    cities: text("cities").array().notNull().default(sql`'{}'::text[]`),
    panIndia: boolean("pan_india").notNull().default(false),
    remote: boolean("remote").notNull().default(false),
    workModel: text("work_model"),
    jobVolume: integer("job_volume"),
    volumeIsEstimate: boolean("volume_is_estimate").notNull().default(true),
    rank: integer("rank"),
    hiresFreshers: boolean("hires_freshers"),
    roleHints: text("role_hints").array().notNull().default(sql`'{}'::text[]`),
    roles: text("roles").array().notNull().default(sql`'{}'::text[]`),
    atsHint: text("ats_hint"),
    /** Set when the careers link is a job board we must not read (LinkedIn, a YC listing…). */
    blockedReason: text("blocked_reason"),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    importRowId: integer("import_row_id").references(() => careerImportRows.id, { onDelete: "set null" }),
    discovery: text("discovery").$type<ImportRowStatus | "blocked">().notNull().default("pending"),
    source: text("source").notNull(),
    extra: jsonb("extra").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("company_directory_slug").on(t.slug),
    index("company_directory_company").on(t.companyId),
    index("company_directory_import_row").on(t.importRowId),
    index("company_directory_cities").using("gin", t.cities),
    index("company_directory_roles").using("gin", t.roles),
  ],
);

/** Job portals and VC job boards: shown as links only, never fetched. */
export const jobResources = pgTable("job_resources", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull().unique(),
  focus: text("focus"),
  level: text("level"),
  tip: text("tip"),
  source: text("source").notNull(),
  position: integer("position").notNull().default(0),
});
