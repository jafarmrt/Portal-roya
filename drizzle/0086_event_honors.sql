CREATE TABLE "event_honors" (
	"event_id" text NOT NULL,
	"key" text NOT NULL,
	"employee_id" text NOT NULL,
	"icon" text NOT NULL,
	"label" text NOT NULL,
	"event_name" text NOT NULL,
	"event_date" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"decided_by_id" text,
	"decided_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_honors_event_id_key_employee_id_pk" PRIMARY KEY("event_id","key","employee_id")
);
--> statement-breakpoint
ALTER TABLE "special_events" ADD COLUMN "honors_kept_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_honors" ADD CONSTRAINT "event_honors_event_id_special_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."special_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_honors" ADD CONSTRAINT "event_honors_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_honors" ADD CONSTRAINT "event_honors_decided_by_id_employees_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;