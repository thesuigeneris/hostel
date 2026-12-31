ALTER TYPE "public"."notification_kind" ADD VALUE 'email_verify';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'owner_bill_issued';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'owner_bill_overdue';--> statement-breakpoint
CREATE TABLE "email_codes" (
	"user_id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"send_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"send_window_start" timestamp with time zone NOT NULL,
	"send_count" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;