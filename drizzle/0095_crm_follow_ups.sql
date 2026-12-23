CREATE TABLE "crm_items" (
	"module" text NOT NULL,
	"record_id" text NOT NULL,
	"subject" text NOT NULL,
	"customer" text DEFAULT '' NOT NULL,
	"owner_id" text NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"day" text NOT NULL,
	"time" text DEFAULT '' NOT NULL,
	CONSTRAINT "crm_items_module_record_id_pk" PRIMARY KEY("module","record_id")
);
--> statement-breakpoint
CREATE TABLE "crm_syncs" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"ok" boolean NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "crm" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_syncs" ADD CONSTRAINT "crm_syncs_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_items_owner_idx" ON "crm_items" USING btree ("owner_id");