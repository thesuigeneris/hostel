CREATE INDEX IF NOT EXISTS "hostels_live_area_idx" ON "hostels" USING btree (lower("area")) WHERE "hostels"."status" = 'live';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "issues_reporter_idx" ON "issues" USING btree ("reporter_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "owner_invoices_hostel_idx" ON "owner_invoices" USING btree ("hostel_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "residencies_subscription_idx" ON "residencies" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visit_requests_user_idx" ON "visit_requests" USING btree ("user_id");