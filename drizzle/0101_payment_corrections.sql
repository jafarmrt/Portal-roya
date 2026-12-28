ALTER TABLE "hr_requests" ADD COLUMN "paid_date" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Advances already paid take the day of their list; missions kept no day of their own and show the day it was recorded.
UPDATE "hr_requests" r SET "paid_date" = b."paid_date"
FROM "hr_batches" b WHERE r."batch_id" = b."id" AND r."status" = 'done' AND b."paid_date" <> '';
