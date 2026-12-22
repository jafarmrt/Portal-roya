ALTER TABLE "meeting_file_texts" ADD COLUMN "quality" integer;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "scan_text" text;--> statement-breakpoint
-- The text of attached files is searched apart from the minutes; the same optional index as 0081.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS "meetings_scan_trgm_idx" ON "meetings" USING gin ("scan_text" gin_trgm_ops);
  END IF;
END $$;
