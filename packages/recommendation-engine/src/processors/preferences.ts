import type { UserProfileDto, VegTypeDto } from '@twiggy/shared';
import type {
  FeedbackEventRecord,
  OrderHistorySignalItem,
  PreferenceConfidenceLevel,
  RecommendationRequestContext,
  UserPreferenceSignals,
} from '../interfaces.js';
import { processFeedbackSignals } from './feedback.js';

export const RECENCY_HALF_SCALE_DAYS = 30;

/**
 * Deterministic confidence indicator for inferred behavioral preferences.
 * Avoids overclaiming certainty from small order counts.
 */
export function computePreferenceConfidence(input: {
  completedOrders: number;
  explicitFavorites: number;
  feedbackCount: number;
}): PreferenceConfidenceLevel {
  const signalScore =
    input.completedOrders + input.explicitFavorites * 1.2 + input.feedbackCount * 0.8;
  if (
    input.completedOrders >= 5 &&
    (input.explicitFavorites + input.feedbackCount >= 2 || input.completedOrders >= 8)
  ) {
    return 'HIGH';
  }
  if (signalScore >= 3 || input.completedOrders >= 2) {
    return 'MEDIUM';
  }
  return 'LOW';
}

/**
 * Processes explicit user profile settings plus recency-weighted, dampened historical order
 * and explicit favorite/feedback signals.
 * Single orders are intentionally damped via log2(1 + weight) so one order never becomes permanent.
 * Explicit dietary preferences and allergies always remain hard overrides.
 */
export function processUserPreferences(
  profile: UserProfileDto,
  orderHistory: readonly OrderHistorySignalItem[],
  feedbackEvents: readonly FeedbackEventRecord[],
  context: RecommendationRequestContext,
  explicitFavorites?: {
    dishIds?: readonly string[];
    restaurantIds?: readonly string[];
  },
  nowMs: number = Date.now(),
): UserPreferenceSignals {
  const rawFeedback = processFeedbackSignals(feedbackEvents);
  const strength = Math.max(0, Math.min(1, context.personalizationStrength ?? 1));

  // Merge persisted explicit favorites (FavoriteDish / FavoriteRestaurant) with AuditLog favorites.
  const favDishSet = new Set<string>(rawFeedback.favouriteDishIds);
  for (const id of explicitFavorites?.dishIds ?? []) favDishSet.add(id);
  const favRestSet = new Set<string>(rawFeedback.favouriteRestaurantIds);
  for (const id of explicitFavorites?.restaurantIds ?? []) favRestSet.add(id);

  const feedback = {
    ...rawFeedback,
    favouriteDishIds: favDishSet,
    favouriteRestaurantIds: favRestSet,
  };

  // If user triggered a RESET after all previous orders, keep order-derived learning at 0
  const hasReset = feedbackEvents.some(
    (e) => e.targetType === 'PREFERENCES' && e.action === 'RESET',
  );
  const effectiveStrength = hasReset && favDishSet.size === 0 ? 0 : strength;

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

  // Learned cuisine & spice signals with exponential recency decay (recent orders outweigh old ones)
  const rawCuisineWeights = new Map<string, number>();
  const orderDishCounts = new Map<string, number>();
  const orderRestaurantCounts = new Map<string, number>();
  let weightedSpiceSum = 0;
  let totalOrderWeight = 0;
  let totalOrderQty = 0;

  for (const item of orderHistory) {
    const qty = Math.max(1, item.quantity);
    let decay = 1;
    if (item.placedAt) {
      const placedMs = new Date(item.placedAt).getTime();
      if (!Number.isNaN(placedMs)) {
        const ageDays = Math.max(0, (nowMs - placedMs) / 86_400_000);
        decay = Math.exp(-ageDays / RECENCY_HALF_SCALE_DAYS);
      }
    }
    const weightedQty = qty * decay;
    const cuisineKey = item.cuisine.trim().toLowerCase();
    rawCuisineWeights.set(cuisineKey, (rawCuisineWeights.get(cuisineKey) ?? 0) + weightedQty);
    orderDishCounts.set(item.dishId, (orderDishCounts.get(item.dishId) ?? 0) + weightedQty);
    orderRestaurantCounts.set(
      item.restaurantId,
      (orderRestaurantCounts.get(item.restaurantId) ?? 0) + weightedQty,
    );
    weightedSpiceSum += item.spiceLevel * weightedQty;
    totalOrderWeight += weightedQty;
    totalOrderQty += qty;
  }

  const learnedCuisineScores = new Map<string, number>();
  for (const [cuisine, weightedCount] of rawCuisineWeights) {
    // Damping: 1 recent order = ~0.33, 3 recent = ~0.66, 7+ recent = 1.0
    const damped = Math.min(1, Math.log2(1 + weightedCount) / 3) * effectiveStrength;
    learnedCuisineScores.set(cuisine, Math.round(damped * 1000) / 1000);
  }

  const learnedSpicePreference =
    totalOrderQty >= 2 && totalOrderWeight > 0 && effectiveStrength > 0
      ? Math.round((weightedSpiceSum / totalOrderWeight) * 10) / 10
      : null;

  const confidenceLevel = computePreferenceConfidence({
    completedOrders: orderHistory.length,
    explicitFavorites: favDishSet.size + favRestSet.size,
    feedbackCount: rawFeedback.dishAdjustments.size + rawFeedback.restaurantAdjustments.size,
  });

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
    confidenceLevel,
  };
}
