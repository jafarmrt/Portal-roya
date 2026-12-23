CREATE TABLE "connection_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"last_ok_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"last_error" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "setting_key" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "before" jsonb;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "after" jsonb;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "undo_of" integer;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "session_days" integer;--> statement-breakpoint
CREATE INDEX "audit_log_setting_idx" ON "audit_log" USING btree ("setting_key","id");