CREATE TABLE IF NOT EXISTS "deposits" (
	"id" text PRIMARY KEY NOT NULL,
	"residency_id" text NOT NULL,
	"amount" integer NOT NULL,
	"received_on" date NOT NULL,
	"method" "rent_method" NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"deductions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"refund_amount" integer,
	"refunded_on" date,
	"refund_method" "rent_method",
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposits_amounts" CHECK ("deposits"."amount" > 0 and ("deposits"."refund_amount" is null or ("deposits"."refund_amount" >= 0 and "deposits"."refund_amount" <= "deposits"."amount")))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "deposits" ADD CONSTRAINT "deposits_residency_id_residencies_id_fk" FOREIGN KEY ("residency_id") REFERENCES "public"."residencies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deposits_one_per_stay" ON "deposits" USING btree ("residency_id");