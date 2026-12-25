import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VegType } from '@prisma/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface ParsedHours {
  openTime: string;
  closeTime: string;
  closesNextDay: boolean;
}

export interface ReferenceOptionSeed {
  code: string;
  label: string;
  description: string;
}

export interface NormalizedDataset {
  foodCategories: { slug: string; name: string }[];
  dietaryPreferences: ReferenceOptionSeed[];
  allergies: ReferenceOptionSeed[];
  restaurants: RawRestaurant[];
  restaurantHours: {
    restaurantId: string;
    dayOfWeek: number;
    openTime: string;
    closeTime: string;
    closesNextDay: boolean;
    isClosed: boolean;
  }[];
  dishes: (Omit<RawDish, 'veg_type'> & { vegType: VegType })[];
  dishAllergens: { dishId: string; allergyCode: string }[];
}

export const DEFAULT_DIETARY_PREFERENCES: ReferenceOptionSeed[] = [
  {
    code: 'veg',
    label: 'Vegetarian',
    description: 'Plant-based and dairy dishes; no meat or egg.',
  },
  { code: 'vegan', label: 'Vegan', description: 'Strictly plant-based; no animal products.' },
  { code: 'egg', label: 'Eggetarian', description: 'Vegetarian dishes plus egg-based dishes.' },
  { code: 'nonveg', label: 'Non-Vegetarian', description: 'Includes poultry, meat, and seafood.' },
  {
    code: 'jain',
    label: 'Jain',
    description: 'Strict vegetarian excluding root vegetables such as onion and garlic.',
  },
];

const ALLERGY_LABELS = new Map<string, string>([
  ['dairy', 'Dairy'],
  ['egg', 'Egg'],
  ['gluten', 'Gluten'],
  ['peanut', 'Peanut'],
  ['shellfish', 'Shellfish'],
  ['soy', 'Soy'],
  ['tree_nut', 'Tree Nut'],
]);

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function formatAllergyLabel(code: string): string {
  const known = ALLERGY_LABELS.get(code);
  if (known) return known;
  return code
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}

export function parseOpenHours(raw: string): ParsedHours {
  const match = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(raw.trim());
  if (!match?.[1] || !match[2]) {
    throw new Error(`Invalid open_hours format: "${raw}"`);
  }
  const openTime = match[1];
  const closeTime = match[2];
  const closesNextDay = closeTime <= openTime;
  return { openTime, closeTime, closesNextDay };
}

function mapVegType(raw: RawDish['veg_type']): VegType {
  switch (raw) {
    case 'veg':
      return 'VEG';
    case 'egg':
      return 'EGG';
    case 'nonveg':
      return 'NONVEG';
  }
}

export function getDefaultDatasetDir(): string {
  // Works from both database/seed and database/dist/seed.
  const direct = path.resolve(__dirname, 'twiggy_genie_v1');
  if (fs.existsSync(direct)) return direct;
  return path.resolve(__dirname, '../../seed/twiggy_genie_v1');
}

export function loadAndNormalizeDataset(
  datasetDir: string = getDefaultDatasetDir(),
): NormalizedDataset {
  const restaurantsPath = path.join(datasetDir, 'restaurants.json');
  const dishesPath = path.join(datasetDir, 'dishes.json');

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8')) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(dishesPath, 'utf8')) as RawDish[];

  const restaurantIds = new Set<string>();
  const categoryMap = new Map<string, string>();
  const restaurantHours: NormalizedDataset['restaurantHours'] = [];

  for (const r of restaurants) {
    if (restaurantIds.has(r.id)) {
      throw new Error(`Duplicate restaurant ID detected in dataset: ${r.id}`);
    }
    restaurantIds.add(r.id);

    const slug = slugify(r.cuisine);
    if (!categoryMap.has(slug)) {
      categoryMap.set(slug, r.cuisine);
    }

    const parsed = parseOpenHours(r.open_hours);
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
      restaurantHours.push({
        restaurantId: r.id,
        dayOfWeek,
        openTime: parsed.openTime,
        closeTime: parsed.closeTime,
        closesNextDay: parsed.closesNextDay,
        isClosed: false,
      });
    }
  }

  const dishIds = new Set<string>();
  const allergyCodes = new Set<string>(ALLERGY_LABELS.keys());
  const dishes: NormalizedDataset['dishes'] = [];
  const dishAllergens: NormalizedDataset['dishAllergens'] = [];

  for (const d of rawDishes) {
    if (dishIds.has(d.id)) {
      throw new Error(`Duplicate dish ID detected in dataset: ${d.id}`);
    }
    if (!restaurantIds.has(d.restaurant_id)) {
      throw new Error(`Dish ${d.id} references unknown restaurant ID: ${d.restaurant_id}`);
    }
    dishIds.add(d.id);

    dishes.push({
      ...d,
      vegType: mapVegType(d.veg_type),
    });

    const uniqueAllergens = new Set(d.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean));
    for (const code of uniqueAllergens) {
      allergyCodes.add(code);
      dishAllergens.push({ dishId: d.id, allergyCode: code });
    }
  }

  const foodCategories = [...categoryMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slug, name]) => ({ slug, name }));

  const allergies: ReferenceOptionSeed[] = [...allergyCodes]
    .sort((a, b) => a.localeCompare(b))
    .map((code) => ({
      code,
      label: formatAllergyLabel(code),
      description: `Contains or may contain ${formatAllergyLabel(code).toLowerCase()}.`,
    }));

  return {
    foodCategories,
    dietaryPreferences: DEFAULT_DIETARY_PREFERENCES,
    allergies,
    restaurants,
    restaurantHours,
    dishes,
    dishAllergens,
  };
}
