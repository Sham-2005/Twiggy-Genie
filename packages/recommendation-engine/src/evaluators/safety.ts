import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import type { UserPreferenceSignals } from '../interfaces.js';

export function sanitizeUntrustedText(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    out += code <= 0x1f || code === 0x7f ? ' ' : (value[i] ?? '');
  }
  return out.trim();
}

export interface SafetyEvaluation {
  readonly compatible: boolean;
  readonly reason?: string;
}

/**
 * Hard dietary compatibility rule. Applied BEFORE ranking — never overridden by high scores.
 */
export function evaluateDietaryCompatibility(
  dish: DishDto,
  signals: UserPreferenceSignals,
): SafetyEvaluation {
  if (signals.requiresJain && !dish.jainFriendly) {
    return { compatible: false, reason: 'Dish is not marked Jain-friendly in catalog.' };
  }
  if (signals.requiredVegType === 'VEG' && dish.vegType !== 'VEG') {
    return {
      compatible: false,
      reason: `Dish is ${dish.vegType}, incompatible with veg/vegan preference.`,
    };
  }
  if (signals.requiredVegType === 'EGG' && dish.vegType === 'NONVEG') {
    return {
      compatible: false,
      reason: 'Dish is NONVEG, incompatible with eggetarian preference.',
    };
  }
  return { compatible: true };
}

/**
 * Hard allergen safety rule. Applied BEFORE ranking — rejects any known catalog conflict.
 */
export function evaluateAllergenSafety(
  dish: DishDto,
  excludedAllergens: readonly string[],
): SafetyEvaluation {
  if (excludedAllergens.length === 0) return { compatible: true };
  if (dish.allergenDataSource === 'missing') {
    return {
      compatible: false,
      reason: 'Allergen data is missing; cannot verify dish against allergy profile.',
    };
  }
  const excludedSet = new Set(excludedAllergens.map((c) => c.trim().toLowerCase()));
  for (const allergen of dish.allergens) {
    if (excludedSet.has(allergen.code.toLowerCase())) {
      return { compatible: false, reason: `Contains catalog allergen: ${allergen.code}.` };
    }
  }
  return { compatible: true };
}

export function isDishOrderable(
  dish: DishDto,
  restaurant: RestaurantSummaryDto | undefined,
): boolean {
  if (!dish.isAvailable || !dish.isOrderable) return false;
  if (restaurant && (!restaurant.isOpen || !restaurant.isCurrentlyOpen)) return false;
  return true;
}

export function isRestaurantOrderable(restaurant: RestaurantSummaryDto): boolean {
  return restaurant.isOpen && restaurant.isCurrentlyOpen;
}
