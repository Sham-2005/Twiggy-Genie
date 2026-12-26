import type { IndianSeason, MealSlot, WeatherCondition } from '../interfaces.js';

export const DEFAULT_RECOMMENDATION_TIMEZONE = 'Asia/Kolkata' as const;

const MEAL_SLOT_CUISINE_AFFINITY = new Map<MealSlot, readonly string[]>([
  ['breakfast', ['south indian', 'healthy']],
  ['lunch', ['north indian', 'south indian', 'biryani', 'healthy']],
  ['snacks', ['street food', 'desserts', 'chinese']],
  ['dinner', ['north indian', 'biryani', 'chinese', 'seafood']],
  ['late_night', ['biryani', 'chinese', 'street food', 'north indian']],
]);

const WEATHER_CUISINE_AFFINITY = new Map<WeatherCondition, readonly string[]>([
  ['hot', ['desserts', 'healthy', 'south indian']],
  ['rainy', ['street food', 'north indian', 'south indian', 'chinese']],
  ['cold', ['north indian', 'biryani', 'chinese']],
  ['clear', []],
]);

// Strictly food-oriented seasonal cuisine affinities for Indian seasons (no medical claims).
const SEASON_CUISINE_AFFINITY = new Map<IndianSeason, readonly string[]>([
  ['summer', ['healthy', 'desserts', 'south indian']],
  ['monsoon', ['street food', 'north indian', 'chinese', 'south indian']],
  ['winter', ['north indian', 'biryani', 'chinese']],
]);

export function inferMealSlotFromHour(hour: number): MealSlot {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 11) return 'breakfast';
  if (h >= 11 && h < 16) return 'lunch';
  if (h >= 16 && h < 19) return 'snacks';
  if (h >= 19 && h < 23) return 'dinner';
  return 'late_night';
}

export function inferSeasonFromMonth(month1To12: number): IndianSeason {
  const m = Math.max(1, Math.min(12, Math.floor(month1To12)));
  if (m >= 3 && m <= 5) return 'summer';
  if (m >= 6 && m <= 9) return 'monsoon';
  return 'winter';
}

export function resolveSafeTimezone(timezone?: string): string {
  const candidate = timezone?.trim();
  if (!candidate) return DEFAULT_RECOMMENDATION_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_RECOMMENDATION_TIMEZONE;
  }
}

export interface LocalTemporalContext {
  readonly timezone: string;
  readonly hour: number;
  readonly month: number;
  readonly mealSlot: MealSlot;
  readonly season: IndianSeason;
}

export function getLocalContext(
  now: Date = new Date(),
  requestedTimezone?: string,
): LocalTemporalContext {
  const timezone = resolveSafeTimezone(requestedTimezone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    month: 'numeric',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const hour = rawHour === 24 ? 0 : rawHour;
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');

  return {
    timezone,
    hour,
    month,
    mealSlot: inferMealSlotFromHour(hour),
    season: inferSeasonFromMonth(month),
  };
}

function formatMealSlotLabel(slot: MealSlot): string {
  if (slot === 'late_night') return 'late-night';
  return slot;
}

export function computeContextBonus(input: {
  cuisine: string;
  prepMinutes: number | null;
  mealSlot: MealSlot;
  season?: IndianSeason | undefined;
  weather: WeatherCondition | undefined;
  quickDelivery: boolean | undefined;
  isRestaurantOpen?: boolean | undefined;
}): { bonus: number; reasons: string[] } {
  const cuisineLower = input.cuisine.trim().toLowerCase();
  let bonus = 0;
  const reasons: string[] = [];

  if (input.mealSlot !== 'any') {
    const preferred = MEAL_SLOT_CUISINE_AFFINITY.get(input.mealSlot) ?? [];
    if (preferred.includes(cuisineLower)) {
      bonus += 0.04;
      reasons.push(`Well suited for ${formatMealSlotLabel(input.mealSlot)}.`);
    }
  }

  if (input.weather && input.weather !== 'clear') {
    const weatherPreferred = WEATHER_CUISINE_AFFINITY.get(input.weather) ?? [];
    if (weatherPreferred.includes(cuisineLower)) {
      bonus += 0.04;
      reasons.push(
        input.isRestaurantOpen
          ? `Suggested because it is ${input.weather} and this restaurant is currently open.`
          : `Good match for ${input.weather} weather.`,
      );
    }
  }

  if (input.season) {
    const seasonPreferred = SEASON_CUISINE_AFFINITY.get(input.season) ?? [];
    if (seasonPreferred.includes(cuisineLower)) {
      bonus += 0.02;
      reasons.push(`Fits ${input.season} season picks.`);
    }
  }

  if (input.quickDelivery && input.prepMinutes !== null && input.prepMinutes <= 18) {
    bonus += 0.04;
    reasons.push('Fast preparation time for quick delivery.');
  }

  return { bonus, reasons };
}
