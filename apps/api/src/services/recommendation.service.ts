import type { PrismaClient } from '@twiggy/database';
import {
  NullWeatherProvider,
  RecommendationEngine,
  UserScopedRecommendationCache,
  describeWeatherCondition,
  getLocalContext,
  type CombinedRecommendationsResult,
  type FeedbackEventRecord,
  type IndianSeason,
  type MealSlot,
  type OrderHistorySignalItem,
  type RankedDishRecommendation,
  type RankedRestaurantRecommendation,
  type RecommendationFeedbackAction,
  type RecommendationRequestContext,
  type WeatherCondition,
  type WeatherProvider,
  type WeatherSourceKind,
} from '@twiggy/recommendation-engine';
import { HTTP_STATUS, type DishDto, type RestaurantSummaryDto } from '@twiggy/shared';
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
  private readonly weatherProvider: WeatherProvider;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly commerceService: CommerceService,
    private readonly userService: UserService,
    cacheTtlSeconds = 300,
    weatherProvider: WeatherProvider = new NullWeatherProvider(),
    private readonly onUserSignalsChanged?: (userId: string) => void,
  ) {
    this.cache = new UserScopedRecommendationCache<CombinedRecommendationsResult>(cacheTtlSeconds);
    this.weatherProvider = weatherProvider;
  }

  invalidateUserCache(userId: string): void {
    this.cache.invalidateUser(userId);
  }

  private buildCacheKey(ctx: RecommendationRequestContext): string {
    const localCtx = getLocalContext(new Date(), ctx.timezone);
    return JSON.stringify({
      city: ctx.city ?? null,
      cuisine: ctx.cuisine ?? null,
      mealSlot: ctx.mealSlot ?? localCtx.mealSlot,
      season: ctx.season ?? localCtx.season,
      timezone: localCtx.timezone,
      maxBudget: ctx.maxBudget ?? null,
      maxDeliveryMinutes: ctx.maxDeliveryMinutes ?? null,
      weather: ctx.weather ?? null,
      latGrid: ctx.lat !== undefined ? ctx.lat.toFixed(1) : null,
      lngGrid: ctx.lng !== undefined ? ctx.lng.toFixed(1) : null,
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
        placedAt: true,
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
      const placedAt = order.placedAt.toISOString();
      for (const item of order.items) {
        signals.push({
          restaurantId: order.restaurantId,
          cuisine: order.restaurant.cuisine,
          dishId: item.dishId,
          spiceLevel: item.dish.spiceLevel,
          price: item.unitPrice,
          quantity: item.quantity,
          placedAt,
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

    const [profile, orderHistory, feedbackEvents, favDishes, favRestaurants] = await Promise.all([
      this.userService.getProfile(userId),
      this.loadOrderHistorySignals(userId),
      this.loadFeedbackEvents(userId),
      this.prisma.favoriteDish.findMany({ where: { userId }, select: { dishId: true } }),
      this.prisma.favoriteRestaurant.findMany({
        where: { userId },
        select: { restaurantId: true },
      }),
    ]);

    const city = rawContext.city ?? profile.preferredCity ?? undefined;
    const defaultAddress =
      profile.addresses.find((a) => a.id === profile.defaultAddressId) ??
      profile.addresses.find((a) => a.isDefault) ??
      profile.addresses[0];

    const addrLat = rawContext.lat ?? defaultAddress?.lat ?? null;
    const addrLng = rawContext.lng ?? defaultAddress?.lng ?? null;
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

    // Optional cached weather fetch (zero repeated calls; never exposes exact coordinates).
    const weatherSnapshotPromise =
      rawContext.weather === undefined && hasCoords
        ? this.weatherProvider.getCurrentWeather({ lat: addrLat, lng: addrLng })
        : Promise.resolve(null);

    const [restRes, dishRes, weatherSnapshot] = await Promise.all([
      this.commerceService.listRestaurants(restQuery),
      this.commerceService.listDishes(dishQuery),
      weatherSnapshotPromise,
    ]);

    const restaurantById = new Map<string, RestaurantSummaryDto>();
    for (const r of restRes.items) restaurantById.set(r.id, r);

    const localCtx = getLocalContext(new Date(), rawContext.timezone);
    const effectiveMealSlot: MealSlot = rawContext.mealSlot ?? localCtx.mealSlot;
    const effectiveSeason: IndianSeason = rawContext.season ?? localCtx.season;
    const effectiveWeather: WeatherCondition | undefined =
      rawContext.weather ?? weatherSnapshot?.condition;
    const weatherSource: WeatherSourceKind = rawContext.weather
      ? 'explicit'
      : weatherSnapshot
        ? weatherSnapshot.source
        : 'none';
    const weatherSummary = rawContext.weather
      ? describeWeatherCondition(rawContext.weather, null)
      : (weatherSnapshot?.summary ?? undefined);

    const mergedContext: RecommendationRequestContext = {
      ...rawContext,
      mealSlot: effectiveMealSlot,
      season: effectiveSeason,
      timezone: localCtx.timezone,
      weatherSource,
      ...(effectiveWeather ? { weather: effectiveWeather } : {}),
      ...(weatherSummary ? { weatherSummary } : {}),
    };

    const result = this.engine.recommend({
      profile,
      dishes: dishRes.items,
      restaurants: restRes.items,
      restaurantById,
      orderHistory,
      feedbackEvents,
      favoriteDishIds: favDishes.map((f) => f.dishId),
      favoriteRestaurantIds: favRestaurants.map((f) => f.restaurantId),
      context: mergedContext,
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
    this.onUserSignalsChanged?.(userId);
    return { recorded: true, action: input.action, targetId: input.targetId };
  }
}

export type { MealSlot, WeatherCondition };
