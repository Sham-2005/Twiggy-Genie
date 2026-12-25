import type { FeedbackEventRecord, ProcessedFeedbackSignals } from '../interfaces.js';

const MAX_ADJUSTMENT = 0.5;

function clampAdjustment(val: number): number {
  return Math.max(-MAX_ADJUSTMENT, Math.min(MAX_ADJUSTMENT, val));
}

/**
 * Aggregates user feedback events into bounded ranking adjustments and favourite sets.
 * Respects the most recent RESET event so users can clear learned feedback influence anytime.
 */
export function processFeedbackSignals(
  events: readonly FeedbackEventRecord[],
): ProcessedFeedbackSignals {
  const sorted = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let startIndex = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const evt = sorted[i];
    if (evt?.targetType === 'PREFERENCES' && evt.action === 'RESET') {
      startIndex = i + 1;
      break;
    }
  }

  const dishAdjustments = new Map<string, number>();
  const restaurantAdjustments = new Map<string, number>();
  const favouriteDishIds = new Set<string>();
  const favouriteRestaurantIds = new Set<string>();
  const dismissedDishIds = new Set<string>();

  for (let i = startIndex; i < sorted.length; i++) {
    const evt = sorted[i];
    if (!evt) continue;

    if (evt.targetType === 'DISH') {
      const prev = dishAdjustments.get(evt.targetId) ?? 0;
      switch (evt.action) {
        case 'LIKE':
          dishAdjustments.set(evt.targetId, clampAdjustment(prev + 0.15));
          dismissedDishIds.delete(evt.targetId);
          break;
        case 'FAVOURITE':
          favouriteDishIds.add(evt.targetId);
          dishAdjustments.set(evt.targetId, clampAdjustment(prev + 0.25));
          dismissedDishIds.delete(evt.targetId);
          break;
        case 'UNFAVOURITE':
          favouriteDishIds.delete(evt.targetId);
          break;
        case 'DISLIKE':
          favouriteDishIds.delete(evt.targetId);
          dishAdjustments.set(evt.targetId, clampAdjustment(prev - 0.3));
          break;
        case 'DISMISS':
          dismissedDishIds.add(evt.targetId);
          dishAdjustments.set(evt.targetId, clampAdjustment(prev - 0.2));
          break;
        case 'RESET':
          break;
      }
    } else if (evt.targetType === 'RESTAURANT') {
      const prev = restaurantAdjustments.get(evt.targetId) ?? 0;
      switch (evt.action) {
        case 'LIKE':
          restaurantAdjustments.set(evt.targetId, clampAdjustment(prev + 0.15));
          break;
        case 'FAVOURITE':
          favouriteRestaurantIds.add(evt.targetId);
          restaurantAdjustments.set(evt.targetId, clampAdjustment(prev + 0.25));
          break;
        case 'UNFAVOURITE':
          favouriteRestaurantIds.delete(evt.targetId);
          break;
        case 'DISLIKE':
          favouriteRestaurantIds.delete(evt.targetId);
          restaurantAdjustments.set(evt.targetId, clampAdjustment(prev - 0.3));
          break;
        case 'DISMISS':
        case 'RESET':
          break;
      }
    }
  }

  return {
    dishAdjustments,
    restaurantAdjustments,
    favouriteDishIds,
    favouriteRestaurantIds,
    dismissedDishIds,
  };
}
