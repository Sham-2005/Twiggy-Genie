import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import type { UserPreferenceSignals } from '../interfaces.js';

export function buildDishExplanations(input: {
  dish: DishDto;
  restaurant: RestaurantSummaryDto | undefined;
  signals: UserPreferenceSignals;
  maxDeliveryMinutes: number | undefined;
  contextReasons: readonly string[];
}): string[] {
  const reasons: string[] = [];
  const cuisineLower = input.dish.restaurantCuisine.toLowerCase();

  if (input.signals.explicitCuisines.includes(cuisineLower)) {
    reasons.push(`Matches your preferred cuisine (${input.dish.restaurantCuisine}).`);
  } else if ((input.signals.learnedCuisineScores.get(cuisineLower) ?? 0) > 0.25) {
    reasons.push(`Similar to ${input.dish.restaurantCuisine} dishes you ordered previously.`);
  }

  if (input.signals.requiresJain && input.dish.jainFriendly) {
    reasons.push('Marked Jain-friendly in the catalog.');
  } else if (input.signals.requiredVegType === 'VEG' && input.dish.vegType === 'VEG') {
    reasons.push('Matches your vegetarian preference based on catalog information.');
  }

  if (input.signals.budgetMax !== null && input.dish.price <= input.signals.budgetMax) {
    reasons.push(`Fits your budget (₹${input.dish.price} ≤ ₹${input.signals.budgetMax}).`);
  }

  if (input.restaurant?.deliveryEstimate) {
    const eta = input.restaurant.deliveryEstimate.estimatedDeliveryMinutes;
    if (input.maxDeliveryMinutes !== undefined && eta <= input.maxDeliveryMinutes) {
      reasons.push(
        `Estimated delivery (${eta} mins) is within your ${input.maxDeliveryMinutes}-minute limit.`,
      );
    } else if (input.restaurant.deliveryEstimate.distanceKm <= 3) {
      reasons.push(`Nearby restaurant (${input.restaurant.deliveryEstimate.distanceKm} km away).`);
    }
  }

  if (input.dish.rating >= 4.4) {
    reasons.push(`Highly rated dish (★${input.dish.rating}).`);
  }

  if (input.signals.feedback.favouriteDishIds.has(input.dish.id)) {
    reasons.push('Saved in your favourites.');
  }

  if (input.dish.isAvailable && input.dish.isOrderable) {
    reasons.push(`Available at ${input.dish.restaurantName}.`);
  }

  reasons.push(...input.contextReasons);

  if (reasons.length === 0) {
    reasons.push(
      `Popular available option at ${input.dish.restaurantName} (★${input.dish.rating}).`,
    );
  }

  return reasons.slice(0, 5);
}

export function buildRestaurantExplanations(input: {
  restaurant: RestaurantSummaryDto;
  signals: UserPreferenceSignals;
  maxDeliveryMinutes: number | undefined;
  contextReasons: readonly string[];
}): string[] {
  const reasons: string[] = [];
  const cuisineLower = input.restaurant.cuisine.toLowerCase();

  if (input.signals.explicitCuisines.includes(cuisineLower)) {
    reasons.push(`Matches your preferred cuisine (${input.restaurant.cuisine}).`);
  }
  if (input.restaurant.rating >= 4.3) {
    reasons.push(`High restaurant rating (★${input.restaurant.rating}).`);
  }
  if (input.restaurant.deliveryEstimate) {
    const { distanceKm, estimatedDeliveryMinutes } = input.restaurant.deliveryEstimate;
    if (
      input.maxDeliveryMinutes !== undefined &&
      estimatedDeliveryMinutes <= input.maxDeliveryMinutes
    ) {
      reasons.push(`Estimated delivery (${estimatedDeliveryMinutes} mins) meets your target.`);
    } else {
      reasons.push(`Approx. ${distanceKm} km away (~${estimatedDeliveryMinutes} mins ETA).`);
    }
  }
  if (input.signals.feedback.favouriteRestaurantIds.has(input.restaurant.id)) {
    reasons.push('One of your favourite restaurants.');
  }
  if (input.restaurant.isCurrentlyOpen) {
    reasons.push('Currently open and accepting orders.');
  }

  reasons.push(...input.contextReasons);

  if (reasons.length === 0) {
    reasons.push(`Available ${input.restaurant.cuisine} restaurant in ${input.restaurant.city}.`);
  }

  return reasons.slice(0, 5);
}
