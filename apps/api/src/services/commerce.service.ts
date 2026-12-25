import {
  HTTP_STATUS,
  type AppliedSearchFilters,
  type DishAvailabilityDto,
  type DishDto,
  type FoodCategoryDto,
  type PaginatedResponse,
  type RestaurantAvailabilityDto,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
  type UnifiedSearchResultDto,
  type VegTypeDto,
} from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import { parseSearchQuery } from '../commerce/search-parser.js';
import { HttpError } from '../middleware/error-handler.js';
import type {
  CommerceRepository,
  DishQueryParams,
  RestaurantQueryParams,
} from '../repositories/commerce-contracts.js';

export interface UnifiedSearchParams {
  q?: string;
  city?: string;
  cuisine?: string;
  vegType?: VegTypeDto;
  jainFriendly?: boolean;
  minRating?: number;
  minPrice?: number;
  maxPrice?: number;
  excludeAllergens?: string[];
  availableOnly?: boolean;
  lat?: number;
  lng?: number;
  page: number;
  limit: number;
}

export class CommerceService {
  constructor(private readonly commerceRepo: CommerceRepository) {}

  listRestaurants(params: RestaurantQueryParams): Promise<PaginatedResponse<RestaurantSummaryDto>> {
    return this.commerceRepo.listRestaurants(params);
  }

  listNearbyRestaurants(
    params: RestaurantQueryParams & { lat: number; lng: number },
  ): Promise<PaginatedResponse<RestaurantSummaryDto>> {
    return this.commerceRepo.listRestaurants({
      ...params,
      sortBy: 'distance',
      sortOrder: 'asc',
    });
  }

  async getRestaurantById(
    restaurantId: string,
    coords?: { lat: number; lng: number },
  ): Promise<RestaurantDetailDto> {
    const restaurant = await this.commerceRepo.getRestaurantById(restaurantId, coords);
    if (!restaurant) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    return restaurant;
  }

  async getRestaurantMenu(
    restaurantId: string,
    params: Omit<DishQueryParams, 'restaurantId'>,
  ): Promise<PaginatedResponse<DishDto>> {
    const exists = await this.commerceRepo.getRestaurantHours(restaurantId);
    if (!exists) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    return this.commerceRepo.listDishes({ ...params, restaurantId });
  }

  async getRestaurantAvailability(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<RestaurantAvailabilityDto> {
    const row = await this.commerceRepo.getRestaurantHours(restaurantId);
    if (!row) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    return evaluateRestaurantAvailability(restaurantId, row.isOpen, row.hours, now);
  }

  listDishes(params: DishQueryParams): Promise<PaginatedResponse<DishDto>> {
    return this.commerceRepo.listDishes(params);
  }

  async getDishById(dishId: string): Promise<DishDto> {
    const dish = await this.commerceRepo.getDishById(dishId);
    if (!dish) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    return dish;
  }

  async getDishAvailability(dishId: string, now: Date = new Date()): Promise<DishAvailabilityDto> {
    const ctx = await this.commerceRepo.getDishAvailabilityContext(dishId);
    if (!ctx) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }

    const restAvailability = evaluateRestaurantAvailability(
      ctx.restaurantId,
      ctx.restaurantIsOpenFlag,
      ctx.hours,
      now,
    );

    const isOrderable = ctx.dishAvailable && restAvailability.isOpen;
    const reason = !ctx.dishAvailable ? 'DISH_UNAVAILABLE' : restAvailability.reason;

    return {
      dishId: ctx.dishId,
      restaurantId: ctx.restaurantId,
      dishAvailable: ctx.dishAvailable,
      restaurantOpen: restAvailability.isOpen,
      isOrderable,
      reason,
      checkedAt: now.toISOString(),
    };
  }

  listCategories(): Promise<FoodCategoryDto[]> {
    return this.commerceRepo.listCategories();
  }

  async search(params: UnifiedSearchParams): Promise<UnifiedSearchResultDto> {
    const parsed = parseSearchQuery(params.q);

    // Explicit query params always take precedence over parsed NL hints.
    const excludeAllergens = [
      ...new Set([...parsed.excludeAllergens, ...(params.excludeAllergens ?? [])]),
    ].sort();

    const appliedFilters: AppliedSearchFilters = {
      query: parsed.query,
      city: params.city ?? parsed.city,
      cuisine: params.cuisine ?? parsed.cuisine,
      vegType: params.vegType ?? parsed.vegType,
      jainFriendly: params.jainFriendly ?? parsed.jainFriendly,
      minRating: params.minRating ?? parsed.minRating,
      minPrice: params.minPrice ?? parsed.minPrice,
      maxPrice: params.maxPrice ?? parsed.maxPrice,
      excludeAllergens,
      availableOnly: params.availableOnly ?? parsed.availableOnly,
      keywords: parsed.keywords,
    };

    const keywordQuery =
      appliedFilters.keywords.length > 0 ? appliedFilters.keywords.join(' ') : undefined;

    const restQuery: RestaurantQueryParams = {
      page: params.page,
      limit: params.limit,
      sortBy: params.lat !== undefined && params.lng !== undefined ? 'distance' : 'rating',
      sortOrder: params.lat !== undefined && params.lng !== undefined ? 'asc' : 'desc',
      availableOnly: appliedFilters.availableOnly,
    };
    if (appliedFilters.city) restQuery.city = appliedFilters.city;
    if (appliedFilters.cuisine) restQuery.cuisine = appliedFilters.cuisine;
    if (appliedFilters.minRating !== null) restQuery.minRating = appliedFilters.minRating;
    if (appliedFilters.vegType === 'VEG') restQuery.vegOnly = true;
    if (appliedFilters.jainFriendly === true) restQuery.jainOnly = true;
    if (keywordQuery) restQuery.q = keywordQuery;
    if (params.lat !== undefined && params.lng !== undefined) {
      restQuery.lat = params.lat;
      restQuery.lng = params.lng;
    }

    const dishQuery: DishQueryParams = {
      page: params.page,
      limit: params.limit,
      sortBy: appliedFilters.maxPrice !== null ? 'price' : 'rating',
      sortOrder: appliedFilters.maxPrice !== null ? 'asc' : 'desc',
      availableOnly: appliedFilters.availableOnly,
    };
    if (appliedFilters.city) dishQuery.city = appliedFilters.city;
    if (appliedFilters.cuisine) dishQuery.cuisine = appliedFilters.cuisine;
    if (appliedFilters.vegType) dishQuery.vegType = appliedFilters.vegType;
    if (appliedFilters.jainFriendly !== null) dishQuery.jainFriendly = appliedFilters.jainFriendly;
    if (appliedFilters.minRating !== null) dishQuery.minRating = appliedFilters.minRating;
    if (appliedFilters.minPrice !== null) dishQuery.minPrice = appliedFilters.minPrice;
    if (appliedFilters.maxPrice !== null) dishQuery.maxPrice = appliedFilters.maxPrice;
    if (excludeAllergens.length > 0) dishQuery.excludeAllergens = excludeAllergens;
    if (keywordQuery) dishQuery.q = keywordQuery;

    const [restaurants, dishes] = await Promise.all([
      this.commerceRepo.listRestaurants(restQuery),
      this.commerceRepo.listDishes(dishQuery),
    ]);

    return { appliedFilters, restaurants, dishes };
  }
}
