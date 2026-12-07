CREATE TABLE "onboarding_concerns" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"text" text NOT NULL,
	"created_by_id" text,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"answered_by_id" text,
	"answered_by_name" text DEFAULT '' NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "onboarding_items" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"phase" text NOT NULL,
	"responsible" text DEFAULT 'hr' NOT NULL,
	"assignee_id" text,
	"due_date" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"done_at" timestamp with time zone,
	"done_by_id" text,
	"done_by_name" text DEFAULT '' NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmed_by_id" text,
	"confirmed_by_name" text DEFAULT '' NOT NULL,
	"reminded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "onboarding_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text,
	"employee_id" text,
	"person_name" text NOT NULL,
	"department" text NOT NULL,
	"job_title" text NOT NULL,
	"grade" integer DEFAULT 2 NOT NULL,
	"renewal" boolean DEFAULT false NOT NULL,
	"start_date" text NOT NULL,
	"probation_months" integer NOT NULL,
	"extended_months" integer DEFAULT 0 NOT NULL,
	"probation_end" text NOT NULL,
	"owner_id" text,
	"buddy_id" text,
	"follow_up_id" text,
	"meeting_date" text DEFAULT '' NOT NULL,
	"attendee_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"guests" text DEFAULT '' NOT NULL,
	"documents" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"documents_due" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"return_note" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp with time zone,
	"approved_by_id" text,
	"approved_by_name" text DEFAULT '' NOT NULL,
	"approved_at" timestamp with time zone,
	"end_reminder_at" timestamp with time zone,
	"form_code" text NOT NULL,
	"form_revision" text NOT NULL,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onboarding_concerns" ADD CONSTRAINT "onboarding_concerns_plan_id_onboarding_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."onboarding_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_concerns" ADD CONSTRAINT "onboarding_concerns_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_concerns" ADD CONSTRAINT "onboarding_concerns_answered_by_id_employees_id_fk" FOREIGN KEY ("answered_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD CONSTRAINT "onboarding_items_plan_id_onboarding_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."onboarding_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD CONSTRAINT "onboarding_items_assignee_id_employees_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD CONSTRAINT "onboarding_items_done_by_id_employees_id_fk" FOREIGN KEY ("done_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD CONSTRAINT "onboarding_items_confirmed_by_id_employees_id_fk" FOREIGN KEY ("confirmed_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_owner_id_employees_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_buddy_id_employees_id_fk" FOREIGN KEY ("buddy_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_follow_up_id_employees_id_fk" FOREIGN KEY ("follow_up_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_approved_by_id_employees_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD CONSTRAINT "onboarding_plans_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "onboarding_concerns_plan_idx" ON "onboarding_concerns" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "onboarding_items_plan_idx" ON "onboarding_items" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "onboarding_items_assignee_idx" ON "onboarding_items" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX "onboarding_plans_employee_idx" ON "onboarding_plans" USING btree ("employee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "onboarding_plans_application_idx" ON "onboarding_plans" USING btree ("application_id");