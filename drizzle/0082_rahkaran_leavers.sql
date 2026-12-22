ALTER TABLE "employees" ADD COLUMN "rahkaran_missing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "rahkaran_deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "rahkaran_keep_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rahkaran_syncs" ADD COLUMN "hold" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "rahkaran" jsonb DEFAULT '{}'::jsonb NOT NULL;