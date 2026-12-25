export type VegTypeDto = 'VEG' | 'EGG' | 'NONVEG';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface FoodCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  restaurantCount: number;
  dishCount: number;
}

export interface RestaurantHourDto {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  closesNextDay: boolean;
  isClosed: boolean;
}

export type AvailabilityReason =
  | 'OPEN'
  | 'TEMPORARILY_CLOSED'
  | 'OUTSIDE_OPERATING_HOURS'
  | 'CLOSED_TODAY'
  | 'NO_HOURS_CONFIGURED'
  | 'DISH_UNAVAILABLE';

export interface RestaurantAvailabilityDto {
  restaurantId: string;
  isOpen: boolean;
  isOrderable: boolean;
  isTemporarilyClosed: boolean;
  reason: AvailabilityReason;
  timezone: string;
  checkedAt: string;
  activeSchedule: RestaurantHourDto | null;
}

export interface DeliveryEstimateDto {
  distanceKm: number;
  travelMinutes: number;
  prepMinutes: number;
  estimatedDeliveryMinutes: number;
  method: 'haversine-approximation';
  disclaimer: string;
}

export interface RestaurantSummaryDto {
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
  isCurrentlyOpen: boolean;
  priceBand: number;
  categoryId: string | null;
  avgPrepMinutes: number | null;
  deliveryEstimate: DeliveryEstimateDto | null;
}

export interface RestaurantDetailDto extends RestaurantSummaryDto {
  hours: RestaurantHourDto[];
  availability: RestaurantAvailabilityDto;
  dishCount: number;
}

export interface DishIngredientDto {
  name: string;
  isOptional: boolean;
  isAllergenSource: boolean;
}

export interface DishAllergenDto {
  code: string;
  label: string;
}

export interface DishDto {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  restaurantCuisine: string;
  categoryId: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  currency: 'INR';
  vegType: VegTypeDto;
  jainFriendly: boolean;
  spiceLevel: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  isOrderable: boolean;
  ingredients: DishIngredientDto[];
  allergens: DishAllergenDto[];
  allergenDataSource: 'catalog-record' | 'missing';
  allergenDisclaimer: string;
}

export interface DishAvailabilityDto {
  dishId: string;
  restaurantId: string;
  dishAvailable: boolean;
  restaurantOpen: boolean;
  isOrderable: boolean;
  reason: AvailabilityReason;
  checkedAt: string;
}

export interface AppliedSearchFilters {
  query: string | null;
  city: string | null;
  cuisine: string | null;
  vegType: VegTypeDto | null;
  jainFriendly: boolean | null;
  minRating: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  excludeAllergens: string[];
  availableOnly: boolean;
  keywords: string[];
}

export interface UnifiedSearchResultDto {
  appliedFilters: AppliedSearchFilters;
  restaurants: PaginatedResponse<RestaurantSummaryDto>;
  dishes: PaginatedResponse<DishDto>;
}
