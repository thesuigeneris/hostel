CREATE TYPE "public"."hostel_team_role" AS ENUM('manager', 'warden');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hostel_team" (
	"id" text PRIMARY KEY NOT NULL,
	"hostel_id" text NOT NULL,
	"phone" text NOT NULL,
	"name" text NOT NULL,
	"role" "hostel_team_role" NOT NULL,
	"user_id" text,
	"added_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_team" ADD CONSTRAINT "hostel_team_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_team" ADD CONSTRAINT "hostel_team_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_team" ADD CONSTRAINT "hostel_team_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "hostel_team_one_per_phone" ON "hostel_team" USING btree ("hostel_id","phone") WHERE "hostel_team"."removed_at" is null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hostel_team_user_idx" ON "hostel_team" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hostel_team_phone_idx" ON "hostel_team" USING btree ("phone");