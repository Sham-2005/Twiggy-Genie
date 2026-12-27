import { disconnectPrisma, getPrismaClient } from '@twiggy/database';
import { NullWeatherProvider, OpenMeteoWeatherProvider } from '@twiggy/recommendation-engine';
import { API_BASE_PATH, APP_NAME } from '@twiggy/shared';
import {
  buildAiProvider,
  buildJwtConfig,
  buildPricingConfig,
  createApp,
  type AppDependencies,
} from './app.js';
import { loadEnv } from './config/env.js';
import { StructuredLogger } from './observability/logger.js';
import { ApiMetricsRegistry } from './observability/metrics.js';
import { createGracefulShutdown } from './observability/shutdown.js';
import { createMcpServiceAdapter } from './mcp/adapter.js';
import {
  createPrismaAdminCommerceRepository,
  createPrismaCommerceRepository,
} from './repositories/prisma-commerce-repository.js';
import { createPrismaFavoritesRepository } from './repositories/favorites-contracts.js';
import { createPrismaNotificationRepository } from './repositories/notification-contracts.js';
import { createPrismaRepositories } from './repositories/prisma-repositories.js';
import { AnalyticsService } from './services/analytics.service.js';
import { CartService } from './services/cart.service.js';
import { CheckoutOrderService } from './services/checkout-order.service.js';
import { CommerceService } from './services/commerce.service.js';
import { FavoritesService } from './services/favorites.service.js';
import { GenieService } from './services/genie.service.js';
import { GroupOrderService } from './services/group-order.service.js';
import { NotificationService } from './services/notification.service.js';
import { RecommendationService } from './services/recommendation.service.js';
import { UserService } from './services/user.service.js';

const env = loadEnv();
const logger = new StructuredLogger({
  service: 'api',
  environment: env.NODE_ENV,
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === 'development',
});
const metrics = new ApiMetricsRegistry(env.SLOW_REQUEST_THRESHOLD_MS);
let mcpCleanupFn: (() => Promise<void>) | undefined;

const deps: AppDependencies = {
  logger,
  metrics,
  onRegisterMcpCleanup: (fn) => {
    mcpCleanupFn = fn;
  },
};
if (env.DATABASE_URL) {
  const prisma = getPrismaClient();
  deps.checkDatabaseReady = async () => {
    await prisma.$queryRawUnsafe('SELECT 1');
  };
  const commerceRepo = createPrismaCommerceRepository(prisma);
  deps.commerceRepository = commerceRepo;

  if (env.JWT_ACCESS_SECRET && env.JWT_REFRESH_SECRET) {
    const repositories = createPrismaRepositories(prisma);
    const cartService = new CartService(prisma);
    const pricingConfig = buildPricingConfig(env);
    const cacheRefs: {
      analytics?: AnalyticsService;
      recommendations?: RecommendationService;
    } = {};
    const invalidateAllUserCaches = (userId: string) => {
      cacheRefs.analytics?.invalidateUserCache(userId);
      cacheRefs.recommendations?.invalidateUserCache(userId);
    };
    const checkoutOrderService = new CheckoutOrderService(
      prisma,
      pricingConfig,
      undefined,
      invalidateAllUserCaches,
    );
    const groupOrderService = new GroupOrderService(
      prisma,
      pricingConfig,
      undefined,
      invalidateAllUserCaches,
    );
    const commerceService = new CommerceService(commerceRepo);
    const userService = new UserService(
      repositories.users,
      repositories.preferences,
      repositories.audit,
    );
    const weatherProvider =
      env.WEATHER_PROVIDER === 'open_meteo'
        ? new OpenMeteoWeatherProvider({ ttlSeconds: env.WEATHER_CACHE_TTL_SECONDS })
        : new NullWeatherProvider();
    const recommendationService = new RecommendationService(
      prisma,
      commerceService,
      userService,
      env.RECOMMENDATION_CACHE_TTL_SECONDS,
      weatherProvider,
      (userId) => {
        cacheRefs.analytics?.invalidateUserCache(userId);
      },
    );
    cacheRefs.recommendations = recommendationService;
    const analyticsService = new AnalyticsService(prisma, userService, recommendationService);
    cacheRefs.analytics = analyticsService;
    const mcpAdapter = createMcpServiceAdapter({
      commerceService,
      cartService,
      checkoutOrderService,
      userService,
      recommendationService,
    });

    deps.repositories = repositories;
    deps.adminCommerceRepository = createPrismaAdminCommerceRepository(prisma, commerceRepo);
    deps.cartService = cartService;
    deps.checkoutOrderService = checkoutOrderService;
    deps.groupOrderService = groupOrderService;
    deps.recommendationService = recommendationService;
    deps.analyticsService = analyticsService;
    deps.favoritesService = new FavoritesService(
      createPrismaFavoritesRepository(prisma),
      invalidateAllUserCaches,
    );
    deps.notificationService = new NotificationService(createPrismaNotificationRepository(prisma));
    deps.genieService = new GenieService(
      prisma,
      mcpAdapter,
      buildAiProvider(env),
      async (userId, input) => {
        const recResult = await recommendationService.getDishRecommendations(userId, {
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.maxPrice !== undefined ? { maxBudget: input.maxPrice } : {}),
          ...(input.mealSlot !== undefined ? { mealSlot: input.mealSlot } : {}),
          ...(input.weather !== undefined ? { weather: input.weather } : {}),
          ...(input.quickDelivery !== undefined ? { quickDelivery: input.quickDelivery } : {}),
          limit: input.limit,
        });
        const explanations: Record<string, string> = {};
        for (const item of recResult.items) {
          if (item.explanations[0]) explanations[item.dish.id] = item.explanations[0];
        }
        return {
          basis: { ...recResult.context },
          items: recResult.items.map((r) => r.dish),
          explanations,
          disclaimer: recResult.safetyDisclaimer,
        };
      },
      async (userId, topic, lang) => {
        const formatInr = (paise: number) => `₹${(paise / 100).toFixed(2)}`;
        const pick = (en: string, hi: string, hinglish: string) =>
          lang === 'hi' ? hi : lang === 'hinglish' ? hinglish : en;

        if (topic === 'top_cuisine') {
          const ov = await analyticsService.getOverview(userId, { preset: 'all' });
          if (!ov.mostOrderedCuisine) {
            return {
              toolName: 'get_analytics',
              reply: pick(
                'You do not have enough completed orders yet to determine your most ordered cuisine.',
                'आपके पास अभी इतने पूर्ण ऑर्डर नहीं हैं कि सबसे ज़्यादा ऑर्डर किया गया कुज़ीन बताया जा सके।',
                'Abhi sufficient completed orders nahi hain top cuisine batane ke liye.',
              ),
            };
          }
          const c = ov.mostOrderedCuisine;
          return {
            toolName: 'get_analytics',
            reply: pick(
              `Your most frequently ordered cuisine is ${c.label} (${c.count} completed order(s), ${c.sharePercent}% share).`,
              `आपका सबसे ज़्यादा ऑर्डर किया गया कुज़ीन ${c.label} है (${c.count} पूर्ण ऑर्डर, ${c.sharePercent}%)।`,
              `Aapka most ordered cuisine ${c.label} hai (${c.count} completed order(s), ${c.sharePercent}% share).`,
            ),
          };
        }

        if (topic === 'monthly_spend') {
          const sp = await analyticsService.getSpendingAnalytics(userId, { preset: 'month' });
          return {
            toolName: 'get_analytics',
            reply: pick(
              `Over the last 30 days, you spent ${formatInr(sp.totalSpendingPaise)} across ${sp.completedOrders} completed order(s) (cancelled orders excluded: ${sp.cancelledOrders}).`,
              `पिछले 30 दिनों में आपने ${sp.completedOrders} पूर्ण ऑर्डर पर ${formatInr(sp.totalSpendingPaise)} खर्च किए (रद्द ऑर्डर शामिल नहीं: ${sp.cancelledOrders})।`,
              `Pichle 30 days mein aapne ${sp.completedOrders} completed order(s) par ${formatInr(sp.totalSpendingPaise)} spend kiye (cancelled excluded: ${sp.cancelledOrders}).`,
            ),
          };
        }

        if (topic === 'frequent_dishes') {
          const prefs = await analyticsService.getPreferencesAnalytics(userId, { preset: 'all' });
          const top = prefs.behavioral.topDishes.slice(0, 5);
          if (top.length === 0) {
            return {
              toolName: 'get_analytics',
              reply: pick(
                'You have no completed dish orders recorded yet.',
                'अभी आपके कोई पूर्ण डिश ऑर्डर दर्ज नहीं हैं।',
                'Abhi koi completed dish order record nahi hai.',
              ),
            };
          }
          const list = top.map((d) => `${d.label} (${d.count}x)`).join(', ');
          return {
            toolName: 'get_analytics',
            reply: pick(
              `Your most frequently ordered dishes are: ${list}.`,
              `आपकी सबसे ज़्यादा ऑर्डर की गई डिश: ${list}।`,
              `Aapki most frequently ordered dishes: ${list}.`,
            ),
          };
        }

        if (topic === 'favorite_restaurants') {
          const prefs = await analyticsService.getPreferencesAnalytics(userId, { preset: 'all' });
          const favs = prefs.explicit.favoriteRestaurants;
          if (favs.length === 0) {
            return {
              toolName: 'get_analytics',
              reply: pick(
                'You have not saved any favorite restaurants yet.',
                'आपने अभी तक कोई पसंदीदा रेस्टोरेंट सेव नहीं किया है।',
                'Aapne abhi tak koi favorite restaurant save nahi kiya hai.',
              ),
            };
          }
          const list = favs.map((r) => `${r.name} (${r.cuisine}, ${r.city})`).join(', ');
          return {
            toolName: 'get_analytics',
            reply: pick(
              `Your saved favorite restaurants: ${list}.`,
              `आपके सेव किए गए पसंदीदा रेस्टोरेंट: ${list}।`,
              `Aapke saved favorite restaurants: ${list}.`,
            ),
          };
        }

        const p = await analyticsService.getPersonalizationProfile(userId);
        const diets = p.explicitPreferences.dietaryCodes.join(', ') || 'none set';
        const allergies = p.explicitPreferences.allergyCodes.join(', ') || 'none listed';
        const cuisines = p.explicitPreferences.cuisinePreferences.join(', ') || 'any';
        return {
          toolName: 'get_analytics',
          reply: pick(
            `Your saved preferences — Diet: ${diets}; Allergies: ${allergies}; Cuisines: ${cuisines}; Spice: ${p.explicitPreferences.spicePreference ?? 'unset'}; Confidence: ${p.confidence.overall}.`,
            `आपकी सेव पसंद — डाइट: ${diets}; एलर्जी: ${allergies}; कुज़ीन: ${cuisines}; तीखापन: ${p.explicitPreferences.spicePreference ?? 'सेट नहीं'}; विश्वसनीयता: ${p.confidence.overall}।`,
            `Aapki saved preferences — Diet: ${diets}; Allergies: ${allergies}; Cuisines: ${cuisines}; Spice: ${p.explicitPreferences.spicePreference ?? 'unset'}; Confidence: ${p.confidence.overall}.`,
          ),
        };
      },
    );
    deps.jwtConfig = buildJwtConfig(env);
  } else {
    logger.warn(
      'Auth, cart, order, analytics & admin routes disabled: configure JWT secrets in .env.',
      { operation: 'server.startup' },
    );
  }
} else {
  logger.warn('Database-backed routes disabled: configure DATABASE_URL in .env.', {
    operation: 'server.startup',
  });
}

const app = createApp(env, deps);

const listenPort = env.PORT ?? env.API_PORT;
const server = app.listen(listenPort, env.API_HOST, () => {
  logger.info(`${APP_NAME} API listening`, {
    operation: 'server.startup',
    meta: {
      host: env.API_HOST,
      port: listenPort,
      basePath: API_BASE_PATH,
      environment: env.NODE_ENV,
    },
  });
});

const shutdown = createGracefulShutdown({
  server,
  logger,
  timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  closeMcpSessions: async () => {
    await mcpCleanupFn?.();
  },
  disconnectDatabase: disconnectPrisma,
  onComplete: (exitCode) => {
    process.exit(exitCode);
  },
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
