-- AlterTable (additive, nullable metadata columns — preserves all existing rows)
ALTER TABLE "dishes"
ADD COLUMN "description" TEXT,
ADD COLUMN "image_url" TEXT;

-- CreateIndex (supports restaurant and dish name search)
CREATE INDEX "restaurants_name_idx" ON "restaurants"("name");

CREATE INDEX "dishes_name_idx" ON "dishes"("name");
