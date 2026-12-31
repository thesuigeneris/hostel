CREATE TABLE IF NOT EXISTS "hostel_ratings" (
	"hostel_id" text PRIMARY KEY NOT NULL,
	"review_count" integer DEFAULT 0 NOT NULL,
	"rating_sum" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_ratings" ADD CONSTRAINT "hostel_ratings_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- Backfill: the totals of every existing hostel, counting only reviews whose stay is corroborated.
INSERT INTO "hostel_ratings" ("hostel_id", "review_count", "rating_sum")
SELECT h.id, count(r.id)::int, coalesce(sum(r.rating), 0)::int
FROM "hostels" h LEFT JOIN "reviews" r ON r.hostel_id = h.id AND NOT r.hidden AND EXISTS (
  SELECT 1 FROM "residencies" rs WHERE rs.id = r.residency_id
  AND (rs.source <> 'owner' OR EXISTS (SELECT 1 FROM "rent_records" rr WHERE rr.residency_id = rs.id))
)
GROUP BY h.id
ON CONFLICT ("hostel_id") DO NOTHING;
