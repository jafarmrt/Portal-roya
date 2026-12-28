CREATE TABLE "hr_request_views" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"viewer_id" text,
	"viewer_name" text NOT NULL,
	"viewer_position" text DEFAULT '' NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hr_request_views" ADD CONSTRAINT "hr_request_views_request_id_hr_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."hr_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hr_request_views" ADD CONSTRAINT "hr_request_views_viewer_id_employees_id_fk" FOREIGN KEY ("viewer_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hr_request_views_request_idx" ON "hr_request_views" USING btree ("request_id","viewer_id");