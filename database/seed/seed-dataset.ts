import type { PrismaClient } from '@prisma/client';
import { getDefaultDatasetDir, loadAndNormalizeDataset, slugify } from './dataset-loader.js';

export interface SeedStats {
  foodCategories: number;
  dietaryPreferences: number;
  allergies: number;
  restaurants: number;
  restaurantHours: number;
  dishes: number;
  dishAllergens: number;
}

const BATCH_SIZE = 250;

/**
 * Idempotently seeds the official Twiggy Genie v1 dataset into PostgreSQL.
 * Preserves original restaurant IDs (R001–R120) and dish IDs (D0001–D3000).
 * Safe to execute repeatedly without duplicating records.
 */
export async function seedDatabase(
  prisma: PrismaClient,
  datasetDir: string = getDefaultDatasetDir(),
): Promise<SeedStats> {
  const dataset = loadAndNormalizeDataset(datasetDir);

  // 1. Food categories (cuisines)
  const categoryIdBySlug = new Map<string, string>();
  for (const cat of dataset.foodCategories) {
    const record = await prisma.foodCategory.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name },
      create: {
        slug: cat.slug,
        name: cat.name,
        description: `${cat.name} cuisine category.`,
      },
      select: { id: true, slug: true },
    });
    categoryIdBySlug.set(record.slug, record.id);
  }

  // 2. Dietary preference lookup records
  for (const pref of dataset.dietaryPreferences) {
    await prisma.dietaryPreference.upsert({
      where: { code: pref.code },
      update: { label: pref.label, description: pref.description },
      create: {
        code: pref.code,
        label: pref.label,
        description: pref.description,
      },
    });
  }

  // 3. Allergy lookup records
  const allergyIdByCode = new Map<string, string>();
  for (const allergy of dataset.allergies) {
    const record = await prisma.allergy.upsert({
      where: { code: allergy.code },
      update: { label: allergy.label, description: allergy.description },
      create: {
        code: allergy.code,
        label: allergy.label,
        description: allergy.description,
      },
      select: { id: true, code: true },
    });
    allergyIdByCode.set(record.code, record.id);
  }

  // 4. Restaurants (preserving original IDs R001–R120)
  const restaurantCategoryById = new Map<string, string | null>();
  for (const r of dataset.restaurants) {
    const categoryId = categoryIdBySlug.get(slugify(r.cuisine)) ?? null;
    restaurantCategoryById.set(r.id, categoryId);

    await prisma.restaurant.upsert({
      where: { id: r.id },
      update: {
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHoursRaw: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
        categoryId,
      },
      create: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHoursRaw: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
        categoryId,
      },
    });
  }

  // 5. Restaurant hours (7 normalized day rows per restaurant, unique [restaurantId, dayOfWeek])
  for (let i = 0; i < dataset.restaurantHours.length; i += BATCH_SIZE) {
    const batch = dataset.restaurantHours.slice(i, i + BATCH_SIZE);
    await prisma.restaurantHour.createMany({
      data: batch,
      skipDuplicates: true,
    });
  }

  // 6. Dishes (preserving original IDs D0001–D3000)
  // createMany with skipDuplicates guarantees idempotency in minimal round-trips over Supabase.
  const dishRows = dataset.dishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    categoryId: restaurantCategoryById.get(d.restaurant_id) ?? null,
    name: d.name,
    vegType: d.vegType,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
    isAvailable: true,
  }));

  for (let i = 0; i < dishRows.length; i += BATCH_SIZE) {
    const batch = dishRows.slice(i, i + BATCH_SIZE);
    await prisma.dish.createMany({
      data: batch,
      skipDuplicates: true,
    });
  }

  // 7. Dish allergen join rows (unique [dishId, allergyId])
  const dishAllergenRows = dataset.dishAllergens.map((da) => {
    const allergyId = allergyIdByCode.get(da.allergyCode);
    if (!allergyId) {
      throw new Error(`Missing allergy ID for code: ${da.allergyCode}`);
    }
    return { dishId: da.dishId, allergyId };
  });

  for (let i = 0; i < dishAllergenRows.length; i += BATCH_SIZE) {
    const batch = dishAllergenRows.slice(i, i + BATCH_SIZE);
    await prisma.dishAllergen.createMany({
      data: batch,
      skipDuplicates: true,
    });
  }

  const [
    foodCategories,
    dietaryPreferences,
    allergies,
    restaurants,
    restaurantHours,
    dishes,
    dishAllergens,
  ] = await Promise.all([
    prisma.foodCategory.count(),
    prisma.dietaryPreference.count(),
    prisma.allergy.count(),
    prisma.restaurant.count(),
    prisma.restaurantHour.count(),
    prisma.dish.count(),
    prisma.dishAllergen.count(),
  ]);

  return {
    foodCategories,
    dietaryPreferences,
    allergies,
    restaurants,
    restaurantHours,
    dishes,
    dishAllergens,
  };
}
