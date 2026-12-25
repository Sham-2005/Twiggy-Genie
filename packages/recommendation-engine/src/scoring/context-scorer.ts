import type { MealSlot, WeatherCondition } from '../interfaces.js';

const MEAL_SLOT_CUISINE_AFFINITY = new Map<MealSlot, readonly string[]>([
  ['breakfast', ['south indian', 'healthy']],
  ['lunch', ['north indian', 'south indian', 'biryani', 'healthy']],
  ['snacks', ['street food', 'desserts', 'chinese']],
  ['dinner', ['north indian', 'biryani', 'chinese', 'seafood']],
]);

const WEATHER_CUISINE_AFFINITY = new Map<WeatherCondition, readonly string[]>([
  ['hot', ['desserts', 'healthy', 'south indian']],
  ['rainy', ['street food', 'north indian', 'south indian', 'chinese']],
  ['cold', ['north indian', 'biryani', 'chinese']],
  ['clear', []],
]);

export function inferMealSlotFromHour(hourUtcOrIst: number): MealSlot {
  const h = ((hourUtcOrIst % 24) + 24) % 24;
  if (h >= 6 && h < 11) return 'breakfast';
  if (h >= 11 && h < 16) return 'lunch';
  if (h >= 16 && h < 19) return 'snacks';
  if (h >= 19 || h < 2) return 'dinner';
  return 'any';
}

export function computeContextBonus(input: {
  cuisine: string;
  prepMinutes: number | null;
  mealSlot: MealSlot;
  weather: WeatherCondition | undefined;
  quickDelivery: boolean | undefined;
}): { bonus: number; reasons: string[] } {
  const cuisineLower = input.cuisine.trim().toLowerCase();
  let bonus = 0;
  const reasons: string[] = [];

  if (input.mealSlot !== 'any') {
    const preferred = MEAL_SLOT_CUISINE_AFFINITY.get(input.mealSlot) ?? [];
    if (preferred.includes(cuisineLower)) {
      bonus += 0.04;
      reasons.push(`Well suited for ${input.mealSlot}.`);
    }
  }

  if (input.weather && input.weather !== 'clear') {
    const weatherPreferred = WEATHER_CUISINE_AFFINITY.get(input.weather) ?? [];
    if (weatherPreferred.includes(cuisineLower)) {
      bonus += 0.03;
      reasons.push(`Good match for ${input.weather} weather.`);
    }
  }

  if (input.quickDelivery && input.prepMinutes !== null && input.prepMinutes <= 18) {
    bonus += 0.04;
    reasons.push('Fast preparation time for quick delivery.');
  }

  return { bonus, reasons };
}
