CREATE TABLE "inbox_state" (
	"user_id" text PRIMARY KEY NOT NULL,
	"waiting" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"digest_day" text
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "pinned_pages" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "my_work" jsonb;--> statement-breakpoint
ALTER TABLE "inbox_state" ADD CONSTRAINT "inbox_state_user_id_employees_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;