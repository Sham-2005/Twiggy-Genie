import { createAiProvider, type AiProvider } from '@twiggy/ai-engine';
import cors from 'cors';
import express, { type Express } from 'express';
import type { RateLimitRequestHandler } from 'express-rate-limit';
import helmet from 'helmet';
import { API_BASE_PATH } from '@twiggy/shared';
import type { PricingConfig } from './commerce/pricing.js';
import { assertAuthEnvConfigured, type AppEnv } from './config/env.js';
import { createRequireAuth, requireRole } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import {
  createApiRateLimiter,
  createAuthRateLimiter,
  createEvalTokenRateLimiter,
  createStrictActionRateLimiter,
} from './middleware/rate-limit.js';
import { requestContextMiddleware } from './middleware/request-context.js';
import { StructuredLogger } from './observability/logger.js';
import { ApiMetricsRegistry, createRequestMetricsMiddleware } from './observability/metrics.js';
import type {
  AdminCommerceRepository,
  CommerceRepository,
} from './repositories/commerce-contracts.js';
import type { ApiRepositories } from './repositories/contracts.js';
import { createMcpServiceAdapter } from './mcp/adapter.js';
import { createMcpRouter } from './mcp/router.js';
import { createAdminCommerceRouter } from './routes/admin-commerce.js';
import { createAdminRouter } from './routes/admin.js';
import { createAnalyticsRouter, createPersonalizationRouter } from './routes/analytics.js';
import { createAuthRouter } from './routes/auth.js';
import { createCartRouter } from './routes/cart.js';
import { createCategoriesRouter } from './routes/categories.js';
import { createDishesRouter } from './routes/dishes.js';
import { createEvalRouter } from './routes/eval.js';
import { createFavoritesRouter } from './routes/favorites.js';
import { createGenieRouter } from './routes/genie.js';
import { createGroupOrdersRouter } from './routes/groups.js';
import { createHealthRouter, createMetricsRouter } from './routes/health.js';
import { createNotificationsRouter } from './routes/notifications.js';
import {
  createAdminOrdersRouter,
  createCheckoutRouter,
  createOrdersRouter,
} from './routes/orders.js';
import { createPreferencesRouter } from './routes/preferences.js';
import { createRecommendationsRouter } from './routes/recommendations.js';
import { createRestaurantsRouter } from './routes/restaurants.js';
import { createSearchRouter } from './routes/search.js';
import { createUsersRouter } from './routes/users.js';
import type { JwtConfig } from './security/jwt.js';
import { AdminCommerceService } from './services/admin-commerce.service.js';
import type { AnalyticsService } from './services/analytics.service.js';
import { AuthService } from './services/auth.service.js';
import type { CartService } from './services/cart.service.js';
import type { CheckoutOrderService } from './services/checkout-order.service.js';
import { CommerceService } from './services/commerce.service.js';
import type { FavoritesService } from './services/favorites.service.js';
import type { GenieService } from './services/genie.service.js';
import type { GroupOrderService } from './services/group-order.service.js';
import type { NotificationService } from './services/notification.service.js';
import type { RecommendationService } from './services/recommendation.service.js';
import { UserService } from './services/user.service.js';

export interface AppDependencies {
  repositories?: ApiRepositories;
  analyticsService?: AnalyticsService;
  commerceRepository?: CommerceRepository;
  adminCommerceRepository?: AdminCommerceRepository;
  cartService?: CartService;
  checkoutOrderService?: CheckoutOrderService;
  favoritesService?: FavoritesService;
  genieService?: GenieService;
  groupOrderService?: GroupOrderService;
  notificationService?: NotificationService;
  recommendationService?: RecommendationService;
  jwtConfig?: JwtConfig;
  apiRateLimiter?: RateLimitRequestHandler;
  authRateLimiter?: RateLimitRequestHandler;
  evalRateLimiter?: RateLimitRequestHandler;
  logger?: StructuredLogger;
  metrics?: ApiMetricsRegistry;
  checkDatabaseReady?: () => Promise<void>;
  onRegisterMcpCleanup?: (cleanup: () => Promise<void>) => void;
}

export function buildAiProvider(env: AppEnv): AiProvider {
  const apiKey = env.GEMINI_API_KEY ?? env.AI_API_KEY;
  return createAiProvider({
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL,
    ...(apiKey ? { apiKey } : {}),
    timeoutMs: env.AI_TIMEOUT_MS,
    maxRetries: env.AI_MAX_RETRIES,
    ...(env.AI_INPUT_COST_PER_1M_USD !== undefined && env.AI_OUTPUT_COST_PER_1M_USD !== undefined
      ? {
          pricing: {
            inputPerMillionUsd: env.AI_INPUT_COST_PER_1M_USD,
            outputPerMillionUsd: env.AI_OUTPUT_COST_PER_1M_USD,
          },
        }
      : {}),
  });
}

export function buildPricingConfig(env: AppEnv): PricingConfig {
  return {
    taxRateBps: env.TAX_RATE_BPS,
    deliveryFeeBasePaise: env.DELIVERY_FEE_BASE_PAISE,
    deliveryFeePerKmPaise: env.DELIVERY_FEE_PER_KM_PAISE,
    freeDeliveryThresholdPaise: env.FREE_DELIVERY_THRESHOLD_PAISE,
    platformFeePaise: env.PLATFORM_FEE_PAISE,
  };
}

export function buildJwtConfig(env: AppEnv): JwtConfig {
  const { accessSecret, refreshSecret } = assertAuthEnvConfigured(env);
  return {
    accessSecret,
    refreshSecret,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  };
}

export function createApp(env: AppEnv, deps: AppDependencies = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
      exposedHeaders: ['mcp-session-id', 'x-request-id', 'x-correlation-id', 'retry-after'],
    }),
  );

  const logger =
    deps.logger ??
    new StructuredLogger({
      service: 'api',
      environment: env.NODE_ENV,
      level: env.LOG_LEVEL,
      pretty: env.NODE_ENV === 'development',
    });
  const metrics = deps.metrics ?? new ApiMetricsRegistry(env.SLOW_REQUEST_THRESHOLD_MS);

  app.use(requestContextMiddleware);
  app.use(createRequestMetricsMiddleware(metrics, logger, env.SLOW_REQUEST_THRESHOLD_MS));

  app.use(express.json({ limit: '1mb' }));

  const healthRouter = createHealthRouter(env, {
    ...(deps.checkDatabaseReady ? { checkDatabase: deps.checkDatabaseReady } : {}),
    isAiConfigured: env.AI_PROVIDER !== 'none' && Boolean(env.GEMINI_API_KEY ?? env.AI_API_KEY),
    isWeatherEnabled: env.WEATHER_PROVIDER !== 'none',
  });
  app.use(healthRouter);

  const apiLimiter =
    deps.apiRateLimiter ??
    createApiRateLimiter(120, 60_000, () => {
      metrics.recordRateLimitHit();
    });
  app.use(API_BASE_PATH, apiLimiter);
  app.use(API_BASE_PATH, healthRouter);

  if (deps.commerceRepository) {
    const commerceService = new CommerceService(deps.commerceRepository);
    app.use(`${API_BASE_PATH}/restaurants`, createRestaurantsRouter(commerceService));
    app.use(`${API_BASE_PATH}/dishes`, createDishesRouter(commerceService));
    app.use(`${API_BASE_PATH}/search`, createSearchRouter(commerceService));
    app.use(`${API_BASE_PATH}/categories`, createCategoriesRouter(commerceService));
  }

  if (deps.repositories && deps.jwtConfig) {
    const authRepo = deps.repositories.auth;
    const requireAuth = createRequireAuth(deps.jwtConfig, async (userId) => {
      const account = await authRepo.findUserById(userId);
      return Boolean(account?.isActive);
    });
    const authService = new AuthService(
      deps.repositories.auth,
      deps.repositories.audit,
      deps.jwtConfig,
    );
    const userService = new UserService(
      deps.repositories.users,
      deps.repositories.preferences,
      deps.repositories.audit,
    );

    const authLimiter =
      deps.authRateLimiter ??
      createAuthRateLimiter(20, 15 * 60_000, () => {
        metrics.recordRateLimitHit();
      });
    const isProduction = env.NODE_ENV === 'production';
    const requireAdmin = requireRole('ADMIN');
    const metricsRouter = createMetricsRouter(metrics, requireAuth, requireAdmin);
    app.use(metricsRouter);
    app.use(API_BASE_PATH, metricsRouter);
    const evalLimiter =
      deps.evalRateLimiter ??
      createEvalTokenRateLimiter(30, 60_000, () => {
        metrics.recordRateLimitHit();
      });
    app.use(
      '/api/eval',
      evalLimiter,
      createEvalRouter(authService, userService, deps.repositories.preferences),
    );
    app.use(
      `${API_BASE_PATH}/auth`,
      authLimiter,
      createAuthRouter(
        authService,
        requireAuth,
        isProduction,
        (userId) => {
          deps.recommendationService?.invalidateUserCache(userId);
          deps.analyticsService?.invalidateUserCache(userId);
        },
        env.COOKIE_SAME_SITE,
      ),
    );
    app.use(
      `${API_BASE_PATH}/users`,
      createUsersRouter(userService, requireAuth, (userId) => {
        deps.recommendationService?.invalidateUserCache(userId);
        deps.analyticsService?.invalidateUserCache(userId);
      }),
    );
    app.use(`${API_BASE_PATH}/preferences`, createPreferencesRouter(deps.repositories.preferences));
    if (deps.recommendationService) {
      app.use(
        `${API_BASE_PATH}/recommendations`,
        createRecommendationsRouter(deps.recommendationService, requireAuth),
      );
    }
    if (deps.analyticsService) {
      app.use(
        `${API_BASE_PATH}/analytics`,
        createAnalyticsRouter(deps.analyticsService, requireAuth),
      );
      app.use(
        `${API_BASE_PATH}/personalization`,
        createPersonalizationRouter(deps.analyticsService, requireAuth),
      );
    }
    app.use(`${API_BASE_PATH}/admin`, createAdminRouter(deps.repositories.audit, requireAuth));

    if (deps.cartService) {
      app.use(`${API_BASE_PATH}/cart`, createCartRouter(deps.cartService, requireAuth));
    }
    if (deps.checkoutOrderService) {
      app.use(
        `${API_BASE_PATH}/checkout`,
        createStrictActionRateLimiter('checkout', 40, 60_000, () => {
          metrics.recordRateLimitHit();
        }),
        createCheckoutRouter(deps.checkoutOrderService, requireAuth),
      );
      app.use(
        `${API_BASE_PATH}/orders`,
        createOrdersRouter(deps.checkoutOrderService, requireAuth),
      );
      app.use(
        `${API_BASE_PATH}/admin`,
        createAdminOrdersRouter(deps.checkoutOrderService, requireAuth),
      );
    }
    if (deps.cartService && deps.checkoutOrderService && deps.commerceRepository) {
      const commerceService = new CommerceService(deps.commerceRepository);
      const mcpAdapter = createMcpServiceAdapter({
        commerceService,
        cartService: deps.cartService,
        checkoutOrderService: deps.checkoutOrderService,
        userService,
        ...(deps.recommendationService
          ? { recommendationService: deps.recommendationService }
          : {}),
      });
      const { router: mcpRouter, closeAllSessions } = createMcpRouter({
        adapter: mcpAdapter,
        requireAuth,
      });
      deps.onRegisterMcpCleanup?.(closeAllSessions);
      app.use('/mcp', mcpRouter);
    }
    if (deps.favoritesService) {
      app.use(
        `${API_BASE_PATH}/favorites`,
        createFavoritesRouter(deps.favoritesService, requireAuth),
      );
    }
    if (deps.genieService) {
      app.use(
        `${API_BASE_PATH}/genie`,
        createStrictActionRateLimiter('genie', 45, 60_000, () => {
          metrics.recordRateLimitHit();
        }),
        createGenieRouter(deps.genieService, requireAuth),
      );
    }
    if (deps.groupOrderService) {
      app.use(
        `${API_BASE_PATH}/groups`,
        createStrictActionRateLimiter('groups', 60, 60_000, () => {
          metrics.recordRateLimitHit();
        }),
        createGroupOrdersRouter(deps.groupOrderService, requireAuth),
      );
    }
    if (deps.notificationService) {
      app.use(
        `${API_BASE_PATH}/notifications`,
        createNotificationsRouter(deps.notificationService, requireAuth),
      );
    }
    if (deps.adminCommerceRepository) {
      const adminCommerceService = new AdminCommerceService(
        deps.adminCommerceRepository,
        deps.repositories.audit,
      );
      app.use(
        `${API_BASE_PATH}/admin`,
        createAdminCommerceRouter(adminCommerceService, requireAuth),
      );
    }
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger, env.NODE_ENV));

  return app;
}
