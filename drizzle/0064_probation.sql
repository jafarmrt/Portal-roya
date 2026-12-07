CREATE TABLE "probation_decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"round" integer NOT NULL,
	"outcome" text NOT NULL,
	"extend_months" integer,
	"contract_type" text,
	"contract_months" integer,
	"comment" text DEFAULT '' NOT NULL,
	"decided_by_id" text,
	"decided_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "probation_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_id" text NOT NULL,
	"round" integer NOT NULL,
	"role" text NOT NULL,
	"reviewer_id" text,
	"reviewer_name" text NOT NULL,
	"scores" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"work_related" text DEFAULT '' NOT NULL,
	"work_unrelated" text DEFAULT '' NOT NULL,
	"recommendation" text NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD COLUMN "review_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD COLUMN "review_round" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "onboarding_plans" ADD COLUMN "review_opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "probation_decisions" ADD CONSTRAINT "probation_decisions_plan_id_onboarding_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."onboarding_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "probation_decisions" ADD CONSTRAINT "probation_decisions_decided_by_id_employees_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_plan_id_onboarding_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."onboarding_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_reviewer_id_employees_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "probation_decisions_round_idx" ON "probation_decisions" USING btree ("plan_id","round");--> statement-breakpoint
CREATE UNIQUE INDEX "probation_reviews_round_role_idx" ON "probation_reviews" USING btree ("plan_id","round","role");