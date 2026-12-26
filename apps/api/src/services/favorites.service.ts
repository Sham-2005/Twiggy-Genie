import {
  HTTP_STATUS,
  type FavoriteDishItemDto,
  type FavoriteIdsDto,
  type FavoriteRestaurantItemDto,
  type FavoriteStatusDto,
  type PaginatedResponse,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  FavoritesListOptions,
  FavoritesRepository,
} from '../repositories/favorites-contracts.js';

function buildPagination(page: number, limit: number, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}

export class FavoritesService {
  constructor(
    private readonly repository: FavoritesRepository,
    private readonly onFavoritesChanged?: (userId: string) => void,
  ) {}

  async getFavoriteIds(userId: string): Promise<FavoriteIdsDto> {
    return this.repository.getFavoriteIds(userId);
  }

  async listFavoriteDishes(
    userId: string,
    options: FavoritesListOptions,
  ): Promise<PaginatedResponse<FavoriteDishItemDto>> {
    const { items, total } = await this.repository.listFavoriteDishes(userId, options);
    return {
      items,
      pagination: buildPagination(options.page, options.limit, total),
    };
  }

  async addFavoriteDish(
    userId: string,
    dishId: string,
  ): Promise<{ item: FavoriteDishItemDto; created: boolean }> {
    const exists = await this.repository.dishExists(dishId);
    if (!exists) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    const result = await this.repository.addFavoriteDish(userId, dishId);
    if (!result) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    this.onFavoritesChanged?.(userId);
    return result;
  }

  async removeFavoriteDish(
    userId: string,
    dishId: string,
  ): Promise<{ removed: boolean; dishId: string }> {
    const removed = await this.repository.removeFavoriteDish(userId, dishId);
    if (removed) {
      this.onFavoritesChanged?.(userId);
    }
    return { removed, dishId };
  }

  async getDishFavoriteStatus(userId: string, dishId: string): Promise<FavoriteStatusDto> {
    const isFavorite = await this.repository.isDishFavorite(userId, dishId);
    return { isFavorite, targetType: 'DISH', targetId: dishId };
  }

  async listFavoriteRestaurants(
    userId: string,
    options: FavoritesListOptions,
  ): Promise<PaginatedResponse<FavoriteRestaurantItemDto>> {
    const { items, total } = await this.repository.listFavoriteRestaurants(userId, options);
    return {
      items,
      pagination: buildPagination(options.page, options.limit, total),
    };
  }

  async addFavoriteRestaurant(
    userId: string,
    restaurantId: string,
  ): Promise<{ item: FavoriteRestaurantItemDto; created: boolean }> {
    const exists = await this.repository.restaurantExists(restaurantId);
    if (!exists) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    const result = await this.repository.addFavoriteRestaurant(userId, restaurantId);
    if (!result) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    this.onFavoritesChanged?.(userId);
    return result;
  }

  async removeFavoriteRestaurant(
    userId: string,
    restaurantId: string,
  ): Promise<{ removed: boolean; restaurantId: string }> {
    const removed = await this.repository.removeFavoriteRestaurant(userId, restaurantId);
    if (removed) {
      this.onFavoritesChanged?.(userId);
    }
    return { removed, restaurantId };
  }

  async getRestaurantFavoriteStatus(
    userId: string,
    restaurantId: string,
  ): Promise<FavoriteStatusDto> {
    const isFavorite = await this.repository.isRestaurantFavorite(userId, restaurantId);
    return { isFavorite, targetType: 'RESTAURANT', targetId: restaurantId };
  }
}
