-- "if not exists": a database that took fix/unpaid-plans on its own has this column already.
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "end_reason" text;