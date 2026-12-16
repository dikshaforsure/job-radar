CREATE TABLE "answer_bank" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "apply_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"job_id" uuid NOT NULL,
	"resume_version_id" uuid,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checklist" jsonb DEFAULT '{"resume":false,"answers":false,"opened":false,"submitted":false}'::jsonb NOT NULL,
	"status" text DEFAULT 'preparing' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_import_rows" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"row_number" integer NOT NULL,
	"company_name" text,
	"url" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"platform" text,
	"company_id" integer,
	"jobs_found" integer DEFAULT 0 NOT NULL,
	"message" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_by" text,
	"file_name" text NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"user_id" text PRIMARY KEY NOT NULL,
	"inbox_token" text NOT NULL,
	"telegram_chat_id" text,
	"telegram_link_code" text,
	"telegram_link_expires_at" timestamp with time zone,
	"extension_token_hash" text,
	"extension_token_created_at" timestamp with time zone,
	CONSTRAINT "connections_inbox_token_unique" UNIQUE("inbox_token"),
	CONSTRAINT "connections_telegram_chat_id_unique" UNIQUE("telegram_chat_id"),
	CONSTRAINT "connections_telegram_link_code_unique" UNIQUE("telegram_link_code"),
	CONSTRAINT "connections_extension_token_hash_unique" UNIQUE("extension_token_hash")
);
--> statement-breakpoint
CREATE TABLE "drives" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_name" text NOT NULL,
	"title" text NOT NULL,
	"official_url" text NOT NULL,
	"batches" integer[] DEFAULT '{}'::int[] NOT NULL,
	"eligibility" text DEFAULT '' NOT NULL,
	"registration_opens" date,
	"registration_closes" date,
	"exam_date" date,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbound_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"application_id" uuid,
	"message_id" text,
	"from_addr" text NOT NULL,
	"subject" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"confidence" integer DEFAULT 0 NOT NULL,
	"evidence" text DEFAULT '' NOT NULL,
	"moved_to" text,
	"body" text
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"application_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "resume_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"job_id" uuid,
	"doc" jsonb NOT NULL,
	"source" text NOT NULL,
	"lint" jsonb,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resume_views" (
	"id" serial PRIMARY KEY NOT NULL,
	"application_id" uuid NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_hash" text NOT NULL,
	"ua_family" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"chat_id" text NOT NULL,
	"title" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_sources_chat_id_unique" UNIQUE("chat_id")
);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "link_token" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "resume_version_id" uuid;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "careers_url" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "platform" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "trust" text DEFAULT 'official' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "scam" jsonb;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "answer_bank" ADD CONSTRAINT "answer_bank_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apply_queue" ADD CONSTRAINT "apply_queue_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apply_queue" ADD CONSTRAINT "apply_queue_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apply_queue" ADD CONSTRAINT "apply_queue_resume_version_id_resume_versions_id_fk" FOREIGN KEY ("resume_version_id") REFERENCES "public"."resume_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_import_rows" ADD CONSTRAINT "career_import_rows_import_id_career_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."career_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_import_rows" ADD CONSTRAINT "career_import_rows_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_versions" ADD CONSTRAINT "resume_versions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resume_views" ADD CONSTRAINT "resume_views_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "answer_bank_user_key" ON "answer_bank" USING btree ("user_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "apply_queue_user_job" ON "apply_queue" USING btree ("user_id","job_id");--> statement-breakpoint
CREATE INDEX "career_import_rows_import" ON "career_import_rows" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "career_import_rows_pending" ON "career_import_rows" USING btree ("status") WHERE "career_import_rows"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "inbound_emails_user" ON "inbound_emails" USING btree ("user_id","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_emails_msg" ON "inbound_emails" USING btree ("user_id","message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reminders_once" ON "reminders" USING btree ("application_id","kind");--> statement-breakpoint
CREATE INDEX "reminders_due" ON "reminders" USING btree ("due_at") WHERE "reminders"."sent_at" is null and "reminders"."dismissed_at" is null;--> statement-breakpoint
CREATE INDEX "resume_versions_user" ON "resume_versions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "resume_views_app" ON "resume_views" USING btree ("application_id","viewed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_link_token" ON "applications" USING btree ("link_token");