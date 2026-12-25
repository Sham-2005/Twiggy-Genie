import {
  API_BASE_PATH,
  type AddressDto,
  type AllergySeverity,
  type ApiResponse,
  type AuthResponse,
  type AuthUserSummary,
  type CartDto,
  type CheckoutPreviewDto,
  type DishAvailabilityDto,
  type DishDto,
  type FoodCategoryDto,
  type HealthCheckResponse,
  type OrderDto,
  type OrderTrackingDto,
  type PaginatedResponse,
  type PreferenceOptionDto,
  type RestaurantAvailabilityDto,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
  type UnifiedSearchResultDto,
  type UserProfileDto,
} from '@twiggy/shared';

const configuredBaseUrl: unknown = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL =
  typeof configuredBaseUrl === 'string' && configuredBaseUrl.length > 0
    ? configuredBaseUrl.replace(/\/+$/, '')
    : API_BASE_PATH;

const DEFAULT_TIMEOUT_MS = 15_000;

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface TokenProvider {
  getAccessToken(): string | null;
  onTokensRefreshed(auth: AuthResponse): void;
  onAuthFailure(): void;
}

let tokenProvider: TokenProvider | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function configureApiAuth(provider: TokenProvider | null): void {
  tokenProvider = provider;
}

function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  skipAuth?: boolean;
  skipRefresh?: boolean;
}

async function performRefresh(): Promise<string | null> {
  if (!tokenProvider) return null;
  inflightRefresh ??= (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        // Refresh token travels strictly via HttpOnly cookie set by the backend.
        credentials: 'include',
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        tokenProvider.onAuthFailure();
        return null;
      }
      const payload = (await response.json()) as ApiResponse<AuthResponse>;
      if (!payload.success || !payload.data) {
        tokenProvider.onAuthFailure();
        return null;
      }
      tokenProvider.onTokensRefreshed(payload.data);
      return payload.data.tokens.accessToken;
    } catch {
      tokenProvider.onAuthFailure();
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

// Single-flight refresh helper shared by session restoration and 401 retries
// so concurrent calls never trigger refresh-token reuse revocation.
let inflightSessionRestore: Promise<AuthResponse | null> | null = null;

async function refreshSessionOnce(): Promise<AuthResponse | null> {
  inflightSessionRestore ??= (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        return null;
      }
      const payload = (await response.json()) as ApiResponse<AuthResponse>;
      if (!payload.success || !payload.data) {
        return null;
      }
      return payload.data;
    } catch {
      return null;
    } finally {
      inflightSessionRestore = null;
    }
  })();
  return inflightSessionRestore;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.signal?.aborted) {
    throw new ApiClientError(408, 'REQUEST_CANCELLED', 'Request was cancelled.');
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };
  if (options.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };

  if (!options.skipAuth) {
    const token = tokenProvider?.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      credentials: 'include',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });

    if (
      response.status === 401 &&
      !options.skipAuth &&
      !options.skipRefresh &&
      tokenProvider &&
      !path.startsWith('/auth/refresh') &&
      !path.startsWith('/auth/login')
    ) {
      const nextToken = await performRefresh();
      if (nextToken) {
        return await apiRequest<T>(path, { ...options, skipRefresh: true });
      }
    }

    const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
    if (!isJson) {
      if (!response.ok) {
        throw new ApiClientError(
          response.status,
          'HTTP_ERROR',
          `Request failed with HTTP ${response.status}`,
        );
      }
      return undefined as T;
    }

    const payload = (await response.json()) as ApiResponse<T>;
    if (!response.ok || !payload.success) {
      throw new ApiClientError(
        response.status,
        payload.error?.code ?? 'REQUEST_FAILED',
        payload.error?.message ?? `Request failed with HTTP ${response.status}`,
        payload.error?.details,
      );
    }

    return payload.data as T;
  } catch (error) {
    if (error instanceof ApiClientError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiClientError(
        408,
        options.signal?.aborted ? 'REQUEST_CANCELLED' : 'REQUEST_TIMEOUT',
        options.signal?.aborted ? 'Request was cancelled.' : 'Request timed out. Please try again.',
      );
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      error instanceof Error ? error.message : 'Network error occurred.',
    );
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

// Preserved Phase 1 health helper
export async function fetchApiHealth(
  signal?: AbortSignal,
): Promise<ApiResponse<HealthCheckResponse>> {
  const data = await apiRequest<HealthCheckResponse>('/health', {
    skipAuth: true,
    ...(signal ? { signal } : {}),
  });
  return { success: true, data, timestamp: new Date().toISOString() };
}

// Typed endpoint wrappers aligned with Phases 2–7 backend routes
export const authApi = {
  register: (input: { email: string; password: string; fullName: string }) =>
    apiRequest<AuthResponse>('/auth/register', { method: 'POST', body: input, skipAuth: true }),
  login: (input: { email: string; password: string }) =>
    apiRequest<AuthResponse>('/auth/login', { method: 'POST', body: input, skipAuth: true }),
  refresh: () =>
    apiRequest<AuthResponse>('/auth/refresh', {
      method: 'POST',
      body: {},
      skipAuth: true,
      skipRefresh: true,
    }),
  restoreSession: refreshSessionOnce,
  logout: () =>
    apiRequest<{ loggedOut: true }>('/auth/logout', {
      method: 'POST',
      body: {},
      skipRefresh: true,
    }),
  me: (signal?: AbortSignal) => apiRequest<AuthUserSummary>('/auth/me', signal ? { signal } : {}),
};

export interface UpdateProfilePayload {
  fullName?: string;
  phone?: string | null;
  preferredCity?: string | null;
  cuisinePreferences?: string[];
  spicePreference?: number | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  defaultAddressId?: string | null;
}

export interface CreateAddressPayload {
  label: string;
  line1: string;
  line2?: string | null;
  landmark?: string | null;
  city: string;
  state?: string | null;
  postalCode?: string | null;
  country?: string;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
}

export const usersApi = {
  getProfile: (signal?: AbortSignal) =>
    apiRequest<UserProfileDto>('/users/me/profile', signal ? { signal } : {}),
  updateProfile: (input: UpdateProfilePayload) =>
    apiRequest<UserProfileDto>('/users/me/profile', { method: 'PATCH', body: input }),
  replaceDietaryPreferences: (codes: string[]) =>
    apiRequest<UserProfileDto>('/users/me/dietary-preferences', {
      method: 'PUT',
      body: { codes },
    }),
  replaceAllergies: (items: { code: string; severity: AllergySeverity }[]) =>
    apiRequest<UserProfileDto>('/users/me/allergies', {
      method: 'PUT',
      body: { items },
    }),
  getAddresses: (signal?: AbortSignal) =>
    apiRequest<AddressDto[]>('/users/me/addresses', signal ? { signal } : {}),
  createAddress: (input: CreateAddressPayload) =>
    apiRequest<AddressDto>('/users/me/addresses', { method: 'POST', body: input }),
  updateAddress: (addressId: string, input: Partial<CreateAddressPayload>) =>
    apiRequest<AddressDto>(`/users/me/addresses/${encodeURIComponent(addressId)}`, {
      method: 'PATCH',
      body: input,
    }),
  deleteAddress: (addressId: string) =>
    apiRequest<{ deleted: true }>(`/users/me/addresses/${encodeURIComponent(addressId)}`, {
      method: 'DELETE',
    }),
  getPreferenceOptions: (signal?: AbortSignal) =>
    apiRequest<{
      dietaryPreferences: PreferenceOptionDto[];
      allergies: PreferenceOptionDto[];
    }>('/preferences/options', { skipAuth: true, ...(signal ? { signal } : {}) }),
};

export const commerceApi = {
  listRestaurants: (
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<PaginatedResponse<RestaurantSummaryDto>>(
      `/restaurants${buildQuery(params)}`,
      signal ? { signal } : {},
    ),
  listNearbyRestaurants: (
    params: { lat: number; lng: number } & Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<PaginatedResponse<RestaurantSummaryDto>>(
      `/restaurants/nearby${buildQuery(params)}`,
      signal ? { signal } : {},
    ),
  getRestaurant: (
    restaurantId: string,
    coordsOrSignal?: { lat: number; lng: number } | AbortSignal,
    maybeSignal?: AbortSignal,
  ) => {
    const isSignal = coordsOrSignal instanceof AbortSignal;
    const coords = !isSignal ? coordsOrSignal : undefined;
    const signal = isSignal ? coordsOrSignal : maybeSignal;
    return apiRequest<RestaurantDetailDto>(
      `/restaurants/${encodeURIComponent(restaurantId)}${buildQuery(coords ? { lat: coords.lat, lng: coords.lng } : undefined)}`,
      signal ? { signal } : {},
    );
  },
  getRestaurantMenu: (
    restaurantId: string,
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<PaginatedResponse<DishDto>>(
      `/restaurants/${encodeURIComponent(restaurantId)}/menu${buildQuery(params)}`,
      signal ? { signal } : {},
    ),
  getRestaurantAvailability: (restaurantId: string, signal?: AbortSignal) =>
    apiRequest<RestaurantAvailabilityDto>(
      `/restaurants/${encodeURIComponent(restaurantId)}/availability`,
      signal ? { signal } : {},
    ),
  listDishes: (
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<PaginatedResponse<DishDto>>(
      `/dishes${buildQuery(params)}`,
      signal ? { signal } : {},
    ),
  getDish: (dishId: string, signal?: AbortSignal) =>
    apiRequest<DishDto>(`/dishes/${encodeURIComponent(dishId)}`, signal ? { signal } : {}),
  getDishAvailability: (dishId: string, signal?: AbortSignal) =>
    apiRequest<DishAvailabilityDto>(
      `/dishes/${encodeURIComponent(dishId)}/availability`,
      signal ? { signal } : {},
    ),
  listCategories: (signal?: AbortSignal) =>
    apiRequest<FoodCategoryDto[]>('/categories', signal ? { signal } : {}),
  search: (params: Record<string, string | number | boolean | undefined>, signal?: AbortSignal) =>
    apiRequest<UnifiedSearchResultDto>(`/search${buildQuery(params)}`, signal ? { signal } : {}),
};

export const cartApi = {
  getCart: (signal?: AbortSignal) => apiRequest<CartDto>('/cart', signal ? { signal } : {}),
  addItem: (input: { dishId: string; quantity: number; notes?: string; replaceCart?: boolean }) =>
    apiRequest<CartDto>('/cart/items', { method: 'POST', body: input }),
  updateItem: (itemId: string, input: { quantity: number; notes?: string }) =>
    apiRequest<CartDto>(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: input,
    }),
  removeItem: (itemId: string) =>
    apiRequest<CartDto>(`/cart/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),
  clearCart: () => apiRequest<CartDto>('/cart', { method: 'DELETE' }),
};

export const ordersApi = {
  previewCheckout: (input: {
    addressId: string;
    couponCode?: string;
    paymentMethod?: 'COD' | 'ONLINE_PLACEHOLDER';
  }) => apiRequest<CheckoutPreviewDto>('/checkout/preview', { method: 'POST', body: input }),
  confirmHighValue: (confirmationId: string) =>
    apiRequest<{ confirmationId: string; highValueConfirmed: true; expiresAt: string }>(
      '/checkout/confirm',
      { method: 'POST', body: { confirmationId } },
    ),
  placeOrder: (input: {
    confirmationId: string;
    explicitConfirm: boolean;
    highValueConfirmed?: boolean;
    idempotencyKey?: string;
    notes?: string;
  }) => apiRequest<OrderDto>('/orders', { method: 'POST', body: input }),
  listOrders: (page = 1, limit = 20, signal?: AbortSignal) =>
    apiRequest<PaginatedResponse<OrderDto>>(
      `/orders${buildQuery({ page, limit })}`,
      signal ? { signal } : {},
    ),
  getOrder: (orderId: string, signal?: AbortSignal) =>
    apiRequest<OrderDto>(`/orders/${encodeURIComponent(orderId)}`, signal ? { signal } : {}),
  trackOrder: (orderId: string, signal?: AbortSignal) =>
    apiRequest<OrderTrackingDto>(
      `/orders/${encodeURIComponent(orderId)}/track`,
      signal ? { signal } : {},
    ),
  cancelOrder: (orderId: string, reason: string) =>
    apiRequest<OrderDto>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: { reason },
    }),
};

export interface RankedDishRecommendationDto {
  dish: DishDto;
  score: number;
  explanations: string[];
  safetyDisclaimer: string;
}

export interface RankedRestaurantRecommendationDto {
  restaurant: RestaurantSummaryDto;
  score: number;
  explanations: string[];
  safetyDisclaimer: string;
}

export interface CombinedRecommendationsDto {
  context: {
    mealSlot: 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'any';
    city: string | null;
    cuisine: string | null;
    maxBudget: number | null;
    maxDeliveryMinutes: number | null;
    weather: 'hot' | 'rainy' | 'cold' | 'clear' | null;
    dietaryCodes: string[];
    excludedAllergens: string[];
  };
  dishes: RankedDishRecommendationDto[];
  restaurants: RankedRestaurantRecommendationDto[];
  safetyDisclaimer: string;
  untrustedDataNotice: string;
}

export type RecommendationFeedbackActionDto =
  'LIKE' | 'DISLIKE' | 'FAVOURITE' | 'UNFAVOURITE' | 'DISMISS' | 'RESET';

export const recommendationsApi = {
  getCombined: (
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<CombinedRecommendationsDto>(
      `/recommendations${buildQuery(params)}`,
      signal ? { signal } : {},
    ),
  getDishes: (
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<{
      context: CombinedRecommendationsDto['context'];
      items: RankedDishRecommendationDto[];
      safetyDisclaimer: string;
      untrustedDataNotice: string;
    }>(`/recommendations/dishes${buildQuery(params)}`, signal ? { signal } : {}),
  getRestaurants: (
    params?: Record<string, string | number | boolean | undefined>,
    signal?: AbortSignal,
  ) =>
    apiRequest<{
      context: CombinedRecommendationsDto['context'];
      items: RankedRestaurantRecommendationDto[];
      safetyDisclaimer: string;
      untrustedDataNotice: string;
    }>(`/recommendations/restaurants${buildQuery(params)}`, signal ? { signal } : {}),
  getTrending: (city?: string, limit = 10, signal?: AbortSignal) =>
    apiRequest<{ items: DishDto[]; basis: string; safetyDisclaimer: string }>(
      `/recommendations/trending${buildQuery({ city, limit })}`,
      signal ? { signal } : {},
    ),
  sendFeedback: (input: {
    targetType: 'DISH' | 'RESTAURANT' | 'PREFERENCES';
    targetId: string;
    action: RecommendationFeedbackActionDto;
  }) =>
    apiRequest<{ recorded: true; action: RecommendationFeedbackActionDto; targetId: string }>(
      '/recommendations/feedback',
      { method: 'POST', body: input },
    ),
};

export interface ConversationSummaryDto {
  id: string;
  title: string | null;
  isActive: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessageDto {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL';
  content: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ConversationDetailDto {
  id: string;
  title: string | null;
  isActive: boolean;
  messages: ConversationMessageDto[];
  createdAt: string;
  updatedAt: string;
}

export interface GenieToolEventDto {
  tool: string;
  status: 'started' | 'completed' | 'failed';
  durationMs?: number | undefined;
  errorCategory?: string | undefined;
  summary?: string | undefined;
}

export interface GeniePendingActionDto {
  type: 'ORDER_CONFIRMATION' | 'HIGH_VALUE_CONFIRMATION' | 'CART_REPLACEMENT' | 'CLARIFICATION';
  confirmationId?: string;
  expiresAt?: string;
  totalPaise?: number;
  dishId?: string;
  quantity?: number;
  message: string;
}

export interface GenieStructuredOrderCardDto {
  id: string;
  orderNumber: string;
  status: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  totalPaise?: number;
  estimatedDeliveryMinutes: number | null;
  isSimulatedProgress?: boolean;
  trackingDisclaimer?: string;
  canCancel?: boolean;
}

export interface GenieStructuredRecommendationCardDto {
  dish: DishDto;
  explanation?: string;
  disclaimer?: string;
}

export interface GenieStructuredDataDto {
  restaurants?: RestaurantSummaryDto[];
  dishes?: DishDto[];
  recommendations?: GenieStructuredRecommendationCardDto[];
  orders?: GenieStructuredOrderCardDto[];
}

export interface GenieAgentResponseDto {
  conversationId: string;
  requestId: string;
  intent: string;
  reply: string;
  requiresClarification: boolean;
  pendingAction: GeniePendingActionDto | null;
  toolEvents: GenieToolEventDto[];
  untrustedDataNotice?: string;
  structuredData?: GenieStructuredDataDto;
}

export type GenieStreamEventDto =
  | { type: 'meta'; conversationId: string; requestId: string }
  | { type: 'intent'; intent: string; source: 'rules' | 'llm' | 'hybrid' }
  | { type: 'tool_start'; tool: string }
  | {
      type: 'tool_end';
      tool: string;
      status: 'completed' | 'failed';
      durationMs: number;
      errorCategory?: string;
    }
  | { type: 'delta'; text: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; response: GenieAgentResponseDto };

function dispatchSseBlock(block: string, onEvent: (event: GenieStreamEventDto) => void): void {
  const lines = block.split(/\r?\n/);
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) return;
  const rawJson = dataLines.join('\n');
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (typeof parsed === 'object' && parsed !== null && 'type' in parsed) {
      onEvent(parsed as GenieStreamEventDto);
    }
  } catch {
    // Ignore malformed SSE frames safely rather than crashing the stream.
  }
}

async function streamGenieChatInternal(
  input: { message: string; conversationId?: string },
  onEvent: (event: GenieStreamEventDto) => void,
  signal?: AbortSignal,
  skipRefresh = false,
): Promise<void> {
  if (signal?.aborted) {
    throw new ApiClientError(408, 'REQUEST_CANCELLED', 'Stream was cancelled.');
  }

  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
    'Content-Type': 'application/json',
  };
  const token = tokenProvider?.getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/genie/chat/stream`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(input),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiClientError(408, 'REQUEST_CANCELLED', 'Stream cancelled.');
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      error instanceof Error ? error.message : 'Unable to connect to AI Genie.',
    );
  }

  if (response.status === 401 && !skipRefresh && tokenProvider) {
    const nextToken = await performRefresh();
    if (nextToken) {
      await streamGenieChatInternal(input, onEvent, signal, true);
      return;
    }
    throw new ApiClientError(401, 'UNAUTHORIZED', 'Your session has expired. Please sign in.');
  }

  if (!response.ok) {
    let code = 'STREAM_ERROR';
    let message = `Unable to reach AI Genie (HTTP ${response.status}).`;
    try {
      const payload = (await response.json()) as ApiResponse<unknown>;
      if (payload.error?.code) code = payload.error.code;
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Fallback to generic HTTP message.
    }
    throw new ApiClientError(response.status, code, message);
  }

  if (!response.body) {
    throw new ApiClientError(502, 'EMPTY_STREAM', 'Streaming response body was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (block.trim().length > 0) {
          dispatchSseBlock(block, onEvent);
        }
      }
    }
    if (buffer.trim().length > 0) {
      dispatchSseBlock(buffer, onEvent);
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiClientError(408, 'REQUEST_CANCELLED', 'Stream cancelled.');
    }
    throw new ApiClientError(
      0,
      'STREAM_INTERRUPTED',
      'Connection to AI Genie was interrupted. Please verify your cart/orders before retrying.',
    );
  } finally {
    reader.releaseLock();
  }
}

export const genieApi = {
  chat: (input: { message: string; conversationId?: string }, signal?: AbortSignal) =>
    apiRequest<GenieAgentResponseDto>('/genie/chat', {
      method: 'POST',
      body: input,
      ...(signal ? { signal } : {}),
    }),
  streamChat: (
    input: { message: string; conversationId?: string },
    onEvent: (event: GenieStreamEventDto) => void,
    signal?: AbortSignal,
  ) => streamGenieChatInternal(input, onEvent, signal),
  listConversations: (limit = 20, signal?: AbortSignal) =>
    apiRequest<ConversationSummaryDto[]>(
      `/genie/conversations${buildQuery({ limit })}`,
      signal ? { signal } : {},
    ),
  getConversation: (conversationId: string, signal?: AbortSignal) =>
    apiRequest<ConversationDetailDto>(
      `/genie/conversations/${encodeURIComponent(conversationId)}`,
      signal ? { signal } : {},
    ),
  deleteConversation: (conversationId: string) =>
    apiRequest<{ deleted: true }>(`/genie/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    }),
};
