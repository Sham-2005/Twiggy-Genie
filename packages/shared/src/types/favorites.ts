import type { DishDto, RestaurantSummaryDto } from './commerce.js';

export interface FavoriteDishItemDto {
  id: string;
  dishId: string;
  createdAt: string;
  dish: DishDto;
}

export interface FavoriteRestaurantItemDto {
  id: string;
  restaurantId: string;
  createdAt: string;
  restaurant: RestaurantSummaryDto;
}

export interface FavoriteIdsDto {
  dishIds: string[];
  restaurantIds: string[];
}

export interface FavoriteStatusDto {
  isFavorite: boolean;
  targetType: 'DISH' | 'RESTAURANT';
  targetId: string;
}
