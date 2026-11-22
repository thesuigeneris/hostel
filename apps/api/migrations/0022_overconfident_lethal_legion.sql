CREATE TYPE "public"."flat_kind" AS ENUM('flat', 'room');--> statement-breakpoint
CREATE TYPE "public"."flat_layout" AS ENUM('1rk', '1bhk', '2bhk', '3bhk_plus');--> statement-breakpoint
CREATE TYPE "public"."flat_request_status" AS ENUM('pending', 'accepted', 'declined');--> statement-breakpoint
CREATE TYPE "public"."flat_status" AS ENUM('pending', 'live', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."flat_suits" AS ENUM('anyone', 'working', 'students', 'families');--> statement-breakpoint
CREATE TYPE "public"."furnishing" AS ENUM('none', 'semi', 'full');--> statement-breakpoint
CREATE TYPE "public"."flat_room_for" AS ENUM('anyone', 'women', 'men');--> statement-breakpoint
CREATE TYPE "public"."flat_room_type" AS ENUM('private', 'shared');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "flat_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"flat_id" text NOT NULL,
	"reporter_id" text NOT NULL,
	"reason" text NOT NULL,
	"resolved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "flat_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"flat_id" text NOT NULL,
	"seeker_id" text NOT NULL,
	"preferred_date" date NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"status" "flat_request_status" DEFAULT 'pending' NOT NULL,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "flats" (
	"id" text PRIMARY KEY NOT NULL,
	"lister_id" text NOT NULL,
	"kind" "flat_kind" NOT NULL,
	"layout" "flat_layout",
	"room_type" "flat_room_type",
	"room_for" "flat_room_for",
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"area" text NOT NULL,
	"address" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"rent" integer NOT NULL,
	"deposit" integer DEFAULT 0 NOT NULL,
	"maintenance" integer DEFAULT 0 NOT NULL,
	"furnishing" "furnishing" NOT NULL,
	"available_from" date NOT NULL,
	"suits" "flat_suits" DEFAULT 'anyone' NOT NULL,
	"amenities" text[] NOT NULL,
	"rules" text DEFAULT '' NOT NULL,
	"photos" text[] NOT NULL,
	"status" "flat_status" DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"approved_at" timestamp with time zone,
	"live_until" date,
	"visited_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flats_money_nonneg" CHECK ("flats"."rent" > 0 and "flats"."deposit" >= 0 and "flats"."maintenance" >= 0)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "flat_reports" ADD CONSTRAINT "flat_reports_flat_id_flats_id_fk" FOREIGN KEY ("flat_id") REFERENCES "public"."flats"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "flat_reports" ADD CONSTRAINT "flat_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "flat_requests" ADD CONSTRAINT "flat_requests_flat_id_flats_id_fk" FOREIGN KEY ("flat_id") REFERENCES "public"."flats"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "flat_requests" ADD CONSTRAINT "flat_requests_seeker_id_users_id_fk" FOREIGN KEY ("seeker_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "flats" ADD CONSTRAINT "flats_lister_id_users_id_fk" FOREIGN KEY ("lister_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flat_reports_open_idx" ON "flat_reports" USING btree ("resolved","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flat_reports_flat_idx" ON "flat_reports" USING btree ("flat_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "flat_requests_one_open" ON "flat_requests" USING btree ("flat_id","seeker_id") WHERE "flat_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flat_requests_flat_idx" ON "flat_requests" USING btree ("flat_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flat_requests_seeker_idx" ON "flat_requests" USING btree ("seeker_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flats_search_idx" ON "flats" USING btree ("status","live_until","area");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "flats_lister_idx" ON "flats" USING btree ("lister_id");