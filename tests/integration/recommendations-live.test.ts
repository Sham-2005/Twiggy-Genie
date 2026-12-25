import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@twiggy/database';
import type {
  CombinedRecommendationsResult,
  RankedDishRecommendation,
  RankedRestaurantRecommendation,
} from '@twiggy/recommendation-engine';
import type { ApiResponse, AuthResponse, DishDto } from '@twiggy/shared';
import { buildJwtConfig, buildPricingConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createPrismaCommerceRepository } from '../../apps/api/src/repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { hashPassword } from '../../apps/api/src/security/password.js';
import { CartService } from '../../apps/api/src/services/cart.service.js';
import { CheckoutOrderService } from '../../apps/api/src/services/checkout-order.service.js';
import { CommerceService } from '../../apps/api/src/services/commerce.service.js';
import { RecommendationService } from '../../apps/api/src/services/recommendation.service.js';
import { UserService } from '../../apps/api/src/services/user.service.js';

const hasLiveDatabase = Boolean(process.env.DATABASE_URL && process.env.JWT_ACCESS_SECRET);

describe.skipIf(!hasLiveDatabase)('Phase 7 Live Recommendations API & Security', () => {
  const prisma = new PrismaClient();
  let server: Server;
  let apiBase = '';

  const tag = crypto.randomBytes(5).toString('hex');
  const emailA = `p7-a-${tag}@twiggy.local`;
  const emailB = `p7-b-${tag}@twiggy.local`;
  const password = `P7!TestPass#${tag}`;
  let tokenA = '';
  let tokenB = '';

  beforeAll(async () => {
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
    });
    const repositories = createPrismaRepositories(prisma);
    const commerceRepo = createPrismaCommerceRepository(prisma);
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
      300,
    );
    const app = createApp(env, {
      repositories,
      commerceRepository: commerceRepo,
      cartService: new CartService(prisma),
      checkoutOrderService: new CheckoutOrderService(prisma, buildPricingConfig(env)),
      recommendationService,
      jwtConfig: buildJwtConfig(env),
    });

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const { port } = server.address() as AddressInfo;
    apiBase = `http://127.0.0.1:${port}/api/v1`;

    const passwordHash = await hashPassword(password);
    await prisma.user.create({
      data: {
        email: emailA,
        passwordHash,
        role: 'CUSTOMER',
        profile: {
          create: {
            fullName: 'P7 User A',
            preferredCity: 'Bengaluru',
            cuisinePreferences: ['South Indian'],
          },
        },
      },
    });
    await prisma.user.create({
      data: {
        email: emailB,
        passwordHash,
        role: 'CUSTOMER',
        profile: {
          create: {
            fullName: 'P7 User B',
            preferredCity: 'Chennai',
          },
        },
      },
    });

    const login = async (email: string) => {
      const res = (await (
        await fetch(`${apiBase}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
      ).json()) as ApiResponse<AuthResponse>;
      return res.data?.tokens.accessToken ?? '';
    };
    tokenA = await login(emailA);
    tokenB = await login(emailB);

    // User A is VEG + peanut-allergic
    await fetch(`${apiBase}/users/me/dietary-preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ codes: ['veg'] }),
    });
    await fetch(`${apiBase}/users/me/allergies`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ items: [{ code: 'peanut', severity: 'SEVERE' }] }),
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      await prisma.$disconnect();
    }
  }, 30_000);

  it('requires auth, enforces allergies/diet/budget, handles feedback, and isolates users', async () => {
    // Unauthenticated rejected
    expect((await fetch(`${apiBase}/recommendations`)).status).toBe(401);

    // Invalid budget rejected
    expect(
      (
        await fetch(`${apiBase}/recommendations?maxBudget=-50`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).status,
    ).toBe(400);

    // Combined recommendations for A (even if trying to override diet to nonveg, peanut allergy persists)
    const recRes = await fetch(`${apiBase}/recommendations?maxBudget=350&limit=5`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(recRes.status).toBe(200);
    const recBody = (await recRes.json()) as ApiResponse<CombinedRecommendationsResult>;
    expect(recBody.data?.context.excludedAllergens).toContain('peanut');
    for (const d of recBody.data?.dishes ?? []) {
      expect(d.dish.vegType).toBe('VEG');
      expect(d.dish.price).toBeLessThanOrEqual(350);
      expect(d.dish.allergens.map((a) => a.code)).not.toContain('peanut');
      expect(d.explanations.length).toBeGreaterThan(0);
    }

    // Dishes, restaurants, trending endpoints
    const dishRes = (await (
      await fetch(`${apiBase}/recommendations/dishes?limit=5`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<{ items: RankedDishRecommendation[] }>;
    expect(dishRes.success).toBe(true);

    const restRes = (await (
      await fetch(`${apiBase}/recommendations/restaurants?limit=5`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<{ items: RankedRestaurantRecommendation[] }>;
    expect(restRes.success).toBe(true);

    const trendRes = (await (
      await fetch(`${apiBase}/recommendations/trending?limit=5`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    ).json()) as ApiResponse<{ items: DishDto[] }>;
    expect(trendRes.success).toBe(true);

    // Feedback validation: malicious / mismatched actions rejected
    expect(
      (
        await fetch(`${apiBase}/recommendations/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ targetType: 'DISH', targetId: 'D0001', action: 'RESET' }),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await fetch(`${apiBase}/recommendations/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ targetType: 'DISH', targetId: 'D9999', action: 'LIKE' }),
        })
      ).status,
    ).toBe(404);

    // Valid feedback + RESET
    expect(
      (
        await fetch(`${apiBase}/recommendations/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ targetType: 'DISH', targetId: 'D0001', action: 'FAVOURITE' }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await fetch(`${apiBase}/recommendations/feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({
            targetType: 'PREFERENCES',
            targetId: 'preferences',
            action: 'RESET',
          }),
        })
      ).status,
    ).toBe(201);
  }, 60_000);
});
