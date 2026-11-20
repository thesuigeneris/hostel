CREATE TYPE "public"."expense_category" AS ENUM('rent', 'groceries', 'food', 'utilities', 'household', 'other');--> statement-breakpoint
CREATE TYPE "public"."household_kind" AS ENUM('flat', 'room', 'family');--> statement-breakpoint
CREATE TYPE "public"."household_member_status" AS ENUM('invited', 'active', 'left', 'declined');--> statement-breakpoint
CREATE TYPE "public"."ledger_bucket" AS ENUM('rent', 'expenses');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_expense_shares" (
	"expense_id" text NOT NULL,
	"member_id" text NOT NULL,
	"amount" integer NOT NULL,
	CONSTRAINT "household_expense_shares_expense_id_member_id_pk" PRIMARY KEY("expense_id","member_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"description" text NOT NULL,
	"amount" integer NOT NULL,
	"category" "expense_category" NOT NULL,
	"spent_on" date NOT NULL,
	"paid_by" text NOT NULL,
	"added_by" text NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_expenses_amount_positive" CHECK ("household_expenses"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_members" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"user_id" text,
	"phone" text NOT NULL,
	"name" text NOT NULL,
	"status" "household_member_status" DEFAULT 'invited' NOT NULL,
	"upi_id" text,
	"invited_by" text,
	"joined_at" timestamp with time zone,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"from_member" text NOT NULL,
	"to_member" text NOT NULL,
	"amount" integer NOT NULL,
	"bucket" "ledger_bucket" NOT NULL,
	"paid_on" date NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"added_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_payments_amount_positive" CHECK ("household_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "households" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" "household_kind" NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_expense_shares" ADD CONSTRAINT "household_expense_shares_expense_id_household_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."household_expenses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_expense_shares" ADD CONSTRAINT "household_expense_shares_member_id_household_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_expenses" ADD CONSTRAINT "household_expenses_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_expenses" ADD CONSTRAINT "household_expenses_paid_by_household_members_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_expenses" ADD CONSTRAINT "household_expenses_added_by_household_members_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_members" ADD CONSTRAINT "household_members_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_members" ADD CONSTRAINT "household_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_payments" ADD CONSTRAINT "household_payments_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_payments" ADD CONSTRAINT "household_payments_from_member_household_members_id_fk" FOREIGN KEY ("from_member") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_payments" ADD CONSTRAINT "household_payments_to_member_household_members_id_fk" FOREIGN KEY ("to_member") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_payments" ADD CONSTRAINT "household_payments_added_by_household_members_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "households" ADD CONSTRAINT "households_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_expense_shares_member_idx" ON "household_expense_shares" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_expenses_household_idx" ON "household_expenses" USING btree ("household_id","spent_on");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_members_household_idx" ON "household_members" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_members_user_idx" ON "household_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_members_phone_idx" ON "household_members" USING btree ("phone");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "household_members_one_open" ON "household_members" USING btree ("household_id","phone") WHERE "household_members"."status" in ('invited', 'active');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_payments_household_idx" ON "household_payments" USING btree ("household_id");