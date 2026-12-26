export type AnalyticsRangePreset = 'week' | 'month' | 'year' | 'all';

export type PreferenceConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface AnalyticsDateRangeDto {
  preset: AnalyticsRangePreset;
  from: string | null;
  to: string | null;
  timezone: string;
}

export interface AnalyticsNamedCountDto {
  id: string;
  label: string;
  count: number;
  sharePercent: number;
}

export interface AnalyticsSpendingBucketDto {
  id: string;
  label: string;
  orderCount: number;
  totalPaise: number;
  sharePercent: number;
}

export interface AnalyticsTimeBucketDto {
  key: string;
  label: string;
  completedOrders: number;
  cancelledOrders: number;
  totalPaise: number;
}

export interface AnalyticsOverviewDto {
  range: AnalyticsDateRangeDto;
  completedOrders: number;
  cancelledOrders: number;
  totalOrdersConsidered: number;
  totalSpendingPaise: number;
  averageOrderValuePaise: number;
  orderingFrequencyPerWeek: number | null;
  mostOrderedCuisine: AnalyticsNamedCountDto | null;
  mostOrderedDish: AnalyticsNamedCountDto | null;
  favoriteRestaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    source: 'EXPLICIT_FAVORITE' | 'MOST_ORDERED';
    orderCount: number;
  } | null;
  hasSufficientData: boolean;
  emptyStateMessage: string | null;
  currency: 'INR';
  generatedAt: string;
}

export interface AnalyticsOrdersDto {
  range: AnalyticsDateRangeDto;
  completedOrders: number;
  cancelledOrders: number;
  weeklyTrends: AnalyticsTimeBucketDto[];
  monthlyTrends: AnalyticsTimeBucketDto[];
  yearlyTrends: AnalyticsTimeBucketDto[];
  byDayOfWeek: AnalyticsTimeBucketDto[];
  byTimeOfDay: AnalyticsTimeBucketDto[];
  cuisineDistribution: AnalyticsNamedCountDto[];
  restaurantDistribution: AnalyticsNamedCountDto[];
}

export interface AnalyticsSpendingDto {
  range: AnalyticsDateRangeDto;
  completedOrders: number;
  cancelledOrders: number;
  cancelledOrdersExcludedNotice: string;
  totalSpendingPaise: number;
  averageOrderValuePaise: number;
  highestSpendingMonth: {
    key: string;
    label: string;
    totalPaise: number;
    orderCount: number;
  } | null;
  monthlyTrends: AnalyticsTimeBucketDto[];
  byCuisine: AnalyticsSpendingBucketDto[];
  byRestaurant: AnalyticsSpendingBucketDto[];
  currency: 'INR';
}

export interface AnalyticsCuisinesDto {
  range: AnalyticsDateRangeDto;
  totalDishUnits: number;
  distribution: {
    cuisine: string;
    orderCount: number;
    dishUnits: number;
    totalPaise: number;
    sharePercent: number;
  }[];
  categories: AnalyticsNamedCountDto[];
}

export interface AnalyticsPreferencesDto {
  range: AnalyticsDateRangeDto;
  explicit: {
    dietaryPreferences: { code: string; label: string }[];
    allergies: { code: string; label: string; severity: string }[];
    cuisinePreferences: string[];
    spicePreference: number | null;
    budgetMin: number | null;
    budgetMax: number | null;
    favoriteDishes: { id: string; name: string; restaurantName: string; isAvailable: boolean }[];
    favoriteRestaurants: { id: string; name: string; cuisine: string; city: string }[];
  };
  behavioral: {
    topCuisines: AnalyticsNamedCountDto[];
    topDishes: AnalyticsNamedCountDto[];
    topRestaurants: AnalyticsNamedCountDto[];
    repeatedDishes: { dishId: string; dishName: string; orderCount: number; totalUnits: number }[];
    likedDishes: { dishId: string; dishName: string | null }[];
    dislikedDishes: { dishId: string; dishName: string | null }[];
    categories: AnalyticsNamedCountDto[];
    note: string;
  };
  dietaryOverview: {
    savedDietaryCodes: string[];
    savedAllergyCodes: string[];
    orderedDishDistribution: {
      vegType: 'VEG' | 'EGG' | 'NONVEG';
      units: number;
      sharePercent: number;
    }[];
    jainFriendlyUnits: number;
    totalUnitsWithMetadata: number;
    mismatches: {
      dishId: string;
      dishName: string;
      orderCount: number;
      observation: string;
    }[];
    disclaimer: string;
  };
}

export interface PersonalInsightDto {
  id: string;
  category: 'CUISINE' | 'SPENDING' | 'TIMING' | 'LOYALTY' | 'PREFERENCE';
  text: string;
  basis: string;
}

export interface AnalyticsInsightsDto {
  range: AnalyticsDateRangeDto;
  insights: PersonalInsightDto[];
  hasSufficientData: boolean;
  disclaimer: string;
}

export interface PersonalizationProfileDto {
  confidence: {
    overall: PreferenceConfidenceLevel;
    completedOrders: number;
    explicitFavorites: number;
    feedbackEvents: number;
    explanation: string;
  };
  explicitPreferences: {
    dietaryCodes: string[];
    allergyCodes: string[];
    cuisinePreferences: string[];
    spicePreference: number | null;
    budgetMin: number | null;
    budgetMax: number | null;
    preferredCity: string | null;
  };
  inferredPreferences: {
    topCuisines: {
      cuisine: string;
      score: number;
      recencyWeightedUnits: number;
      confidence: PreferenceConfidenceLevel;
    }[];
    inferredSpiceLevel: number | null;
    favoriteDishCount: number;
    favoriteRestaurantCount: number;
    positiveFeedbackCount: number;
    negativeFeedbackCount: number;
    personalizationStrength: number;
    recencyHalfLifeDays: number;
  };
  safetyGuarantee: string;
}

export interface PersonalizationExplanationsDto {
  scoringModel: {
    formula: string;
    hardFilters: string[];
    weights: Record<string, number>;
    recencyDecayDescription: string;
  };
  recommendations: {
    dishId: string;
    dishName: string;
    restaurantName: string;
    score: number;
    explanations: string[];
    confidence: PreferenceConfidenceLevel;
  }[];
  safetyDisclaimer: string;
}
