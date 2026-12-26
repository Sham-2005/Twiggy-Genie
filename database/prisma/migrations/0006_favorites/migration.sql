-- Phase 8.10: Favorites & Saved Foods
-- Additive migration only: no existing tables or rows are modified.

CREATE TABLE IF NOT EXISTS "favorite_dishes" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "dish_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "favorite_dishes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "favorite_dishes_user_id_dish_id_key" ON "favorite_dishes"("user_id", "dish_id");
CREATE INDEX IF NOT EXISTS "favorite_dishes_user_id_created_at_idx" ON "favorite_dishes"("user_id", "created_at");

ALTER TABLE "favorite_dishes"
  ADD CONSTRAINT "favorite_dishes_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "favorite_dishes"
  ADD CONSTRAINT "favorite_dishes_dish_id_fkey"
  FOREIGN KEY ("dish_id") REFERENCES "dishes"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "favorite_restaurants" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "restaurant_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "favorite_restaurants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "favorite_restaurants_user_id_restaurant_id_key" ON "favorite_restaurants"("user_id", "restaurant_id");
CREATE INDEX IF NOT EXISTS "favorite_restaurants_user_id_created_at_idx" ON "favorite_restaurants"("user_id", "created_at");

ALTER TABLE "favorite_restaurants"
  ADD CONSTRAINT "favorite_restaurants_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "favorite_restaurants"
  ADD CONSTRAINT "favorite_restaurants_restaurant_id_fkey"
  FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
