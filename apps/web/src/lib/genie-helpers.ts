import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import type {
  GenieStructuredDataDto,
  GenieStructuredOrderCardDto,
  GenieStructuredRecommendationCardDto,
} from './api-client';

export const GENIE_SUGGESTED_PROMPTS = [
  'Find vegetarian food near me.',
  'Recommend something under ₹300.',
  'Show me quick delivery options.',
  'Find Jain-friendly dishes.',
  'Show my recent orders.',
  'Help me track my latest order.',
] as const;

const TOOL_LABELS = new Map<string, string>([
  ['search_restaurants', 'Searching restaurants'],
  ['get_menu', 'Retrieving restaurant menu'],
  ['add_to_cart', 'Adding item to cart'],
  ['view_cart', 'Checking your cart'],
  ['update_cart_item', 'Updating cart item'],
  ['clear_cart', 'Clearing cart'],
  ['preview_order', 'Previewing checkout totals'],
  ['place_order', 'Checking order placement safeguard'],
  ['track_order', 'Tracking order status'],
  ['cancel_order', 'Requesting order cancellation'],
  ['get_profile', 'Loading saved preferences'],
  ['get_order_history', 'Loading order history'],
  ['get_recommendations', 'Finding personalized recommendations'],
  ['get_analytics', 'Checking your personal food analytics'],
]);

export function getGenieToolLabel(toolName: string): string {
  return TOOL_LABELS.get(toolName) ?? toolName.replaceAll('_', ' ');
}

export const CART_MUTATING_TOOLS = new Set<string>([
  'add_to_cart',
  'update_cart_item',
  'clear_cart',
]);

export const ORDER_MUTATING_TOOLS = new Set<string>(['place_order', 'cancel_order']);

export function formatMessageTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidRestaurant(raw: unknown): raw is RestaurantSummaryDto {
  return (
    isRecord(raw) &&
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.name === 'string' &&
    raw.name.length > 0 &&
    typeof raw.cuisine === 'string' &&
    typeof raw.city === 'string' &&
    typeof raw.rating === 'number' &&
    Number.isFinite(raw.rating) &&
    typeof raw.priceBand === 'number' &&
    typeof raw.isCurrentlyOpen === 'boolean'
  );
}

function isValidDish(raw: unknown): raw is DishDto {
  return (
    isRecord(raw) &&
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.restaurantId === 'string' &&
    typeof raw.restaurantName === 'string' &&
    typeof raw.name === 'string' &&
    raw.name.length > 0 &&
    typeof raw.price === 'number' &&
    Number.isFinite(raw.price) &&
    raw.price >= 0 &&
    typeof raw.rating === 'number' &&
    typeof raw.isAvailable === 'boolean' &&
    typeof raw.isOrderable === 'boolean' &&
    (raw.vegType === 'VEG' || raw.vegType === 'EGG' || raw.vegType === 'NONVEG')
  );
}

function isValidOrderCard(raw: unknown): raw is GenieStructuredOrderCardDto {
  return (
    isRecord(raw) &&
    typeof raw.id === 'string' &&
    raw.id.length > 0 &&
    typeof raw.orderNumber === 'string' &&
    raw.orderNumber.length > 0 &&
    typeof raw.status === 'string' &&
    typeof raw.restaurantName === 'string' &&
    (raw.totalPaise === undefined || (typeof raw.totalPaise === 'number' && raw.totalPaise >= 0))
  );
}

/**
 * Validates runtime structured commerce payloads from SSE responses or persisted
 * conversation metadata so malformed/incomplete records never render fabricated UI.
 */
export function parseGenieStructuredData(raw: unknown): GenieStructuredDataDto | undefined {
  if (!isRecord(raw)) return undefined;

  const restaurants = Array.isArray(raw.restaurants)
    ? raw.restaurants.filter(isValidRestaurant)
    : undefined;
  const dishes = Array.isArray(raw.dishes) ? raw.dishes.filter(isValidDish) : undefined;
  const recommendations = Array.isArray(raw.recommendations)
    ? raw.recommendations
        .filter((item): item is Record<string, unknown> => isRecord(item) && isValidDish(item.dish))
        .map((item): GenieStructuredRecommendationCardDto => ({
          dish: item.dish as DishDto,
          ...(typeof item.explanation === 'string' ? { explanation: item.explanation } : {}),
          ...(typeof item.disclaimer === 'string' ? { disclaimer: item.disclaimer } : {}),
        }))
    : undefined;
  const orders = Array.isArray(raw.orders) ? raw.orders.filter(isValidOrderCard) : undefined;

  const hasAny =
    (restaurants?.length ?? 0) > 0 ||
    (dishes?.length ?? 0) > 0 ||
    (recommendations?.length ?? 0) > 0 ||
    (orders?.length ?? 0) > 0;

  if (!hasAny) return undefined;

  return {
    ...(restaurants && restaurants.length > 0 ? { restaurants } : {}),
    ...(dishes && dishes.length > 0 ? { dishes } : {}),
    ...(recommendations && recommendations.length > 0 ? { recommendations } : {}),
    ...(orders && orders.length > 0 ? { orders } : {}),
  };
}
