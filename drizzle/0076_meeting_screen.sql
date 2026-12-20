ALTER TABLE "event_screens" ADD COLUMN "meeting_id" text;--> statement-breakpoint
ALTER TABLE "meetings" ADD COLUMN "screen" jsonb;--> statement-breakpoint
ALTER TABLE "event_screens" ADD CONSTRAINT "event_screens_meeting_id_meetings_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;