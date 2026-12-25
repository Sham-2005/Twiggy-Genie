import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@twiggy/database';
import type {
  ApiResponse,
  AuthResponse,
  DishAvailabilityDto,
  DishDto,
  FoodCategoryDto,
  PaginatedResponse,
  RestaurantAvailabilityDto,
  RestaurantDetailDto,
  RestaurantSummaryDto,
  UnifiedSearchResultDto,
} from '@twiggy/shared';
import { buildJwtConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import {
  createPrismaAdminCommerceRepository,
  createPrismaCommerceRepository,
} from '../../apps/api/src/repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { hashPassword } from '../../apps/api/src/security/password.js';

const hasLiveDatabase = Boolean(process.env.DATABASE_URL && process.env.JWT_ACCESS_SECRET);

describe.skipIf(!hasLiveDatabase)('Phase 3 Live Commerce Backend & Security', () => {
  const prisma = new PrismaClient();
  let server: Server;
  let baseUrl = '';

  const tag = crypto.randomBytes(5).toString('hex');
  const customerEmail = `p3-cust-${tag}@twiggy.local`;
  const adminEmail = `p3-admin-${tag}@twiggy.local`;
  const password = `P3!TestPass#${tag}`;
  let customerToken = '';
  let adminToken = '';

  const tempRestId = `RT_${tag}`.slice(0, 20);
  const tempDishId = `DT_${tag}`.slice(0, 20);
  const tempCatSlug = `temp-cat-${tag}`;
  let tempCatId: string | null = null;

  beforeAll(async () => {
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
    });
    const commerceRepo = createPrismaCommerceRepository(prisma);
    const app = createApp(env, {
      repositories: createPrismaRepositories(prisma),
      commerceRepository: commerceRepo,
      adminCommerceRepository: createPrismaAdminCommerceRepository(prisma, commerceRepo),
      jwtConfig: buildJwtConfig(env),
    });

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    // Seed temporary customer and admin users directly for RBAC testing
    const passwordHash = await hashPassword(password);
    await prisma.user.create({
      data: {
        email: customerEmail,
        passwordHash,
        role: 'CUSTOMER',
        profile: { create: { fullName: 'P3 Customer' } },
      },
    });
    await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        role: 'ADMIN',
        profile: { create: { fullName: 'P3 Admin' } },
      },
    });

    const custLogin = (await (
      await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: customerEmail, password }),
      })
    ).json()) as ApiResponse<AuthResponse>;
    customerToken = custLogin.data?.tokens.accessToken ?? '';

    const adminLogin = (await (
      await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password }),
      })
    ).json()) as ApiResponse<AuthResponse>;
    adminToken = adminLogin.data?.tokens.accessToken ?? '';
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma.dish.deleteMany({ where: { id: tempDishId } });
      await prisma.restaurant.deleteMany({ where: { id: tempRestId } });
      if (tempCatId) {
        await prisma.foodCategory.deleteMany({ where: { id: tempCatId } });
      }
      await prisma.user.deleteMany({ where: { email: { in: [customerEmail, adminEmail] } } });
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      await prisma.$disconnect();
    }
  }, 30_000);

  it('preserves all 120 restaurants, 3,000 dishes, original IDs, and zero orphans', async () => {
    const restRes = await fetch(`${baseUrl}/restaurants?limit=100`);
    expect(restRes.status).toBe(200);
    const restBody = (await restRes.json()) as ApiResponse<PaginatedResponse<RestaurantSummaryDto>>;
    expect(restBody.data?.pagination.total).toBeGreaterThanOrEqual(120);

    const dishRes = await fetch(`${baseUrl}/dishes?limit=5`);
    expect(dishRes.status).toBe(200);
    const dishBody = (await dishRes.json()) as ApiResponse<PaginatedResponse<DishDto>>;
    expect(dishBody.data?.pagination.total).toBeGreaterThanOrEqual(3000);

    const r001 = (await (
      await fetch(`${baseUrl}/restaurants/R001`)
    ).json()) as ApiResponse<RestaurantDetailDto>;
    expect(r001.data?.id).toBe('R001');
    expect(r001.data?.hours).toHaveLength(7);
    expect(r001.data?.dishCount).toBe(25);

    const d0001 = (await (await fetch(`${baseUrl}/dishes/D0001`)).json()) as ApiResponse<DishDto>;
    expect(d0001.data?.id).toBe('D0001');
    expect(d0001.data?.restaurantId).toBe('R001');
    expect(d0001.data?.allergenDataSource).toBe('catalog-record');
    expect(d0001.data?.allergenDisclaimer.toLowerCase()).toContain('not lab-certified');

    const orphans = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM dishes d
      LEFT JOIN restaurants r ON r.id = d.restaurant_id
      WHERE r.id IS NULL
    `;
    expect(Number(orphans[0]?.count ?? -1)).toBe(0);
  }, 30_000);

  it('filters restaurants by city, cuisine, rating, proximity, and checks availability', async () => {
    const filtered = (await (
      await fetch(`${baseUrl}/restaurants?city=Chennai&minRating=4&limit=50`)
    ).json()) as ApiResponse<PaginatedResponse<RestaurantSummaryDto>>;
    expect(filtered.success).toBe(true);
    for (const r of filtered.data?.items ?? []) {
      expect(r.city).toBe('Chennai');
      expect(r.rating).toBeGreaterThanOrEqual(4);
    }

    const byCuisine = (await (
      await fetch(`${baseUrl}/restaurants?cuisine=South%20Indian&limit=50`)
    ).json()) as ApiResponse<PaginatedResponse<RestaurantSummaryDto>>;
    for (const r of byCuisine.data?.items ?? []) {
      expect(r.cuisine.toLowerCase()).toContain('south indian');
    }

    const nearby = (await (
      await fetch(`${baseUrl}/restaurants/nearby?lat=12.9716&lng=77.5946&limit=5`)
    ).json()) as ApiResponse<PaginatedResponse<RestaurantSummaryDto>>;
    const items = nearby.data?.items ?? [];
    expect(items.length).toBeGreaterThan(0);
    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1]?.deliveryEstimate?.distanceKm ?? 0;
      const curr = items[i]?.deliveryEstimate?.distanceKm ?? 0;
      expect(curr).toBeGreaterThanOrEqual(prev);
    }

    const avail = (await (
      await fetch(`${baseUrl}/restaurants/R001/availability`)
    ).json()) as ApiResponse<RestaurantAvailabilityDto>;
    expect(avail.data?.restaurantId).toBe('R001');
    expect(typeof avail.data?.isOrderable).toBe('boolean');

    const menu = (await (
      await fetch(`${baseUrl}/restaurants/R001/menu?limit=50`)
    ).json()) as ApiResponse<PaginatedResponse<DishDto>>;
    expect(menu.data?.pagination.total).toBe(25);
  }, 30_000);

  it('enforces backend dietary, price, allergen exclusions, and dish availability', async () => {
    const res = (await (
      await fetch(
        `${baseUrl}/dishes?vegType=VEG&jainFriendly=true&maxPrice=250&excludeAllergens=peanut,tree_nut&limit=30`,
      )
    ).json()) as ApiResponse<PaginatedResponse<DishDto>>;
    expect(res.success).toBe(true);
    expect(res.data?.items.length ?? 0).toBeGreaterThan(0);

    for (const dish of res.data?.items ?? []) {
      expect(dish.vegType).toBe('VEG');
      expect(dish.jainFriendly).toBe(true);
      expect(dish.price).toBeLessThanOrEqual(250);
      const codes = dish.allergens.map((a) => a.code);
      expect(codes).not.toContain('peanut');
      expect(codes).not.toContain('tree_nut');
    }

    const dishAvail = (await (
      await fetch(`${baseUrl}/dishes/D0001/availability`)
    ).json()) as ApiResponse<DishAvailabilityDto>;
    expect(dishAvail.data?.dishId).toBe('D0001');
    expect(typeof dishAvail.data?.isOrderable).toBe('boolean');

    const categories = (await (await fetch(`${baseUrl}/categories`)).json()) as ApiResponse<
      FoodCategoryDto[]
    >;
    expect(categories.data?.length ?? 0).toBeGreaterThanOrEqual(8);
  }, 30_000);

  it('executes unified natural-language search, empty search, and rejects invalid filters', async () => {
    const nl = (await (
      await fetch(
        `${baseUrl}/search?q=${encodeURIComponent('Find vegetarian restaurants in Chennai.')}&limit=10`,
      )
    ).json()) as ApiResponse<UnifiedSearchResultDto>;
    expect(nl.success).toBe(true);
    expect(nl.data?.appliedFilters.city).toBe('Chennai');
    expect(nl.data?.appliedFilters.vegType).toBe('VEG');

    const empty = await fetch(`${baseUrl}/search?limit=5`);
    expect(empty.status).toBe(200);

    const invalidFilter = await fetch(`${baseUrl}/dishes?maxPrice=not-a-number`);
    expect(invalidFilter.status).toBe(400);

    const invalidCoords = await fetch(`${baseUrl}/restaurants?lat=12.97`);
    expect(invalidCoords.status).toBe(400);
  }, 30_000);

  it('blocks unauthorized/customer admin calls, invalid IDs, and SQL injection attempts', async () => {
    const unauth = await fetch(`${baseUrl}/admin/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(unauth.status).toBe(401);

    const forbidden = await fetch(`${baseUrl}/admin/restaurants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(forbidden.status).toBe(403);

    const badId = await fetch(
      `${baseUrl}/restaurants/${encodeURIComponent("R001'; DROP TABLE dishes;--")}`,
    );
    expect(badId.status).toBe(400);

    const sqliSearch = await fetch(
      `${baseUrl}/search?q=${encodeURIComponent("' OR '1'='1' --")}&limit=5`,
    );
    expect(sqliSearch.status).toBe(200);
    // Dataset intact after SQL injection probe
    expect(await prisma.dish.count()).toBeGreaterThanOrEqual(3000);
  }, 30_000);

  it('allows ADMIN CRUD for categories, restaurants, dishes, prices, and availability with audit logs', async () => {
    // Create category
    const catRes = await fetch(`${baseUrl}/admin/categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ slug: tempCatSlug, name: 'Temp Category' }),
    });
    expect(catRes.status).toBe(201);
    tempCatId = ((await catRes.json()) as ApiResponse<FoodCategoryDto>).data?.id ?? null;
    expect(tempCatId).toBeTruthy();

    // Create restaurant
    const restRes = await fetch(`${baseUrl}/admin/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: tempRestId,
        name: 'Temp Kitchen',
        city: 'Bengaluru',
        cuisine: 'Healthy',
        description: 'Temp test restaurant.',
        lat: 12.97,
        lng: 77.59,
        rating: 4.5,
        openHoursRaw: '10:00-23:00',
        isOpen: true,
        priceBand: 2,
        categoryId: tempCatId,
      }),
    });
    expect(restRes.status).toBe(201);

    // Close restaurant & verify availability
    const closeRes = await fetch(`${baseUrl}/admin/restaurants/${tempRestId}/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isOpen: false }),
    });
    expect(closeRes.status).toBe(200);
    const closedAvail = (await (
      await fetch(`${baseUrl}/restaurants/${tempRestId}/availability`)
    ).json()) as ApiResponse<RestaurantAvailabilityDto>;
    expect(closedAvail.data?.isOrderable).toBe(false);
    expect(closedAvail.data?.reason).toBe('TEMPORARILY_CLOSED');

    // Create dish under closed restaurant -> dish itself available, but not orderable
    const dishRes = await fetch(`${baseUrl}/admin/dishes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: tempDishId,
        restaurantId: tempRestId,
        categoryId: tempCatId,
        name: 'Temp Quinoa Bowl',
        description: 'Fresh test bowl.',
        vegType: 'VEG',
        jainFriendly: true,
        spiceLevel: 1,
        price: 299,
        prepMinutes: 15,
        rating: 4.6,
        isAvailable: true,
        allergenCodes: ['soy'],
      }),
    });
    expect(dishRes.status).toBe(201);
    const createdDish = ((await dishRes.json()) as ApiResponse<DishDto>).data;
    expect(createdDish?.isAvailable).toBe(true);
    expect(createdDish?.isOrderable).toBe(false);

    // Update dish price & availability
    const priceRes = await fetch(`${baseUrl}/admin/dishes/${tempDishId}/price`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ price: 249 }),
    });
    expect(priceRes.status).toBe(200);
    expect(((await priceRes.json()) as ApiResponse<DishDto>).data?.price).toBe(249);

    const dishAvailRes = await fetch(`${baseUrl}/admin/dishes/${tempDishId}/availability`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isAvailable: false }),
    });
    expect(dishAvailRes.status).toBe(200);
    expect(((await dishAvailRes.json()) as ApiResponse<DishDto>).data?.isAvailable).toBe(false);

    // Audit log recorded admin mutations
    const auditLogs = await prisma.auditLog.findMany({
      where: { entityId: { in: [tempRestId, tempDishId, tempCatId ?? ''] } },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(4);
  }, 45_000);
});
