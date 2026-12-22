ALTER TABLE "hr_requests" ADD COLUMN "form_version" integer;--> statement-breakpoint
ALTER TABLE "hr_requests" ADD COLUMN "signatures" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "staffing_requests" ADD COLUMN "form_version" integer;--> statement-breakpoint
ALTER TABLE "staffing_requests" ADD COLUMN "signatures" jsonb DEFAULT '{}'::jsonb NOT NULL;