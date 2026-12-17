CREATE TABLE "company_directory" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"careers_url" text NOT NULL,
	"category" text,
	"employer_type" text NOT NULL,
	"sector" text,
	"hubs" text[] DEFAULT '{}'::text[] NOT NULL,
	"cities" text[] DEFAULT '{}'::text[] NOT NULL,
	"pan_india" boolean DEFAULT false NOT NULL,
	"remote" boolean DEFAULT false NOT NULL,
	"work_model" text,
	"job_volume" integer,
	"volume_is_estimate" boolean DEFAULT true NOT NULL,
	"rank" integer,
	"hires_freshers" boolean,
	"role_hints" text[] DEFAULT '{}'::text[] NOT NULL,
	"roles" text[] DEFAULT '{}'::text[] NOT NULL,
	"ats_hint" text,
	"blocked_reason" text,
	"company_id" integer,
	"import_row_id" integer,
	"discovery" text DEFAULT 'pending' NOT NULL,
	"source" text NOT NULL,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_resources" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"focus" text,
	"level" text,
	"tip" text,
	"source" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "job_resources_url_unique" UNIQUE("url")
);
--> statement-breakpoint
ALTER TABLE "company_directory" ADD CONSTRAINT "company_directory_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_directory" ADD CONSTRAINT "company_directory_import_row_id_career_import_rows_id_fk" FOREIGN KEY ("import_row_id") REFERENCES "public"."career_import_rows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_directory_slug" ON "company_directory" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "company_directory_company" ON "company_directory" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "company_directory_import_row" ON "company_directory" USING btree ("import_row_id");--> statement-breakpoint
CREATE INDEX "company_directory_cities" ON "company_directory" USING gin ("cities");--> statement-breakpoint
CREATE INDEX "company_directory_roles" ON "company_directory" USING gin ("roles");