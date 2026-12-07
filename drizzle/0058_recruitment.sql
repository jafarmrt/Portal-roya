CREATE TABLE "recruitment_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"step" text,
	"action" text NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"actor_position" text DEFAULT '' NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"grade" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staffing_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"department" text NOT NULL,
	"requester_id" text,
	"requester_name" text NOT NULL,
	"request_date" text NOT NULL,
	"job_title" text NOT NULL,
	"headcount" integer NOT NULL,
	"job_notes" text DEFAULT '' NOT NULL,
	"reason" text NOT NULL,
	"origin" text DEFAULT 'unit' NOT NULL,
	"proposed_grade" integer NOT NULL,
	"grade" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"steps" text[] DEFAULT '{}' NOT NULL,
	"step_index" integer DEFAULT 0 NOT NULL,
	"step_approved_by" text[] DEFAULT '{}' NOT NULL,
	"step_since" timestamp with time zone DEFAULT now() NOT NULL,
	"reminded_at" timestamp with time zone,
	"form_code" text NOT NULL,
	"form_revision" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staffing_requests_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "recruitment" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "recruitment_events" ADD CONSTRAINT "recruitment_events_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staffing_requests" ADD CONSTRAINT "staffing_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recruitment_events_record_idx" ON "recruitment_events" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE INDEX "staffing_requests_status_idx" ON "staffing_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "staffing_requests_department_idx" ON "staffing_requests" USING btree ("department");