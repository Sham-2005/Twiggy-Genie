import type { UserProfileDto, VegTypeDto } from '@twiggy/shared';
import type {
  FeedbackEventRecord,
  OrderHistorySignalItem,
  RecommendationRequestContext,
  UserPreferenceSignals,
} from '../interfaces.js';
import { processFeedbackSignals } from './feedback.js';

/**
 * Processes explicit user profile settings plus dampened historical order & feedback signals.
 * Single orders are intentionally damped via log2(1 + count) so one order never becomes permanent.
 */
export function processUserPreferences(
  profile: UserProfileDto,
  orderHistory: readonly OrderHistorySignalItem[],
  feedbackEvents: readonly FeedbackEventRecord[],
  context: RecommendationRequestContext,
): UserPreferenceSignals {
  const feedback = processFeedbackSignals(feedbackEvents);
  const strength = Math.max(0, Math.min(1, context.personalizationStrength ?? 1));

  // If user triggered a RESET after all previous orders, keep order-derived learning at 0
  const hasReset = feedbackEvents.some(
    (e) => e.targetType === 'PREFERENCES' && e.action === 'RESET',
  );
  const effectiveStrength = hasReset && feedback.favouriteDishIds.size === 0 ? 0 : strength;

  const baseDietCodes = profile.dietaryPreferences.map((d) => d.code.toLowerCase());
  const dietarySet = new Set<string>(baseDietCodes);
  if (context.dietaryOverride) {
    dietarySet.add(context.dietaryOverride);
  }
  const dietaryCodes = [...dietarySet].sort();

  const requiresJain = dietaryCodes.includes('jain');
  let requiredVegType: VegTypeDto | null = null;
  if (dietaryCodes.includes('veg') || dietaryCodes.includes('vegan')) {
    requiredVegType = 'VEG';
  } else if (dietaryCodes.includes('egg')) {
    requiredVegType = 'EGG';
  }

  // Always union profile allergies with request exclusions — never allow request to drop profile allergies!
  const allergySet = new Set<string>(profile.allergies.map((a) => a.code.toLowerCase()));
  for (const code of context.excludeAllergens ?? []) {
    if (code.trim().length > 0) allergySet.add(code.trim().toLowerCase());
  }
  const allergyCodes = [...allergySet].sort();

  const explicitCuisines = profile.cuisinePreferences.map((c) => c.trim().toLowerCase());

  // Learned cuisine & spice signals (dampened)
  const rawCuisineCounts = new Map<string, number>();
  const orderDishCounts = new Map<string, number>();
  const orderRestaurantCounts = new Map<string, number>();
  let weightedSpiceSum = 0;
  let totalOrderQty = 0;

  for (const item of orderHistory) {
    const qty = Math.max(1, item.quantity);
    const cuisineKey = item.cuisine.trim().toLowerCase();
    rawCuisineCounts.set(cuisineKey, (rawCuisineCounts.get(cuisineKey) ?? 0) + qty);
    orderDishCounts.set(item.dishId, (orderDishCounts.get(item.dishId) ?? 0) + qty);
    orderRestaurantCounts.set(
      item.restaurantId,
      (orderRestaurantCounts.get(item.restaurantId) ?? 0) + qty,
    );
    weightedSpiceSum += item.spiceLevel * qty;
    totalOrderQty += qty;
  }

  const learnedCuisineScores = new Map<string, number>();
  for (const [cuisine, count] of rawCuisineCounts) {
    // Damping: 1 order = ~0.33, 3 orders = ~0.66, 7+ orders = 1.0
    const damped = Math.min(1, Math.log2(1 + count) / 3) * effectiveStrength;
    learnedCuisineScores.set(cuisine, Math.round(damped * 1000) / 1000);
  }

  const learnedSpicePreference =
    totalOrderQty >= 2 && effectiveStrength > 0
      ? Math.round((weightedSpiceSum / totalOrderQty) * 10) / 10
      : null;

  return {
    dietaryCodes,
    requiredVegType,
    requiresJain,
    allergyCodes,
    explicitCuisines,
    learnedCuisineScores,
    explicitSpicePreference: context.spiceLevel ?? profile.spicePreference,
    learnedSpicePreference,
    budgetMin: profile.budgetMin,
    budgetMax: context.maxBudget ?? profile.budgetMax,
    preferredCity: context.city ?? profile.preferredCity,
    orderDishCounts,
    orderRestaurantCounts,
    feedback,
    personalizationStrength: effectiveStrength,
  };
}
