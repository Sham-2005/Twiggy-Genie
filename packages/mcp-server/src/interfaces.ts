/**
 * Architectural contracts for the Twiggy Genie X MCP Server.
 * Business logic is delegated strictly to injected backend services.
 */

import type {
  CartDto,
  CheckoutPreviewDto,
  DishDto,
  OrderDto,
  OrderTrackingDto,
  PaginatedResponse,
  RestaurantSummaryDto,
  Result,
  UserProfileDto,
  VegTypeDto,
} from '@twiggy/shared';

export type McpTransport = 'stdio' | 'sse' | 'streamable-http';

export interface McpServerConfig {
  readonly name: string;
  readonly version: string;
  readonly transport: McpTransport;
  readonly port?: number;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface McpToolContext {
  readonly requestId: string;
  readonly actorId?: string;
}

export interface McpToolHandler<TInput = unknown, TOutput = unknown> {
  readonly definition: McpToolDefinition;
  execute(input: TInput, context: McpToolContext): Promise<Result<TOutput>>;
}

export interface McpSessionUser {
  readonly userId: string;
  readonly role: string;
  readonly sessionId?: string;
}

export interface McpSearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  maxPriceBand?: number;
  minRating?: number;
  dietaryPreference?: 'veg' | 'vegan' | 'egg' | 'nonveg' | 'jain';
  availableOnly?: boolean;
  lat?: number;
  lng?: number;
  page: number;
  limit: number;
}

export interface McpGetMenuInput {
  restaurantId: string;
  category?: string;
  vegType?: VegTypeDto;
  jainFriendly?: boolean;
  excludeAllergens?: string[];
  availableOnly?: boolean;
  page: number;
  limit: number;
}

export interface McpAddToCartInput {
  dishId: string;
  quantity: number;
  notes?: string | null;
  replaceCart?: boolean;
}

export interface McpUpdateCartItemInput {
  itemId: string;
  quantity: number;
  notes?: string | null;
}

export interface McpPreviewOrderInput {
  addressId: string;
  couponCode?: string;
  paymentMethod: 'COD' | 'ONLINE_PLACEHOLDER';
}

export interface McpPlaceOrderInput {
  confirmationId: string;
  explicitConfirm: boolean;
  highValueConfirmed?: boolean;
  idempotencyKey?: string;
  notes?: string | null;
}

export interface McpRecommendationsInput {
  city?: string;
  maxPrice?: number;
  limit: number;
}

export interface TwiggyMcpServiceAdapter {
  searchRestaurants(
    input: McpSearchRestaurantsInput,
  ): Promise<PaginatedResponse<RestaurantSummaryDto>>;
  getMenu(input: McpGetMenuInput): Promise<PaginatedResponse<DishDto>>;
  addToCart(userId: string, input: McpAddToCartInput): Promise<CartDto>;
  viewCart(userId: string): Promise<CartDto>;
  updateCartItem(userId: string, input: McpUpdateCartItemInput): Promise<CartDto>;
  clearCart(userId: string): Promise<CartDto>;
  previewOrder(userId: string, input: McpPreviewOrderInput): Promise<CheckoutPreviewDto>;
  placeOrder(
    userId: string,
    input: McpPlaceOrderInput,
  ): Promise<{ order: OrderDto; idempotentReplay: boolean }>;
  trackOrder(userId: string, orderId: string): Promise<OrderTrackingDto>;
  cancelOrder(userId: string, orderId: string, reason: string): Promise<OrderDto>;
  getProfile(userId: string): Promise<UserProfileDto>;
  getOrderHistory(
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResponse<OrderDto>>;
  getRecommendations(
    userId: string,
    input: McpRecommendationsInput,
  ): Promise<{
    basis: Record<string, unknown>;
    items: DishDto[];
    disclaimer: string;
  }>;
}

export interface McpLogEntry {
  readonly event:
    'mcp_session_initialized' | 'mcp_session_closed' | 'mcp_tool_called' | 'mcp_auth_rejected';
  readonly timestamp: string;
  readonly sessionId?: string;
  readonly userRef?: string;
  readonly tool?: string;
  readonly durationMs?: number;
  readonly success?: boolean;
  readonly errorCategory?: string;
}

export interface McpLogger {
  log(entry: McpLogEntry): void;
}
