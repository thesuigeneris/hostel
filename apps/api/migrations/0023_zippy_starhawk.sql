CREATE TYPE "public"."visit_outcome" AS ENUM('joined', 'not_interested', 'no_reply', 'other');--> statement-breakpoint
ALTER TABLE "visit_requests" ADD COLUMN "owner_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_requests" ADD COLUMN "follow_up_on" date;--> statement-breakpoint
ALTER TABLE "visit_requests" ADD COLUMN "outcome" "visit_outcome";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visit_requests_due_idx" ON "visit_requests" USING btree ("hostel_id","follow_up_on") WHERE "visit_requests"."follow_up_on" is not null and "visit_requests"."status" <> 'closed';