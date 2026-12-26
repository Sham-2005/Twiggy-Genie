import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPrismaClient } from '@twiggy/database';
import type {
  AnalyticsOverviewDto,
  AnalyticsSpendingDto,
  ApiResponse,
  PersonalizationProfileDto,
} from '@twiggy/shared';
import { buildJwtConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createPrismaCommerceRepository } from '../../apps/api/src/repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { signAccessToken } from '../../apps/api/src/security/jwt.js';
import { AnalyticsService } from '../../apps/api/src/services/analytics.service.js';
import { CommerceService } from '../../apps/api/src/services/commerce.service.js';
import { RecommendationService } from '../../apps/api/src/services/recommendation.service.js';
import { UserService } from '../../apps/api/src/services/user.service.js';

const hasLiveDb = Boolean(
  process.env.DATABASE_URL && process.env.JWT_ACCESS_SECRET && process.env.JWT_REFRESH_SECRET,
);

async function apiJson<T>(
  baseUrl: string,
  path: string,
  token?: string,
): Promise<{ status: number; body: ApiResponse<T> }> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { headers });
  return { status: res.status, body: (await res.json()) as ApiResponse<T> };
}

describe.skipIf(!hasLiveDb)('Phase 9.4 Live Analytics & Personalization Security', () => {
  const prisma = getPrismaClient();
  const env = loadEnv();
  const jwtConfig = buildJwtConfig(env);
  const repos = createPrismaRepositories(prisma);
  const commerceRepo = createPrismaCommerceRepository(prisma);
  const commerceService = new CommerceService(commerceRepo);
  const userService = new UserService(repos.users, repos.preferences, repos.audit);
  const recService = new RecommendationService(prisma, commerceService, userService, 60);
  const analyticsService = new AnalyticsService(prisma, userService, recService);

  const app = createApp(env, {
    repositories: repos,
    commerceRepository: commerceRepo,
    recommendationService: recService,
    analyticsService,
    jwtConfig,
  });

  let server: Server | null = null;
  let baseUrl = '';
  const tag = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  const createdOrderIds: string[] = [];
  let userAId = '';
  let userAToken = '';
  let userBToken = '';
  let inactiveToken = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server?.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const mkUser = async (label: string, isActive = true) => {
      const u = await prisma.user.create({
        data: {
          email: `an-${label}-${tag}@test.local`,
          passwordHash: 'not-used',
          role: 'CUSTOMER',
          isActive,
          profile: { create: { fullName: `Analytics ${label}` } },
        },
      });
      createdUserIds.push(u.id);
      const token = await signAccessToken({ id: u.id, email: u.email, role: u.role }, jwtConfig);
      return { id: u.id, token };
    };

    const a = await mkUser('A');
    const b = await mkUser('B');
    const dead = await mkUser('Dead', false);
    userAId = a.id;
    userAToken = a.token;
    userBToken = b.token;
    inactiveToken = dead.token;

    const dish = await prisma.dish.findFirstOrThrow({
      include: { restaurant: true },
    });

    // User A: 1 completed order (₹250) + 1 cancelled order (₹999) + 1 favorite dish
    const okOrder = await prisma.order.create({
      data: {
        orderNumber: `AN-OK-${tag}`,
        userId: userAId,
        restaurantId: dish.restaurantId,
        status: 'DELIVERED',
        subtotal: 250,
        totalAmount: 250,
        subtotalPaise: 25000,
        totalPaise: 25000,
        items: {
          create: {
            dishId: dish.id,
            dishNameSnapshot: dish.name,
            unitPrice: 250,
            quantity: 1,
            lineTotal: 250,
            unitPricePaise: 25000,
            lineTotalPaise: 25000,
          },
        },
      },
    });
    const cancelOrder = await prisma.order.create({
      data: {
        orderNumber: `AN-CN-${tag}`,
        userId: userAId,
        restaurantId: dish.restaurantId,
        status: 'CANCELLED',
        subtotal: 999,
        totalAmount: 999,
        subtotalPaise: 99900,
        totalPaise: 99900,
      },
    });
    createdOrderIds.push(okOrder.id, cancelOrder.id);

    await prisma.favoriteDish.create({
      data: { userId: userAId, dishId: dish.id },
    });
  }, 60_000);

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await prisma.order
        .deleteMany({ where: { id: { in: createdOrderIds } } })
        .catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { id: { in: createdUserIds } } })
        .catch(() => undefined);
    }
    await new Promise<void>((resolve) => {
      if (!server) {
        resolve();
        return;
      }
      server.close(() => {
        resolve();
      });
    });
  }, 60_000);

  it('enforces auth, deactivation block, date validation, cancelled exclusion, and strict per-user isolation', async () => {
    // 1. Unauthenticated blocked
    expect((await apiJson(baseUrl, '/api/v1/analytics/overview')).status).toBe(401);
    expect((await apiJson(baseUrl, '/api/v1/personalization/profile')).status).toBe(401);

    // 2. Deactivated user blocked immediately
    expect((await apiJson(baseUrl, '/api/v1/analytics/overview', inactiveToken)).status).toBe(401);

    // 3. Invalid date range rejected
    expect(
      (
        await apiJson(
          baseUrl,
          '/api/v1/analytics/overview?from=2026-12-20&to=2026-12-01',
          userAToken,
        )
      ).status,
    ).toBe(400);

    // 4. User A sees exact completed spend excluding cancelled ₹999 order
    const ovA = await apiJson<AnalyticsOverviewDto>(
      baseUrl,
      '/api/v1/analytics/overview?preset=all',
      userAToken,
    );
    expect(ovA.status).toBe(200);
    expect(ovA.body.data?.completedOrders).toBe(1);
    expect(ovA.body.data?.cancelledOrders).toBe(1);
    expect(ovA.body.data?.totalSpendingPaise).toBe(25000);

    const spA = await apiJson<AnalyticsSpendingDto>(
      baseUrl,
      '/api/v1/analytics/spending?preset=all',
      userAToken,
    );
    expect(spA.status).toBe(200);
    expect(spA.body.data?.totalSpendingPaise).toBe(25000);

    // 5. User B cannot bypass isolation with client-supplied ?userId=userAId
    const ovB = await apiJson<AnalyticsOverviewDto>(
      baseUrl,
      `/api/v1/analytics/overview?preset=all&userId=${encodeURIComponent(userAId)}`,
      userBToken,
    );
    expect(ovB.status).toBe(200);
    expect(ovB.body.data?.completedOrders).toBe(0);
    expect(ovB.body.data?.totalSpendingPaise).toBe(0);

    const profB = await apiJson<PersonalizationProfileDto>(
      baseUrl,
      `/api/v1/personalization/profile?userId=${encodeURIComponent(userAId)}`,
      userBToken,
    );
    expect(profB.status).toBe(200);
    expect(profB.body.data?.confidence.overall).toBe('LOW');
    expect(profB.body.data?.inferredPreferences.favoriteDishCount).toBe(0);
  }, 60_000);
});
