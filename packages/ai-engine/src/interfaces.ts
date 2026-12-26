/**
 * Architectural & runtime contracts for the Twiggy Genie X Hybrid AI Engine.
 */

import type { DishDto, RestaurantSummaryDto, Result } from '@twiggy/shared';
import type {
  GenieLanguage,
  GenieLanguagePreference,
  LanguageDetectionSource,
} from './language.js';

export type AiProviderName = 'gemini' | 'groq' | 'none';

export interface AiPricingRate {
  readonly inputPerMillionUsd: number;
  readonly outputPerMillionUsd: number;
}

export interface AiUsageMetrics {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly estimatedCostUsd: number | null;
}

export interface AiEngineConfig {
  readonly provider: AiProviderName;
  readonly model: string;
  readonly apiKey?: string;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly pricing?: AiPricingRate;
}

export interface AiGenerationRequest {
  readonly prompt: string;
  readonly systemInstruction?: string;
  readonly correlationId?: string;
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
}

export interface AiGenerationResponse {
  readonly content: string;
  readonly model: string;
  readonly provider: AiProviderName;
  readonly finishReason: string;
  readonly usage: AiUsageMetrics;
}

export interface AiProviderError {
  readonly code:
    | 'NOT_CONFIGURED'
    | 'TIMEOUT'
    | 'RATE_LIMITED'
    | 'PROVIDER_UNAVAILABLE'
    | 'INVALID_API_KEY'
    | 'UNSUPPORTED_PROVIDER'
    | 'BAD_RESPONSE';
  readonly message: string;
  readonly retryable: boolean;
}

export interface AiProvider {
  readonly name: AiProviderName;
  readonly model: string;
  generate(request: AiGenerationRequest): Promise<Result<AiGenerationResponse, AiProviderError>>;
}

export type GenieIntent =
  | 'SEARCH_RESTAURANTS'
  | 'SEARCH_DISHES'
  | 'GET_MENU'
  | 'GET_RECOMMENDATIONS'
  | 'ADD_TO_CART'
  | 'REMOVE_FROM_CART'
  | 'UPDATE_CART'
  | 'VIEW_CART'
  | 'CLEAR_CART'
  | 'PREVIEW_ORDER'
  | 'CONFIRM_ORDER'
  | 'TRACK_ORDER'
  | 'CANCEL_ORDER'
  | 'ANALYTICS_QUERY'
  | 'GENERAL_QUESTION'
  | 'CLARIFICATION_REQUIRED';

export type DietaryPref = 'veg' | 'vegan' | 'egg' | 'nonveg' | 'jain';

export interface GenieEntities {
  city?: string;
  cuisine?: string;
  dish?: string;
  restaurant?: string;
  restaurantId?: string;
  dishId?: string;
  cartItemId?: string;
  budget?: number;
  quantity?: number;
  dietaryPreference?: DietaryPref;
  allergens?: string[];
  spiceLevel?: number;
  maxDeliveryMinutes?: number;
  mealSlot?: 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'late_night';
  weather?: 'hot' | 'rainy' | 'cold';
  quickDelivery?: boolean;
  analyticsTopic?:
    | 'top_cuisine'
    | 'monthly_spend'
    | 'frequent_dishes'
    | 'favorite_restaurants'
    | 'food_preferences';
  orderId?: string;
  addressId?: string;
  confirmationId?: string;
  couponCode?: string;
  replaceCart?: boolean;
  cancelReason?: string;
}

export interface IntentClassification {
  readonly intent: GenieIntent;
  readonly confidence: number;
  readonly source: 'rules' | 'llm' | 'hybrid';
  readonly entities: GenieEntities;
  readonly needsClarification: boolean;
  readonly clarificationQuestion?: string;
  readonly promptInjectionDetected: boolean;
  readonly promptInjectionReason?: string;
  readonly language: GenieLanguage;
  readonly languageSource: LanguageDetectionSource;
  readonly isLanguageSwitch?: boolean;
}

export interface GeniePendingAction {
  readonly type:
    'ORDER_CONFIRMATION' | 'HIGH_VALUE_CONFIRMATION' | 'CART_REPLACEMENT' | 'CLARIFICATION';
  readonly confirmationId?: string;
  readonly expiresAt?: string;
  readonly totalPaise?: number;
  readonly dishId?: string;
  readonly quantity?: number;
  readonly message: string;
}

export interface GenieConversationContext {
  readonly currentRestaurantId?: string;
  readonly currentRestaurantName?: string;
  readonly lastDishIds?: readonly string[];
  readonly lastOrderId?: string;
  readonly pendingAction?: GeniePendingAction;
  readonly preferredLanguage?: GenieLanguage;
}

export interface GenieToolEvent {
  readonly tool: string;
  readonly status: 'started' | 'completed' | 'failed';
  readonly durationMs?: number;
  readonly errorCategory?: string;
  readonly summary?: string;
}

export interface GenieObservability {
  readonly requestId: string;
  readonly conversationId: string;
  readonly provider: AiProviderName;
  readonly model: string;
  readonly intent: GenieIntent;
  readonly language: GenieLanguage;
  readonly toolCalls: readonly string[];
  readonly totalLatencyMs: number;
  readonly usage: AiUsageMetrics;
  readonly fallbackUsed: boolean;
  readonly success: boolean;
}

export interface GenieStructuredOrderCard {
  readonly id: string;
  readonly orderNumber: string;
  readonly status: string;
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly restaurantCity: string;
  readonly totalPaise?: number;
  readonly estimatedDeliveryMinutes: number | null;
  readonly isSimulatedProgress?: boolean;
  readonly trackingDisclaimer?: string;
  readonly canCancel?: boolean;
}

export interface GenieStructuredRecommendationCard {
  readonly dish: DishDto;
  readonly explanation?: string;
  readonly disclaimer?: string;
}

export interface GenieStructuredData {
  readonly restaurants?: readonly RestaurantSummaryDto[];
  readonly dishes?: readonly DishDto[];
  readonly recommendations?: readonly GenieStructuredRecommendationCard[];
  readonly orders?: readonly GenieStructuredOrderCard[];
}

export interface GenieAgentResponse {
  readonly conversationId: string;
  readonly requestId: string;
  readonly intent: GenieIntent;
  readonly language: GenieLanguage;
  readonly languageSource: LanguageDetectionSource;
  readonly entities: GenieEntities;
  readonly reply: string;
  readonly requiresClarification: boolean;
  readonly pendingAction: GeniePendingAction | null;
  readonly context: GenieConversationContext;
  readonly toolEvents: readonly GenieToolEvent[];
  readonly observability: GenieObservability;
  readonly untrustedDataNotice?: string;
  readonly structuredData?: GenieStructuredData;
}

export type { GenieLanguage, GenieLanguagePreference, LanguageDetectionSource };

export type GenieStreamEvent =
  | {
      type: 'meta';
      conversationId: string;
      requestId: string;
    }
  | {
      type: 'intent';
      intent: GenieIntent;
      entities: GenieEntities;
      source: 'rules' | 'llm' | 'hybrid';
      language: GenieLanguage;
    }
  | {
      type: 'tool_start';
      tool: string;
    }
  | {
      type: 'tool_end';
      tool: string;
      status: 'completed' | 'failed';
      durationMs: number;
      errorCategory?: string;
    }
  | {
      type: 'delta';
      text: string;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    }
  | {
      type: 'done';
      response: GenieAgentResponse;
    };
