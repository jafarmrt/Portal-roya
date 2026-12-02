CREATE TABLE "rahkaran_people" (
	"party_id" integer PRIMARY KEY NOT NULL,
	"employee_code" text DEFAULT '' NOT NULL,
	"domain_user_name" text DEFAULT '' NOT NULL,
	"first_name" text DEFAULT '' NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"mobile" text DEFAULT '' NOT NULL,
	"birth_date" text DEFAULT '' NOT NULL,
	"hire_date" text DEFAULT '' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rahkaran_syncs" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"ok" boolean NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "rahkaran_party_id" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "employee_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "rahkaran_fields" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "rahkaran_syncs" ADD CONSTRAINT "rahkaran_syncs_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_rahkaran_party_id_unique" UNIQUE("rahkaran_party_id");