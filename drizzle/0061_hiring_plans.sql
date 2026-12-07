CREATE TABLE "committee_meetings" (
	"id" text PRIMARY KEY NOT NULL,
	"committee" text NOT NULL,
	"date" text NOT NULL,
	"request_id" text,
	"attendee_ids" text[] DEFAULT '{}' NOT NULL,
	"guests" text DEFAULT '' NOT NULL,
	"agenda" text DEFAULT '' NOT NULL,
	"decisions" text DEFAULT '' NOT NULL,
	"candidate_decisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"return_note" text DEFAULT '' NOT NULL,
	"created_by_id" text,
	"created_by_name" text NOT NULL,
	"approved_by_id" text,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hiring_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"step_approved_by" text[] DEFAULT '{}' NOT NULL,
	"submitted_at" timestamp with time zone,
	"form_code" text NOT NULL,
	"form_revision" text NOT NULL,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hiring_plans_request_id_unique" UNIQUE("request_id")
);
--> statement-breakpoint
ALTER TABLE "candidates" ADD COLUMN "purged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "committee_meetings" ADD CONSTRAINT "committee_meetings_request_id_staffing_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."staffing_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "committee_meetings" ADD CONSTRAINT "committee_meetings_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "committee_meetings" ADD CONSTRAINT "committee_meetings_approved_by_id_employees_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hiring_plans" ADD CONSTRAINT "hiring_plans_request_id_staffing_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."staffing_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hiring_plans" ADD CONSTRAINT "hiring_plans_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "committee_meetings_committee_idx" ON "committee_meetings" USING btree ("committee","date");