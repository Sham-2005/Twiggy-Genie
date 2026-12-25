import type { TwiggyMcpServiceAdapter } from '@twiggy/mcp-server';
import type { DishQueryParams, RestaurantQueryParams } from '../repositories/commerce-contracts.js';
import type { CartService } from '../services/cart.service.js';
import type { CheckoutOrderService } from '../services/checkout-order.service.js';
import type { CommerceService } from '../services/commerce.service.js';
import type { RecommendationService } from '../services/recommendation.service.js';
import type { UserService } from '../services/user.service.js';

export interface McpAdapterServices {
  commerceService: CommerceService;
  cartService: CartService;
  checkoutOrderService: CheckoutOrderService;
  userService: UserService;
  recommendationService?: RecommendationService;
}

/**
 * Thin adapter delegating every MCP tool call directly to existing backend services.
 * Zero business logic is duplicated here.
 */
export function createMcpServiceAdapter(services: McpAdapterServices): TwiggyMcpServiceAdapter {
  const { commerceService, cartService, checkoutOrderService, userService } = services;

  return {
    async searchRestaurants(input) {
      const hasCoords = input.lat !== undefined && input.lng !== undefined;
      const query: RestaurantQueryParams = {
        page: input.page,
        limit: input.limit,
        sortBy: hasCoords ? 'distance' : 'rating',
        sortOrder: hasCoords ? 'asc' : 'desc',
      };
      if (input.query) query.q = input.query;
      if (input.city) query.city = input.city;
      if (input.cuisine) query.cuisine = input.cuisine;
      if (input.maxPriceBand !== undefined) query.maxPriceBand = input.maxPriceBand;
      if (input.minRating !== undefined) query.minRating = input.minRating;
      if (input.availableOnly !== undefined) query.availableOnly = input.availableOnly;
      if (input.dietaryPreference === 'veg' || input.dietaryPreference === 'vegan') {
        query.vegOnly = true;
      }
      if (input.dietaryPreference === 'jain') {
        query.jainOnly = true;
      }
      if (hasCoords && input.lat !== undefined && input.lng !== undefined) {
        query.lat = input.lat;
        query.lng = input.lng;
      }
      return commerceService.listRestaurants(query);
    },

    async getMenu(input) {
      const query: Omit<DishQueryParams, 'restaurantId'> = {
        page: input.page,
        limit: input.limit,
        sortBy: 'rating',
        sortOrder: 'desc',
      };
      if (input.category) query.category = input.category;
      if (input.vegType) query.vegType = input.vegType;
      if (input.jainFriendly !== undefined) query.jainFriendly = input.jainFriendly;
      if (input.excludeAllergens && input.excludeAllergens.length > 0) {
        query.excludeAllergens = input.excludeAllergens;
      }
      if (input.availableOnly !== undefined) query.availableOnly = input.availableOnly;
      return commerceService.getRestaurantMenu(input.restaurantId, query);
    },

    addToCart(userId, input) {
      return cartService.addItem(userId, input);
    },

    viewCart(userId) {
      return cartService.getCart(userId);
    },

    updateCartItem(userId, input) {
      const payload: { quantity: number; notes?: string | null } = { quantity: input.quantity };
      if (input.notes !== undefined) payload.notes = input.notes;
      return cartService.updateItem(userId, input.itemId, payload);
    },

    clearCart(userId) {
      return cartService.clearCart(userId);
    },

    previewOrder(userId, input) {
      return checkoutOrderService.createPreview(userId, input, {});
    },

    placeOrder(userId, input) {
      return checkoutOrderService.placeOrder(userId, input, {});
    },

    trackOrder(userId, orderId) {
      return checkoutOrderService.trackOrder(userId, orderId);
    },

    cancelOrder(userId, orderId, reason) {
      return checkoutOrderService.cancelOrder(userId, orderId, reason, {});
    },

    getProfile(userId) {
      return userService.getProfile(userId);
    },

    getOrderHistory(userId, page, limit) {
      return checkoutOrderService.listOrders(userId, page, limit);
    },

    async getRecommendations(userId, input) {
      if (services.recommendationService) {
        const recResult = await services.recommendationService.getDishRecommendations(userId, {
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.maxPrice !== undefined ? { maxBudget: input.maxPrice } : {}),
          limit: input.limit,
        });
        return {
          basis: {
            ...recResult.context,
            explanationsIncluded: true,
          },
          items: recResult.items.map((r) => r.dish),
          disclaimer: recResult.safetyDisclaimer,
        };
      }

      const profile = await userService.getProfile(userId);
      const dietaryCodes = profile.dietaryPreferences.map((d) => d.code);
      const allergyCodes = profile.allergies.map((a) => a.code);

      const city = input.city ?? profile.preferredCity ?? undefined;
      const maxPrice = input.maxPrice ?? profile.budgetMax ?? undefined;
      const wantsVeg = dietaryCodes.includes('veg') || dietaryCodes.includes('vegan');
      const wantsJain = dietaryCodes.includes('jain');
      const wantsEgg = dietaryCodes.includes('egg');

      const query: DishQueryParams = {
        page: 1,
        limit: input.limit,
        sortBy: 'rating',
        sortOrder: 'desc',
        availableOnly: true,
      };
      if (city) query.city = city;
      if (maxPrice !== undefined) query.maxPrice = maxPrice;
      if (profile.spicePreference !== null) query.maxSpiceLevel = profile.spicePreference;
      if (wantsVeg) query.vegType = 'VEG';
      else if (wantsEgg) query.vegType = 'EGG';
      if (wantsJain) query.jainFriendly = true;
      if (allergyCodes.length > 0) query.excludeAllergens = allergyCodes;

      const result = await commerceService.listDishes(query);

      return {
        basis: {
          city: city ?? null,
          maxPrice: maxPrice ?? null,
          maxSpiceLevel: profile.spicePreference,
          dietaryCodes,
          excludedAllergens: allergyCodes,
        },
        items: result.items,
        disclaimer:
          'Recommendations filter strictly by catalog dietary and allergen records and are not lab-certified allergen-free guarantees.',
      };
    },
  };
}
