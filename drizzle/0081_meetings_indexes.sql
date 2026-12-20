CREATE INDEX "meeting_action_owners_employee_idx" ON "meeting_action_owners" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "meeting_action_owners_decision_idx" ON "meeting_action_owners" USING btree ("decision_id");--> statement-breakpoint
-- A colleague listed twice on one meeting keeps the first row (the app never wrote doubles; this is a guard).
DELETE FROM "meeting_people" a USING "meeting_people" b WHERE a."employee_id" IS NOT NULL AND a."meeting_id" = b."meeting_id" AND a."employee_id" = b."employee_id" AND (a."order" > b."order" OR (a."order" = b."order" AND a."id" > b."id"));--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_people_meeting_employee_uq" ON "meeting_people" USING btree ("meeting_id","employee_id");--> statement-breakpoint
CREATE INDEX "meetings_secretary_idx" ON "meetings" USING btree ("secretary_id");--> statement-breakpoint
CREATE INDEX "meetings_date_idx" ON "meetings" USING btree ("date");--> statement-breakpoint
-- Searching the minutes uses a trigram index where the server allows the pg_trgm extension; without it the search still works.
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm is not available; meetings search runs without its index';
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS "meetings_search_trgm_idx" ON "meetings" USING gin ("search_text" gin_trgm_ops);
  END IF;
END $$;
