CREATE TYPE "public"."delivery_speed" AS ENUM('instant', 'same_day', 'next_day', 'later');--> statement-breakpoint
CREATE TYPE "public"."expense_merchant" AS ENUM('zepto', 'blinkit', 'instamart', 'bigbasket', 'amazon', 'flipkart', 'swiggy', 'zomato', 'local_shop', 'other');--> statement-breakpoint
CREATE TYPE "public"."group_order_status" AS ENUM('open', 'placed', 'cancelled');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_budgets" (
	"household_id" text NOT NULL,
	"category" "expense_category" NOT NULL,
	"amount" integer NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_budgets_household_id_category_pk" PRIMARY KEY("household_id","category"),
	CONSTRAINT "household_budgets_amount_positive" CHECK ("household_budgets"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_group_order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"member_id" text NOT NULL,
	"item" text NOT NULL,
	"amount" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_group_order_items_amount_positive" CHECK ("household_group_order_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_group_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"title" text NOT NULL,
	"merchant" "expense_merchant" NOT NULL,
	"status" "group_order_status" DEFAULT 'open' NOT NULL,
	"delivery_fee" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"expense_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"placed_at" timestamp with time zone,
	CONSTRAINT "household_group_orders_fee_nonneg" CHECK ("household_group_orders"."delivery_fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "household_prices" (
	"id" text PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"item" text NOT NULL,
	"item_key" text NOT NULL,
	"merchant" "expense_merchant" NOT NULL,
	"price" integer NOT NULL,
	"delivery" "delivery_speed" NOT NULL,
	"noted_by" text NOT NULL,
	"noted_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "household_prices_price_positive" CHECK ("household_prices"."price" > 0)
);
--> statement-breakpoint
ALTER TABLE "household_expenses" ADD COLUMN "merchant" "expense_merchant";--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "spend_category" "expense_category";--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_budgets" ADD CONSTRAINT "household_budgets_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_budgets" ADD CONSTRAINT "household_budgets_updated_by_household_members_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_group_order_items" ADD CONSTRAINT "household_group_order_items_order_id_household_group_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."household_group_orders"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_group_order_items" ADD CONSTRAINT "household_group_order_items_member_id_household_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_group_orders" ADD CONSTRAINT "household_group_orders_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_group_orders" ADD CONSTRAINT "household_group_orders_created_by_household_members_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_group_orders" ADD CONSTRAINT "household_group_orders_expense_id_household_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."household_expenses"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_prices" ADD CONSTRAINT "household_prices_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "household_prices" ADD CONSTRAINT "household_prices_noted_by_household_members_id_fk" FOREIGN KEY ("noted_by") REFERENCES "public"."household_members"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_group_order_items_order_idx" ON "household_group_order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_group_orders_household_idx" ON "household_group_orders" USING btree ("household_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "household_prices_item_idx" ON "household_prices" USING btree ("household_id","item_key","created_at");