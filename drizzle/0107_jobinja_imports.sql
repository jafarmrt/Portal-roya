CREATE TABLE "jobinja_imports" (
	"post" text NOT NULL,
	"applicant_id" text NOT NULL,
	"application_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobinja_imports_post_applicant_id_pk" PRIMARY KEY("post","applicant_id")
);
--> statement-breakpoint
ALTER TABLE "jobinja_imports" ADD CONSTRAINT "jobinja_imports_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobinja_imports_application_idx" ON "jobinja_imports" USING btree ("application_id");