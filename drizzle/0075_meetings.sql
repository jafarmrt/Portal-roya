CREATE TABLE "meeting_action_events" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"actor_id" text,
	"kind" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"old_due" text,
	"new_due" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meeting_action_owners" (
	"id" text PRIMARY KEY NOT NULL,
	"decision_id" text NOT NULL,
	"meeting_id" text NOT NULL,
	"kind" text DEFAULT 'person' NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"employee_id" text,
	"department" text DEFAULT '' NOT NULL,
	"responder_id" text,
	"original_due" text,
	"due_date" text,
	"status" text DEFAULT 'open' NOT NULL,
	"extensions" integer DEFAULT 0 NOT NULL,
	"requested_due" text,
	"request_reason" text DEFAULT '' NOT NULL,
	"result" text DEFAULT '' NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"done_at" text,
	"done_on_time" boolean,
	"reminded" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meeting_decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"item_id" text,
	"order" integer DEFAULT 0 NOT NULL,
	"text" text NOT NULL,
	"follow_up" boolean DEFAULT false NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"source_row" text
);
--> statement-breakpoint
CREATE TABLE "meeting_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"created_by_id" text,
	"file_names" text[] DEFAULT '{}' NOT NULL,
	"preview" jsonb,
	"status" text DEFAULT 'preview' NOT NULL,
	"meeting_count" integer DEFAULT 0 NOT NULL,
	"action_count" integer DEFAULT 0 NOT NULL,
	"committed_at" timestamp with time zone,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meeting_items" (
	"id" text PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"discussion" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meeting_name_map" (
	"name" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"employee_id" text,
	"department" text DEFAULT '' NOT NULL,
	"label" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meeting_people" (
	"id" text PRIMARY KEY NOT NULL,
	"meeting_id" text NOT NULL,
	"employee_id" text,
	"guest_name" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'attendee' NOT NULL,
	"attendance" text DEFAULT 'present' NOT NULL,
	"approval" text DEFAULT 'none' NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"answered_at" timestamp with time zone,
	"order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "meetings" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"year" integer NOT NULL,
	"seq" integer,
	"number" text DEFAULT '' NOT NULL,
	"title" text NOT NULL,
	"date" text,
	"start_time" text,
	"end_time" text,
	"location" text DEFAULT '' NOT NULL,
	"place" text DEFAULT '' NOT NULL,
	"host_department" text DEFAULT '' NOT NULL,
	"party" text DEFAULT '' NOT NULL,
	"agenda" text DEFAULT '' NOT NULL,
	"secretary_id" text,
	"chair_id" text,
	"created_by_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"confidential" boolean DEFAULT false NOT NULL,
	"approval_deadline" text,
	"ready_notified_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"finalized_at" timestamp with time zone,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"import_id" text,
	"revisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "meetings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "meeting_action_events" ADD CONSTRAINT "meeting_action_events_owner_id_meeting_action_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."meeting_action_owners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_action_events" ADD CONSTRAINT "meeting_action_events_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_action_owners" ADD CONSTRAINT "meeting_action_owners_decision_id_meeting_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."meeting_decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_action_owners" ADD CONSTRAINT "meeting_action_owners_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_action_owners" ADD CONSTRAINT "meeting_action_owners_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_action_owners" ADD CONSTRAINT "meeting_action_owners_responder_id_employees_id_fk" FOREIGN KEY ("responder_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_item_id_meeting_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."meeting_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_imports" ADD CONSTRAINT "meeting_imports_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_items" ADD CONSTRAINT "meeting_items_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_name_map" ADD CONSTRAINT "meeting_name_map_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_people" ADD CONSTRAINT "meeting_people_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_people" ADD CONSTRAINT "meeting_people_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_secretary_id_employees_id_fk" FOREIGN KEY ("secretary_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_chair_id_employees_id_fk" FOREIGN KEY ("chair_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_id_employees_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_import_id_meeting_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."meeting_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meeting_action_events_owner_idx" ON "meeting_action_events" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "meeting_action_owners_meeting_idx" ON "meeting_action_owners" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "meeting_action_owners_responder_idx" ON "meeting_action_owners" USING btree ("responder_id");--> statement-breakpoint
CREATE INDEX "meeting_action_owners_status_idx" ON "meeting_action_owners" USING btree ("status");--> statement-breakpoint
CREATE INDEX "meeting_decisions_meeting_idx" ON "meeting_decisions" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "meeting_items_meeting_idx" ON "meeting_items" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "meeting_people_meeting_idx" ON "meeting_people" USING btree ("meeting_id");--> statement-breakpoint
CREATE INDEX "meeting_people_employee_idx" ON "meeting_people" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "meetings_kind_year_idx" ON "meetings" USING btree ("kind","year");--> statement-breakpoint
CREATE INDEX "meetings_status_idx" ON "meetings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "meetings_import_idx" ON "meetings" USING btree ("import_id");