import type {
  DishDto,
  FoodCategoryDto,
  PaginatedResponse,
  RestaurantDetailDto,
  RestaurantHourDto,
  RestaurantSummaryDto,
  VegTypeDto,
} from '@twiggy/shared';

export type RestaurantSortField = 'rating' | 'name' | 'priceBand' | 'distance';
export type DishSortField = 'price' | 'rating' | 'prepMinutes' | 'name';
export type SortOrder = 'asc' | 'desc';

export interface RestaurantQueryParams {
  q?: string;
  city?: string;
  cuisine?: string;
  minRating?: number;
  priceBand?: number;
  minPriceBand?: number;
  maxPriceBand?: number;
  availableOnly?: boolean;
  maxDeliveryMinutes?: number;
  vegOnly?: boolean;
  jainOnly?: boolean;
  lat?: number;
  lng?: number;
  maxDistanceKm?: number;
  page: number;
  limit: number;
  sortBy: RestaurantSortField;
  sortOrder: SortOrder;
  now?: Date;
}

export interface DishQueryParams {
  q?: string;
  restaurantId?: string;
  city?: string;
  cuisine?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  vegType?: VegTypeDto;
  jainFriendly?: boolean;
  maxSpiceLevel?: number;
  minSpiceLevel?: number;
  excludeAllergens?: string[];
  availableOnly?: boolean;
  page: number;
  limit: number;
  sortBy: DishSortField;
  sortOrder: SortOrder;
  now?: Date;
}

export interface CreateRestaurantInput {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHoursRaw: string;
  isOpen: boolean;
  priceBand: number;
  categoryId?: string | null;
  hours?: RestaurantHourDto[];
}

export interface UpdateRestaurantInput {
  name?: string;
  city?: string;
  cuisine?: string;
  description?: string;
  lat?: number;
  lng?: number;
  rating?: number;
  openHoursRaw?: string;
  isOpen?: boolean;
  priceBand?: number;
  categoryId?: string | null;
}

export interface CreateDishInput {
  id: string;
  restaurantId: string;
  categoryId?: string | null;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  vegType: VegTypeDto;
  jainFriendly: boolean;
  spiceLevel: number;
  price: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  allergenCodes?: string[];
  ingredients?: { name: string; isOptional?: boolean; isAllergenSource?: boolean }[];
}

export interface UpdateDishInput {
  categoryId?: string | null;
  name?: string;
  description?: string | null;
  imageUrl?: string | null;
  vegType?: VegTypeDto;
  jainFriendly?: boolean;
  spiceLevel?: number;
  price?: number;
  prepMinutes?: number;
  rating?: number;
  isAvailable?: boolean;
}

export interface CreateCategoryInput {
  slug: string;
  name: string;
  description?: string | null;
}

export interface UpdateCategoryInput {
  slug?: string;
  name?: string;
  description?: string | null;
}

export interface CommerceRepository {
  listRestaurants(params: RestaurantQueryParams): Promise<PaginatedResponse<RestaurantSummaryDto>>;
  getRestaurantById(
    restaurantId: string,
    coords?: { lat: number; lng: number },
    now?: Date,
  ): Promise<RestaurantDetailDto | null>;
  getRestaurantHours(restaurantId: string): Promise<{
    isOpen: boolean;
    hours: RestaurantHourDto[];
  } | null>;
  listDishes(params: DishQueryParams): Promise<PaginatedResponse<DishDto>>;
  getDishById(dishId: string, now?: Date): Promise<DishDto | null>;
  getDishAvailabilityContext(dishId: string): Promise<{
    dishId: string;
    restaurantId: string;
    dishAvailable: boolean;
    restaurantIsOpenFlag: boolean;
    hours: RestaurantHourDto[];
  } | null>;
  listCategories(): Promise<FoodCategoryDto[]>;
}

export interface AdminCommerceRepository {
  createRestaurant(input: CreateRestaurantInput): Promise<RestaurantDetailDto>;
  updateRestaurant(
    restaurantId: string,
    input: UpdateRestaurantInput,
  ): Promise<RestaurantDetailDto | null>;
  updateRestaurantAvailability(
    restaurantId: string,
    isOpen: boolean,
    hours?: RestaurantHourDto[],
  ): Promise<RestaurantDetailDto | null>;
  createDish(input: CreateDishInput): Promise<DishDto>;
  updateDish(dishId: string, input: UpdateDishInput): Promise<DishDto | null>;
  createCategory(input: CreateCategoryInput): Promise<FoodCategoryDto>;
  updateCategory(categoryId: string, input: UpdateCategoryInput): Promise<FoodCategoryDto | null>;
  deleteCategory(categoryId: string): Promise<boolean>;
}
