CREATE TABLE "hr_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"form" text NOT NULL,
	"number" text NOT NULL,
	"requester_id" text,
	"requester_name" text NOT NULL,
	"subject_id" text,
	"subject_name" text DEFAULT '' NOT NULL,
	"subject_code" text DEFAULT '' NOT NULL,
	"subject_position" text DEFAULT '' NOT NULL,
	"department" text NOT NULL,
	"request_date" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"step_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"signatures" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"steps" text[] DEFAULT '{}' NOT NULL,
	"step_index" integer DEFAULT 0 NOT NULL,
	"step_since" timestamp with time zone DEFAULT now() NOT NULL,
	"reminded_at" timestamp with time zone,
	"form_code" text NOT NULL,
	"form_revision" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "hr_case_roles" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_cases" ADD CONSTRAINT "hr_cases_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_cases" ADD CONSTRAINT "hr_cases_subject_id_employees_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hr_cases_form_number_idx" ON "hr_cases" USING btree ("form","number");--> statement-breakpoint
CREATE INDEX "hr_cases_status_idx" ON "hr_cases" USING btree ("status");--> statement-breakpoint
CREATE INDEX "hr_cases_subject_idx" ON "hr_cases" USING btree ("subject_id");