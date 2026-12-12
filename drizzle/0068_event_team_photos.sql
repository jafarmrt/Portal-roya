ALTER TABLE "event_entries" ADD COLUMN "photo" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_entries" ADD COLUMN "photo_at" timestamp with time zone;