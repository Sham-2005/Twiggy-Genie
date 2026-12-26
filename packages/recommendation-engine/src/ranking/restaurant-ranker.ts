import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import {
  evaluateAllergenSafety,
  evaluateDietaryCompatibility,
  isDishOrderable,
  isRestaurantOrderable,
  sanitizeUntrustedText,
} from '../evaluators/safety.js';
import {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  SAFETY_DISCLAIMER,
  type RankedRestaurantRecommendation,
  type RecommendationRequestContext,
  type RecommendationWeights,
  type ScoreBreakdown,
  type UserPreferenceSignals,
} from '../interfaces.js';
import { computeContextBonus } from '../scoring/context-scorer.js';
import { buildRestaurantExplanations } from '../scoring/explanation.js';

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function rankRestaurants(input: {
  restaurants: readonly RestaurantSummaryDto[];
  dishes: readonly DishDto[];
  signals: UserPreferenceSignals;
  context: RecommendationRequestContext;
  weights?: RecommendationWeights;
}): RankedRestaurantRecommendation[] {
  const weights = input.weights ?? DEFAULT_RECOMMENDATION_WEIGHTS;
  const mealSlot = input.context.mealSlot ?? 'any';

  // Group dishes by restaurant so we only recommend restaurants with safe available options
  const dishesByRestaurant = new Map<string, DishDto[]>();
  for (const dish of input.dishes) {
    const arr = dishesByRestaurant.get(dish.restaurantId) ?? [];
    arr.push(dish);
    dishesByRestaurant.set(dish.restaurantId, arr);
  }

  const scored: RankedRestaurantRecommendation[] = [];

  for (const restaurant of input.restaurants) {
    // Hard availability & context filters BEFORE scoring
    if (!isRestaurantOrderable(restaurant)) continue;
    if (
      input.context.city &&
      restaurant.city.toLowerCase() !== input.context.city.trim().toLowerCase()
    ) {
      continue;
    }
    if (
      input.context.cuisine &&
      !restaurant.cuisine.toLowerCase().includes(input.context.cuisine.trim().toLowerCase())
    ) {
      continue;
    }

    const etaMinutes =
      restaurant.deliveryEstimate?.estimatedDeliveryMinutes ??
      (restaurant.avgPrepMinutes !== null ? restaurant.avgPrepMinutes + 15 : 35);
    if (
      input.context.maxDeliveryMinutes !== undefined &&
      etaMinutes > input.context.maxDeliveryMinutes
    ) {
      continue;
    }

    const menuDishes = dishesByRestaurant.get(restaurant.id) ?? [];
    const safeDishes = menuDishes.filter(
      (d) =>
        isDishOrderable(d, restaurant) &&
        evaluateDietaryCompatibility(d, input.signals).compatible &&
        evaluateAllergenSafety(d, input.signals.allergyCodes).compatible &&
        (input.context.maxBudget === undefined || d.price <= input.context.maxBudget),
    );
    // If candidate menu dishes were supplied and none are safe/compatible, exclude restaurant
    if (menuDishes.length > 0 && safeDishes.length === 0) continue;

    const cuisineLower = restaurant.cuisine.toLowerCase();
    const dietaryCompatibility =
      menuDishes.length > 0 ? clamp01(safeDishes.length / menuDishes.length) : 0.8;
    const cuisinePreference = input.signals.explicitCuisines.includes(cuisineLower)
      ? 1
      : (input.signals.learnedCuisineScores.get(cuisineLower) ?? 0.3);

    const favBoost = input.signals.feedback.favouriteRestaurantIds.has(restaurant.id) ? 0.3 : 0;
    const orderBoost =
      Math.min(
        0.3,
        Math.log2(1 + (input.signals.orderRestaurantCounts.get(restaurant.id) ?? 0)) * 0.12,
      ) * input.signals.personalizationStrength;
    const preferenceMatch = clamp01(0.45 + favBoost + orderBoost);

    const restaurantRating = clamp01(restaurant.rating / 5);
    const avgSafeDishRating =
      safeDishes.length > 0
        ? safeDishes.reduce((s, d) => s + d.rating, 0) / safeDishes.length
        : restaurant.rating;
    const dishRating = clamp01(avgSafeDishRating / 5);

    const distanceKm = restaurant.deliveryEstimate?.distanceKm ?? null;
    const distance = distanceKm !== null ? clamp01(1 - distanceKm / 15) : 0.5;
    const deliveryEta = clamp01(1 - etaMinutes / 60);

    const priceCompatibility =
      input.signals.budgetMax !== null
        ? restaurant.priceBand === 1
          ? 1
          : restaurant.priceBand === 2
            ? input.signals.budgetMax >= 250
              ? 0.9
              : 0.5
            : input.signals.budgetMax >= 450
              ? 0.85
              : 0.3
        : 0.65;

    const availability = 1;
    const ctx = computeContextBonus({
      cuisine: restaurant.cuisine,
      prepMinutes: restaurant.avgPrepMinutes,
      mealSlot,
      season: input.context.season,
      weather: input.context.weather,
      quickDelivery: input.context.quickDelivery,
      isRestaurantOpen: restaurant.isCurrentlyOpen,
    });
    const feedbackAdjustment =
      (input.signals.feedback.restaurantAdjustments.get(restaurant.id) ?? 0) * 0.12;

    const weighted =
      dietaryCompatibility * weights.dietaryCompatibility +
      cuisinePreference * weights.cuisinePreference +
      preferenceMatch * weights.preferenceMatch +
      restaurantRating * weights.restaurantRating +
      dishRating * weights.dishRating +
      distance * weights.distance +
      deliveryEta * weights.deliveryEta +
      priceCompatibility * weights.priceCompatibility +
      availability * weights.availability +
      ctx.bonus +
      feedbackAdjustment;

    const normalizedScore = Math.round(clamp01(weighted) * 10000) / 100;

    const breakdown: ScoreBreakdown = {
      dietaryCompatibility: Math.round(dietaryCompatibility * 100) / 100,
      cuisinePreference: Math.round(cuisinePreference * 100) / 100,
      preferenceMatch: Math.round(preferenceMatch * 100) / 100,
      restaurantRating: Math.round(restaurantRating * 100) / 100,
      dishRating: Math.round(dishRating * 100) / 100,
      distance: Math.round(distance * 100) / 100,
      deliveryEta: Math.round(deliveryEta * 100) / 100,
      priceCompatibility: Math.round(priceCompatibility * 100) / 100,
      availability,
      contextBonus: Math.round(ctx.bonus * 100) / 100,
      feedbackAdjustment: Math.round(feedbackAdjustment * 100) / 100,
    };

    const sanitizedRestaurant: RestaurantSummaryDto = {
      ...restaurant,
      name: sanitizeUntrustedText(restaurant.name),
      description: sanitizeUntrustedText(restaurant.description),
    };

    scored.push({
      restaurant: sanitizedRestaurant,
      score: normalizedScore,
      breakdown,
      explanations: buildRestaurantExplanations({
        restaurant: sanitizedRestaurant,
        signals: input.signals,
        maxDeliveryMinutes: input.context.maxDeliveryMinutes,
        contextReasons: ctx.reasons,
      }),
      safetyDisclaimer: SAFETY_DISCLAIMER,
    });
  }

  scored.sort((a, b) => b.score - a.score || b.restaurant.rating - a.restaurant.rating);
  return scored.slice(0, input.context.limit);
}
