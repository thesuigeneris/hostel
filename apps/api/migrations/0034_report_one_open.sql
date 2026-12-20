-- Repeat reports may have left two open reports from one person on the same listing or profile. Keep the first one.
UPDATE "flat_reports" AS r SET "resolved" = true
WHERE NOT r."resolved" AND EXISTS (
  SELECT 1 FROM "flat_reports" AS o
  WHERE o."flat_id" = r."flat_id" AND o."reporter_id" = r."reporter_id" AND NOT o."resolved"
    AND (o."created_at", o."id") < (r."created_at", r."id")
);--> statement-breakpoint
UPDATE "roommate_reports" AS r SET "resolved" = true
WHERE NOT r."resolved" AND EXISTS (
  SELECT 1 FROM "roommate_reports" AS o
  WHERE o."profile_id" = r."profile_id" AND o."reporter_id" = r."reporter_id" AND NOT o."resolved"
    AND (o."created_at", o."id") < (r."created_at", r."id")
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "flat_reports_one_open" ON "flat_reports" USING btree ("flat_id","reporter_id") WHERE not "flat_reports"."resolved";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "roommate_reports_one_open" ON "roommate_reports" USING btree ("profile_id","reporter_id") WHERE not "roommate_reports"."resolved";