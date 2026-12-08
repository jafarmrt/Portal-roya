CREATE TABLE "hr_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"list_date" text NOT NULL,
	"status" text DEFAULT 'finance' NOT NULL,
	"prepared_by_id" text,
	"prepared_by_name" text NOT NULL,
	"step_since" timestamp with time zone DEFAULT now() NOT NULL,
	"reminded_at" timestamp with time zone,
	"paid_date" text DEFAULT '' NOT NULL,
	"payment_ref" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_batches_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "hr_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"step" text,
	"action" text NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"actor_position" text DEFAULT '' NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"amount" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"form" text NOT NULL,
	"number" text NOT NULL,
	"requester_id" text,
	"requester_name" text NOT NULL,
	"subject_id" text,
	"subject_name" text NOT NULL,
	"subject_code" text DEFAULT '' NOT NULL,
	"subject_position" text DEFAULT '' NOT NULL,
	"department" text NOT NULL,
	"request_date" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"requested_amount" bigint DEFAULT 0 NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"steps" text[] DEFAULT '{}' NOT NULL,
	"step_index" integer DEFAULT 0 NOT NULL,
	"step_since" timestamp with time zone DEFAULT now() NOT NULL,
	"reminded_at" timestamp with time zone,
	"batch_id" text,
	"payment_ref" text DEFAULT '' NOT NULL,
	"paid_at" timestamp with time zone,
	"form_code" text NOT NULL,
	"form_revision" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "org_structure" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "hr_services" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "hr_batches" ADD CONSTRAINT "hr_batches_prepared_by_id_employees_id_fk" FOREIGN KEY ("prepared_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_events" ADD CONSTRAINT "hr_events_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_requests" ADD CONSTRAINT "hr_requests_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_requests" ADD CONSTRAINT "hr_requests_subject_id_employees_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_events_record_idx" ON "hr_events" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hr_requests_form_number_idx" ON "hr_requests" USING btree ("form","number");--> statement-breakpoint
CREATE INDEX "hr_requests_status_idx" ON "hr_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "hr_requests_requester_idx" ON "hr_requests" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "hr_requests_batch_idx" ON "hr_requests" USING btree ("batch_id");