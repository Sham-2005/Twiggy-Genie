-- Phase 9.3: Additive GroupOrder extensions and GroupOrderItem table.
-- Preserves all existing tables, rows, and constraints.

ALTER TABLE "group_orders"
  ADD COLUMN IF NOT EXISTS "title" TEXT,
  ADD COLUMN IF NOT EXISTS "max_participants" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "order_id" TEXT,
  ADD COLUMN IF NOT EXISTS "checkout_confirmation_id" TEXT,
  ADD COLUMN IF NOT EXISTS "checkout_address_id" TEXT,
  ADD COLUMN IF NOT EXISTS "checkout_coupon_code" TEXT,
  ADD COLUMN IF NOT EXISTS "checkout_payment_method" "PaymentMethod",
  ADD COLUMN IF NOT EXISTS "checkout_snapshot_hash" TEXT,
  ADD COLUMN IF NOT EXISTS "checkout_snapshot_json" JSONB,
  ADD COLUMN IF NOT EXISTS "checkout_expires_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "checkout_high_value_confirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "checkout_total_paise" INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS "group_orders_order_id_key" ON "group_orders"("order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "group_orders_checkout_confirmation_id_key" ON "group_orders"("checkout_confirmation_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'group_orders_order_id_fkey'
  ) THEN
    ALTER TABLE "group_orders"
      ADD CONSTRAINT "group_orders_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "group_order_items" (
  "id" TEXT NOT NULL,
  "group_order_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "dish_id" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "group_order_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_order_items_group_order_id_user_id_dish_id_key"
  ON "group_order_items"("group_order_id", "user_id", "dish_id");
CREATE INDEX IF NOT EXISTS "group_order_items_group_order_id_idx" ON "group_order_items"("group_order_id");
CREATE INDEX IF NOT EXISTS "group_order_items_user_id_idx" ON "group_order_items"("user_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'group_order_items_group_order_id_fkey'
  ) THEN
    ALTER TABLE "group_order_items"
      ADD CONSTRAINT "group_order_items_group_order_id_fkey"
      FOREIGN KEY ("group_order_id") REFERENCES "group_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'group_order_items_user_id_fkey'
  ) THEN
    ALTER TABLE "group_order_items"
      ADD CONSTRAINT "group_order_items_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'group_order_items_dish_id_fkey'
  ) THEN
    ALTER TABLE "group_order_items"
      ADD CONSTRAINT "group_order_items_dish_id_fkey"
      FOREIGN KEY ("dish_id") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
