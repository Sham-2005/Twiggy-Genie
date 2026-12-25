import crypto from 'node:crypto';
import type { PrismaClient } from '@twiggy/database';
import { describe, expect, it } from 'vitest';
import { loadAndNormalizeDataset, parseOpenHours } from '../../database/seed/dataset-loader.js';
import { seedDatabase } from '../../database/seed/seed-dataset.js';

function createInMemorySeedPrisma(): PrismaClient {
  const foodCategories = new Map<string, { id: string; slug: string; name: string }>();
  const dietaryPreferences = new Map<string, { id: string; code: string; label: string }>();
  const allergies = new Map<string, { id: string; code: string; label: string }>();
  const restaurants = new Map<string, Record<string, unknown>>();
  const restaurantHours = new Set<string>();
  const dishes = new Map<string, Record<string, unknown>>();
  const dishAllergens = new Set<string>();

  const fake = {
    foodCategory: {
      upsert: ({
        where,
        create,
      }: {
        where: { slug: string };
        create: { slug: string; name: string };
      }) => {
        const existing = foodCategories.get(where.slug);
        if (existing) return Promise.resolve(existing);
        const rec = { id: crypto.randomUUID(), slug: create.slug, name: create.name };
        foodCategories.set(where.slug, rec);
        return Promise.resolve(rec);
      },
      count: () => Promise.resolve(foodCategories.size),
    },
    dietaryPreference: {
      upsert: ({
        where,
        create,
      }: {
        where: { code: string };
        create: { code: string; label: string };
      }) => {
        const existing = dietaryPreferences.get(where.code);
        if (existing) return Promise.resolve(existing);
        const rec = { id: crypto.randomUUID(), code: create.code, label: create.label };
        dietaryPreferences.set(where.code, rec);
        return Promise.resolve(rec);
      },
      count: () => Promise.resolve(dietaryPreferences.size),
    },
    allergy: {
      upsert: ({
        where,
        create,
      }: {
        where: { code: string };
        create: { code: string; label: string };
      }) => {
        const existing = allergies.get(where.code);
        if (existing) return Promise.resolve(existing);
        const rec = { id: crypto.randomUUID(), code: create.code, label: create.label };
        allergies.set(where.code, rec);
        return Promise.resolve(rec);
      },
      count: () => Promise.resolve(allergies.size),
    },
    restaurant: {
      upsert: ({ where, create }: { where: { id: string }; create: Record<string, unknown> }) => {
        restaurants.set(where.id, create);
        return Promise.resolve(create);
      },
      count: () => Promise.resolve(restaurants.size),
    },
    restaurantHour: {
      createMany: ({ data }: { data: { restaurantId: string; dayOfWeek: number }[] }) => {
        let added = 0;
        for (const row of data) {
          const key = `${row.restaurantId}:${row.dayOfWeek}`;
          if (!restaurantHours.has(key)) {
            restaurantHours.add(key);
            added++;
          }
        }
        return Promise.resolve({ count: added });
      },
      count: () => Promise.resolve(restaurantHours.size),
    },
    dish: {
      createMany: ({ data }: { data: { id: string }[] }) => {
        let added = 0;
        for (const row of data) {
          if (!dishes.has(row.id)) {
            dishes.set(row.id, row);
            added++;
          }
        }
        return Promise.resolve({ count: added });
      },
      count: () => Promise.resolve(dishes.size),
    },
    dishAllergen: {
      createMany: ({ data }: { data: { dishId: string; allergyId: string }[] }) => {
        let added = 0;
        for (const row of data) {
          const key = `${row.dishId}:${row.allergyId}`;
          if (!dishAllergens.has(key)) {
            dishAllergens.add(key);
            added++;
          }
        }
        return Promise.resolve({ count: added });
      },
      count: () => Promise.resolve(dishAllergens.size),
    },
  };

  return fake as unknown as PrismaClient;
}

describe('Twiggy Genie v1 dataset loader & idempotent seeding', () => {
  it('parses regular and overnight restaurant hours', () => {
    expect(parseOpenHours('10:00-23:00')).toEqual({
      openTime: '10:00',
      closeTime: '23:00',
      closesNextDay: false,
    });
    expect(parseOpenHours('18:00-02:00')).toEqual({
      openTime: '18:00',
      closeTime: '02:00',
      closesNextDay: true,
    });
  });

  it('preserves original IDs and normalizes categories, hours, and allergens', () => {
    const dataset = loadAndNormalizeDataset();

    expect(dataset.restaurants).toHaveLength(120);
    expect(dataset.restaurants[0]?.id).toBe('R001');
    expect(dataset.restaurants[119]?.id).toBe('R120');

    expect(dataset.dishes).toHaveLength(3000);
    expect(dataset.dishes[0]?.id).toBe('D0001');
    expect(dataset.dishes[2999]?.id).toBe('D3000');

    expect(dataset.foodCategories).toHaveLength(8);
    expect(dataset.allergies).toHaveLength(7);
    expect(dataset.dietaryPreferences).toHaveLength(5);
    expect(dataset.restaurantHours).toHaveLength(840);
    expect(dataset.restaurantHours.some((h) => h.closesNextDay)).toBe(true);
    expect(dataset.dishAllergens.length).toBeGreaterThan(0);
  });

  it('produces zero duplicate records when seedDatabase runs multiple times', async () => {
    const fakePrisma = createInMemorySeedPrisma();
    const first = await seedDatabase(fakePrisma);
    const second = await seedDatabase(fakePrisma);

    expect(first.restaurants).toBe(120);
    expect(first.dishes).toBe(3000);
    expect(first.restaurantHours).toBe(840);
    expect(second).toEqual(first);
  });
});
