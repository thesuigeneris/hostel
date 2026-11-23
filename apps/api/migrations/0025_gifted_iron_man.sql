CREATE TYPE "public"."hostel_expense_category" AS ENUM('electricity', 'water', 'staff', 'food', 'repairs', 'building_rent', 'internet', 'cleaning', 'other');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hostel_expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"hostel_id" text NOT NULL,
	"spent_on" date NOT NULL,
	"category" "hostel_expense_category" NOT NULL,
	"amount" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hostel_expenses_amount_positive" CHECK ("hostel_expenses"."amount" > 0)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_expenses" ADD CONSTRAINT "hostel_expenses_hostel_id_hostels_id_fk" FOREIGN KEY ("hostel_id") REFERENCES "public"."hostels"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hostel_expenses" ADD CONSTRAINT "hostel_expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hostel_expenses_hostel_day_idx" ON "hostel_expenses" USING btree ("hostel_id","spent_on");