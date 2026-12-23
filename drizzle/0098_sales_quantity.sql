ALTER TABLE "sales_daily" ALTER COLUMN "amount" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_targets" ALTER COLUMN "amount" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_daily" ADD COLUMN "quantity" double precision;--> statement-breakpoint
ALTER TABLE "sales_targets" ADD COLUMN "quantity" double precision;