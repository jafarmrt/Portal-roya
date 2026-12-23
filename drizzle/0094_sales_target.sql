CREATE TABLE "sales_daily" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" text NOT NULL,
	"unit_code" text,
	"party_id" integer,
	"amount" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_moments" (
	"id" serial PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"step" integer NOT NULL,
	"day" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_syncs" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"full" boolean NOT NULL,
	"ok" boolean NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_targets" (
	"id" serial PRIMARY KEY NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"unit_code" text,
	"party_id" integer,
	"amount" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_unit_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"unit_code" text NOT NULL,
	"party_id" integer NOT NULL,
	"from_day" text DEFAULT '' NOT NULL,
	"to_day" text
);
--> statement-breakpoint
CREATE TABLE "sales_units" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sales" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_syncs" ADD CONSTRAINT "sales_syncs_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_daily_day_idx" ON "sales_daily" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_moments_once" ON "sales_moments" USING btree ("subject","year","month","step");--> statement-breakpoint
CREATE INDEX "sales_targets_year_idx" ON "sales_targets" USING btree ("year");