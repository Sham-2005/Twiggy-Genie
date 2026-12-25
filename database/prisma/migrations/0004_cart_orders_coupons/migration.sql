-- Phase 4: Cart & Order Management, Pricing Snapshots, Coupons, Checkout Confirmations & Payment Abstraction

-- New enums
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED');
CREATE TYPE "PaymentMethod" AS ENUM ('COD', 'ONLINE_PLACEHOLDER');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');

-- Enforce at most one ACTIVE cart per user
CREATE UNIQUE INDEX IF NOT EXISTS "carts_one_active_per_user_idx" ON "carts"("user_id") WHERE "status" = 'ACTIVE';

-- Extend orders with precise integer paise breakdown, snapshots, idempotency, payment & cancellation
ALTER TABLE "orders"
  ALTER COLUMN "status" SET DEFAULT 'PLACED',
  ADD COLUMN IF NOT EXISTS "discount_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "platform_fee" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "subtotal_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "delivery_fee_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "platform_fee_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tax_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "total_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "coupon_code" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "delivery_address_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "pricing_snapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "payment_method" "PaymentMethod" NOT NULL DEFAULT 'COD',
  ADD COLUMN IF NOT EXISTS "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "cancellation_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_key" ON "orders"("idempotency_key");

-- Extend order_items with integer paise snapshots
ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "unit_price_paise" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "line_total_paise" INTEGER NOT NULL DEFAULT 0;

-- Coupons
CREATE TABLE IF NOT EXISTS "coupons" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "discount_type" "DiscountType" NOT NULL,
  "discount_value" INTEGER NOT NULL,
  "min_order_paise" INTEGER NOT NULL DEFAULT 0,
  "max_discount_paise" INTEGER,
  "max_total_uses" INTEGER,
  "max_uses_per_user" INTEGER NOT NULL DEFAULT 1,
  "total_uses" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coupons_code_key" ON "coupons"("code");
CREATE INDEX IF NOT EXISTS "coupons_is_active_expires_at_idx" ON "coupons"("is_active", "expires_at");

-- Coupon redemptions
CREATE TABLE IF NOT EXISTS "coupon_redemptions" (
  "id" TEXT NOT NULL,
  "coupon_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "discount_paise" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coupon_redemptions_order_id_key" ON "coupon_redemptions"("order_id");
CREATE INDEX IF NOT EXISTS "coupon_redemptions_coupon_id_user_id_idx" ON "coupon_redemptions"("coupon_id", "user_id");

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "coupon_redemptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checkout confirmations (bound to user, cart snapshot, address, and safety profile; single-use, 10m expiry)
CREATE TABLE IF NOT EXISTS "checkout_confirmations" (
  "id" TEXT NOT NULL,
  "confirmation_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "cart_id" TEXT NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "address_id" TEXT NOT NULL,
  "order_id" TEXT,
  "coupon_code" TEXT,
  "payment_method" "PaymentMethod" NOT NULL DEFAULT 'COD',
  "cart_fingerprint" TEXT NOT NULL,
  "address_fingerprint" TEXT NOT NULL,
  "safety_fingerprint" TEXT NOT NULL,
  "snapshot_hash" TEXT NOT NULL,
  "subtotal_paise" INTEGER NOT NULL,
  "discount_paise" INTEGER NOT NULL,
  "tax_paise" INTEGER NOT NULL,
  "delivery_fee_paise" INTEGER NOT NULL,
  "platform_fee_paise" INTEGER NOT NULL,
  "total_paise" INTEGER NOT NULL,
  "requires_high_value_confirmation" BOOLEAN NOT NULL DEFAULT false,
  "high_value_confirmed" BOOLEAN NOT NULL DEFAULT false,
  "snapshot_json" JSONB NOT NULL,
  "status" "ConfirmationStatus" NOT NULL DEFAULT 'PENDING',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "used_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "checkout_confirmations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "checkout_confirmations_confirmation_id_key" ON "checkout_confirmations"("confirmation_id");
CREATE UNIQUE INDEX IF NOT EXISTS "checkout_confirmations_order_id_key" ON "checkout_confirmations"("order_id");
CREATE INDEX IF NOT EXISTS "checkout_confirmations_user_id_status_expires_at_idx" ON "checkout_confirmations"("user_id", "status", "expires_at");

ALTER TABLE "checkout_confirmations"
  ADD CONSTRAINT "checkout_confirmations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "checkout_confirmations_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "checkout_confirmations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Payment records (no card numbers, CVVs, or sensitive payment credentials)
CREATE TABLE IF NOT EXISTS "payments" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amount_paise" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "provider" TEXT NOT NULL DEFAULT 'cod',
  "external_reference" TEXT,
  "failure_reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payments_order_id_key" ON "payments"("order_id");
CREATE INDEX IF NOT EXISTS "payments_status_idx" ON "payments"("status");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
