ALTER TABLE "employees" ADD COLUMN "home" jsonb;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "home_layouts" jsonb;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "home_fixed" text[];--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "home_rows" integer;