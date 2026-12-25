import { disconnectPrisma, getPrismaClient } from '@twiggy/database';
import { API_BASE_PATH, APP_NAME } from '@twiggy/shared';
import {
  buildAiProvider,
  buildJwtConfig,
  buildPricingConfig,
  createApp,
  type AppDependencies,
} from './app.js';
import { loadEnv } from './config/env.js';
import { createMcpServiceAdapter } from './mcp/adapter.js';
import {
  createPrismaAdminCommerceRepository,
  createPrismaCommerceRepository,
} from './repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from './repositories/prisma-repositories.js';
import { CartService } from './services/cart.service.js';
import { CheckoutOrderService } from './services/checkout-order.service.js';
import { CommerceService } from './services/commerce.service.js';
import { GenieService } from './services/genie.service.js';
import { RecommendationService } from './services/recommendation.service.js';
import { UserService } from './services/user.service.js';

const env = loadEnv();

const deps: AppDependencies = {};
if (env.DATABASE_URL) {
  const prisma = getPrismaClient();
  const commerceRepo = createPrismaCommerceRepository(prisma);
  deps.commerceRepository = commerceRepo;

  if (env.JWT_ACCESS_SECRET && env.JWT_REFRESH_SECRET) {
    const repositories = createPrismaRepositories(prisma);
    const cartService = new CartService(prisma);
    const checkoutOrderService = new CheckoutOrderService(prisma, buildPricingConfig(env));
    const commerceService = new CommerceService(commerceRepo);
    const userService = new UserService(
      repositories.users,
      repositories.preferences,
      repositories.audit,
    );
    const recommendationService = new RecommendationService(
      prisma,
      commerceService,
      userService,
      env.RECOMMENDATION_CACHE_TTL_SECONDS,
    );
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
    deps.recommendationService = recommendationService;
    deps.genieService = new GenieService(prisma, mcpAdapter, buildAiProvider(env));
    deps.jwtConfig = buildJwtConfig(env);
  } else {
    console.warn(
      `[${APP_NAME} API] Auth, cart, order & admin routes disabled: configure JWT_ACCESS_SECRET and JWT_REFRESH_SECRET in .env.`,
    );
  }
} else {
  console.warn(
    `[${APP_NAME} API] Database, commerce, cart, order & auth routes disabled: configure DATABASE_URL in .env.`,
  );
}

const app = createApp(env, deps);

const server = app.listen(env.API_PORT, env.API_HOST, () => {
  console.log(
    `[${APP_NAME} API] Listening on http://${env.API_HOST}:${env.API_PORT}${API_BASE_PATH} (${env.NODE_ENV})`,
  );
});

function shutdown(signal: string): void {
  console.log(`[${APP_NAME} API] Received ${signal}. Shutting down gracefully...`);
  server.close((err) => {
    void disconnectPrisma().finally(() => {
      if (err) {
        console.error(`[${APP_NAME} API] Error during shutdown:`, err);
        process.exit(1);
      }
      process.exit(0);
    });
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
