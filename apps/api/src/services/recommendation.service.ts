import type { PrismaClient } from '@twiggy/database';
import {
  RecommendationEngine,
  UserScopedRecommendationCache,
  inferMealSlotFromHour,
  type CombinedRecommendationsResult,
  type FeedbackEventRecord,
  type MealSlot,
  type OrderHistorySignalItem,
  type RankedDishRecommendation,
  type RankedRestaurantRecommendation,
  type RecommendationFeedbackAction,
  type RecommendationRequestContext,
  type WeatherCondition,
} from '@twiggy/recommendation-engine';
import { HTTP_STATUS, type DishDto, type RestaurantSummaryDto } from '@twiggy/shared';
import { getLocalDayAndMinutes } from '../commerce/availability.js';
import { HttpError } from '../middleware/error-handler.js';
import type { DishQueryParams, RestaurantQueryParams } from '../repositories/commerce-contracts.js';
import type { RequestMeta } from '../repositories/contracts.js';
import type { CommerceService } from './commerce.service.js';
import type { UserService } from './user.service.js';

export interface RecordFeedbackInput {
  targetType: 'DISH' | 'RESTAURANT' | 'PREFERENCES';
  targetId: string;
  action: RecommendationFeedbackAction;
}

const VALID_ACTIONS = new Set<RecommendationFeedbackAction>([
  'LIKE',
  'DISLIKE',
  'FAVOURITE',
  'UNFAVOURITE',
  'DISMISS',
  'RESET',
]);

export class RecommendationService {
  private readonly engine = new RecommendationEngine();
  private readonly cache: UserScopedRecommendationCache<CombinedRecommendationsResult>;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly commerceService: CommerceService,
    private readonly userService: UserService,
    cacheTtlSeconds = 300,
  ) {
    this.cache = new UserScopedRecommendationCache<CombinedRecommendationsResult>(cacheTtlSeconds);
  }

  invalidateUserCache(userId: string): void {
    this.cache.invalidateUser(userId);
  }

  private buildCacheKey(ctx: RecommendationRequestContext): string {
    return JSON.stringify({
      city: ctx.city ?? null,
      cuisine: ctx.cuisine ?? null,
      mealSlot: ctx.mealSlot ?? 'auto',
      maxBudget: ctx.maxBudget ?? null,
      maxDeliveryMinutes: ctx.maxDeliveryMinutes ?? null,
      weather: ctx.weather ?? null,
      spiceLevel: ctx.spiceLevel ?? null,
      dietaryOverride: ctx.dietaryOverride ?? null,
      excludeAllergens: ctx.excludeAllergens ? [...ctx.excludeAllergens].sort() : [],
      quickDelivery: Boolean(ctx.quickDelivery),
      personalizationStrength: ctx.personalizationStrength ?? 1,
      limit: ctx.limit,
    });
  }

  private async loadOrderHistorySignals(userId: string): Promise<OrderHistorySignalItem[]> {
    const orders = await this.prisma.order.findMany({
      where: { userId, status: { not: 'CANCELLED' } },
      orderBy: { placedAt: 'desc' },
      take: 30,
      select: {
        restaurantId: true,
        restaurant: { select: { cuisine: true } },
        items: {
          select: {
            dishId: true,
            quantity: true,
            unitPrice: true,
            dish: { select: { spiceLevel: true } },
          },
        },
      },
    });

    const signals: OrderHistorySignalItem[] = [];
    for (const order of orders) {
      for (const item of order.items) {
        signals.push({
          restaurantId: order.restaurantId,
          cuisine: order.restaurant.cuisine,
          dishId: item.dishId,
          spiceLevel: item.dish.spiceLevel,
          price: item.unitPrice,
          quantity: item.quantity,
        });
      }
    }
    return signals;
  }

  private async loadFeedbackEvents(userId: string): Promise<FeedbackEventRecord[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        actorUserId: userId,
        entityType: 'RecommendationFeedback',
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        action: true,
        entityId: true,
        metadata: true,
        createdAt: true,
      },
    });

    const events: FeedbackEventRecord[] = [];
    for (const row of rows) {
      const meta =
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      const targetType = meta.targetType;
      const action = meta.feedbackAction;
      if (
        (targetType === 'DISH' || targetType === 'RESTAURANT' || targetType === 'PREFERENCES') &&
        typeof action === 'string' &&
        VALID_ACTIONS.has(action as RecommendationFeedbackAction)
      ) {
        events.push({
          targetType,
          targetId: row.entityId ?? 'preferences',
          action: action as RecommendationFeedbackAction,
          createdAt: row.createdAt.toISOString(),
        });
      }
    }
    return events;
  }

  async getRecommendations(
    userId: string,
    rawContext: RecommendationRequestContext,
  ): Promise<CombinedRecommendationsResult> {
    const cacheKey = this.buildCacheKey(rawContext);
    const cached = this.cache.get(userId, cacheKey);
    if (cached) return cached;

    const [profile, orderHistory, feedbackEvents] = await Promise.all([
      this.userService.getProfile(userId),
      this.loadOrderHistorySignals(userId),
      this.loadFeedbackEvents(userId),
    ]);

    const city = rawContext.city ?? profile.preferredCity ?? undefined;
    const defaultAddress =
      profile.addresses.find((a) => a.id === profile.defaultAddressId) ??
      profile.addresses.find((a) => a.isDefault) ??
      profile.addresses[0];

    const addrLat = defaultAddress?.lat ?? null;
    const addrLng = defaultAddress?.lng ?? null;
    const hasCoords = addrLat !== null && addrLng !== null;

    const restQuery: RestaurantQueryParams = {
      page: 1,
      limit: 60,
      sortBy: hasCoords ? 'distance' : 'rating',
      sortOrder: hasCoords ? 'asc' : 'desc',
      availableOnly: true,
    };
    if (city) restQuery.city = city;
    if (rawContext.cuisine) restQuery.cuisine = rawContext.cuisine;
    if (hasCoords) {
      restQuery.lat = addrLat;
      restQuery.lng = addrLng;
    }

    const dietaryCodes = profile.dietaryPreferences.map((d) => d.code.toLowerCase());
    if (rawContext.dietaryOverride) dietaryCodes.push(rawContext.dietaryOverride);
    const wantsVeg = dietaryCodes.includes('veg') || dietaryCodes.includes('vegan');
    const wantsJain = dietaryCodes.includes('jain');
    const wantsEgg = dietaryCodes.includes('egg');
    const allergyCodes = [
      ...new Set([
        ...profile.allergies.map((a) => a.code.toLowerCase()),
        ...(rawContext.excludeAllergens ?? []).map((a) => a.toLowerCase()),
      ]),
    ];

    const dishQuery: DishQueryParams = {
      page: 1,
      limit: 100,
      sortBy: 'rating',
      sortOrder: 'desc',
      availableOnly: true,
    };
    if (city) dishQuery.city = city;
    if (rawContext.cuisine) dishQuery.cuisine = rawContext.cuisine;
    if (rawContext.maxBudget !== undefined) dishQuery.maxPrice = rawContext.maxBudget;
    if (wantsVeg) dishQuery.vegType = 'VEG';
    else if (wantsEgg) dishQuery.vegType = 'EGG';
    if (wantsJain) dishQuery.jainFriendly = true;
    if (allergyCodes.length > 0) dishQuery.excludeAllergens = allergyCodes;

    const [restRes, dishRes] = await Promise.all([
      this.commerceService.listRestaurants(restQuery),
      this.commerceService.listDishes(dishQuery),
    ]);

    const restaurantById = new Map<string, RestaurantSummaryDto>();
    for (const r of restRes.items) restaurantById.set(r.id, r);

    const { minutesOfDay } = getLocalDayAndMinutes();
    const effectiveMealSlot: MealSlot =
      rawContext.mealSlot ?? inferMealSlotFromHour(Math.floor(minutesOfDay / 60));

    const result = this.engine.recommend({
      profile,
      dishes: dishRes.items,
      restaurants: restRes.items,
      restaurantById,
      orderHistory,
      feedbackEvents,
      context: {
        ...rawContext,
        mealSlot: effectiveMealSlot,
      },
    });

    this.cache.set(userId, cacheKey, result);
    return result;
  }

  async getDishRecommendations(
    userId: string,
    context: RecommendationRequestContext,
  ): Promise<{
    context: CombinedRecommendationsResult['context'];
    items: readonly RankedDishRecommendation[];
    safetyDisclaimer: string;
    untrustedDataNotice: string;
  }> {
    const full = await this.getRecommendations(userId, context);
    return {
      context: full.context,
      items: full.dishes,
      safetyDisclaimer: full.safetyDisclaimer,
      untrustedDataNotice: full.untrustedDataNotice,
    };
  }

  async getRestaurantRecommendations(
    userId: string,
    context: RecommendationRequestContext,
  ): Promise<{
    context: CombinedRecommendationsResult['context'];
    items: readonly RankedRestaurantRecommendation[];
    safetyDisclaimer: string;
    untrustedDataNotice: string;
  }> {
    const full = await this.getRecommendations(userId, context);
    return {
      context: full.context,
      items: full.restaurants,
      safetyDisclaimer: full.safetyDisclaimer,
      untrustedDataNotice: full.untrustedDataNotice,
    };
  }

  async getTrending(
    userId: string,
    input: { city?: string; limit: number },
  ): Promise<{
    items: readonly DishDto[];
    basis: string;
    safetyDisclaimer: string;
  }> {
    const profile = await this.userService.getProfile(userId);
    const dietaryCodes = profile.dietaryPreferences.map((d) => d.code.toLowerCase());
    const allergyCodes = profile.allergies.map((a) => a.code.toLowerCase());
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
    const city = input.city ?? profile.preferredCity ?? undefined;
    if (city) query.city = city;
    if (wantsVeg) query.vegType = 'VEG';
    else if (wantsEgg) query.vegType = 'EGG';
    if (wantsJain) query.jainFriendly = true;
    if (allergyCodes.length > 0) query.excludeAllergens = allergyCodes;

    const dishes = await this.commerceService.listDishes(query);
    return {
      items: dishes.items,
      basis: 'Top-rated currently available dishes filtered by your dietary and allergy profile.',
      safetyDisclaimer:
        'Catalog allergen records only; does not guarantee medical safety or lab-certified allergen absence.',
    };
  }

  async recordFeedback(
    userId: string,
    input: RecordFeedbackInput,
    meta: RequestMeta,
  ): Promise<{ recorded: true; action: RecommendationFeedbackAction; targetId: string }> {
    if (input.targetType === 'PREFERENCES') {
      if (input.action !== 'RESET') {
        throw new HttpError(
          HTTP_STATUS.BAD_REQUEST,
          'INVALID_FEEDBACK_ACTION',
          'PREFERENCES target only supports RESET action.',
        );
      }
    } else if (input.action === 'RESET') {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_FEEDBACK_ACTION',
        'RESET action is only valid for PREFERENCES target.',
      );
    } else if (input.targetType === 'DISH') {
      const exists = await this.prisma.dish.findUnique({
        where: { id: input.targetId },
        select: { id: true },
      });
      if (!exists) {
        throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
      }
    } else {
      const exists = await this.prisma.restaurant.findUnique({
        where: { id: input.targetId },
        select: { id: true },
      });
      if (!exists) {
        throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
      }
    }

    await this.prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action: `REC_FEEDBACK_${input.action}`,
        entityType: 'RecommendationFeedback',
        entityId: input.targetId,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: {
          targetType: input.targetType,
          feedbackAction: input.action,
        },
      },
    });

    this.invalidateUserCache(userId);
    return { recorded: true, action: input.action, targetId: input.targetId };
  }
}

export type { MealSlot, WeatherCondition };
