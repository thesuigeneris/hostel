CREATE TYPE "public"."food_habit" AS ENUM('veg', 'nonveg', 'any');--> statement-breakpoint
CREATE TYPE "public"."occupation" AS ENUM('student', 'working', 'other');--> statement-breakpoint
CREATE TYPE "public"."person_gender" AS ENUM('woman', 'man', 'another', 'unsaid');--> statement-breakpoint
CREATE TYPE "public"."roommate_request_status" AS ENUM('pending', 'accepted', 'declined');--> statement-breakpoint
CREATE TYPE "public"."sleep_habit" AS ENUM('early', 'late', 'flexible');--> statement-breakpoint
CREATE TYPE "public"."smoking_habit" AS ENUM('no', 'outside', 'yes');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roommate_blocks" (
	"blocker" text NOT NULL,
	"blocked" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roommate_blocks_blocker_blocked_pk" PRIMARY KEY("blocker","blocked")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roommate_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"gender" "person_gender" NOT NULL,
	"same_gender_only" boolean NOT NULL,
	"areas" text[] NOT NULL,
	"budget" integer NOT NULL,
	"move_in" text NOT NULL,
	"food" "food_habit" NOT NULL,
	"smoking" "smoking_habit" NOT NULL,
	"sleep" "sleep_habit" NOT NULL,
	"occupation" "occupation" NOT NULL,
	"languages" text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"hidden_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roommate_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "roommate_profiles_budget_positive" CHECK ("roommate_profiles"."budget" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roommate_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"reporter_id" text NOT NULL,
	"profile_id" text NOT NULL,
	"reason" text NOT NULL,
	"resolved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "roommate_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"from_user" text NOT NULL,
	"to_user" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" "roommate_request_status" DEFAULT 'pending' NOT NULL,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_blocks" ADD CONSTRAINT "roommate_blocks_blocker_users_id_fk" FOREIGN KEY ("blocker") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_blocks" ADD CONSTRAINT "roommate_blocks_blocked_users_id_fk" FOREIGN KEY ("blocked") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_profiles" ADD CONSTRAINT "roommate_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_reports" ADD CONSTRAINT "roommate_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_reports" ADD CONSTRAINT "roommate_reports_profile_id_roommate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."roommate_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_requests" ADD CONSTRAINT "roommate_requests_from_user_users_id_fk" FOREIGN KEY ("from_user") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "roommate_requests" ADD CONSTRAINT "roommate_requests_to_user_users_id_fk" FOREIGN KEY ("to_user") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_blocks_blocked_idx" ON "roommate_blocks" USING btree ("blocked");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_profiles_areas_idx" ON "roommate_profiles" USING gin ("areas");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_profiles_move_in_idx" ON "roommate_profiles" USING btree ("move_in");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_reports_open_idx" ON "roommate_reports" USING btree ("resolved","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_reports_profile_idx" ON "roommate_reports" USING btree ("profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "roommate_requests_pair" ON "roommate_requests" USING btree ("from_user","to_user");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_requests_from_idx" ON "roommate_requests" USING btree ("from_user","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "roommate_requests_to_idx" ON "roommate_requests" USING btree ("to_user","created_at");