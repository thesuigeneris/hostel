CREATE TABLE IF NOT EXISTS "rent_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"residency_id" text NOT NULL,
	"month" text NOT NULL,
	"sent_on" date NOT NULL,
	"sent_by" text NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rent_reminders" ADD CONSTRAINT "rent_reminders_residency_id_residencies_id_fk" FOREIGN KEY ("residency_id") REFERENCES "public"."residencies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rent_reminders" ADD CONSTRAINT "rent_reminders_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rent_reminders_one_a_day" ON "rent_reminders" USING btree ("residency_id","month","sent_on");