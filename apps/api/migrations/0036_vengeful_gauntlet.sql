CREATE TABLE IF NOT EXISTS "rent_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"room_type_id" text NOT NULL,
	"rent_before" integer NOT NULL,
	"rent_after" integer NOT NULL,
	"changed_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rent_changes" ADD CONSTRAINT "rent_changes_room_type_id_room_types_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."room_types"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rent_changes_room_idx" ON "rent_changes" USING btree ("room_type_id","created_at");