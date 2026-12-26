import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ApiResponse,
  DishDto,
  FavoriteDishItemDto,
  FavoriteIdsDto,
  FavoriteRestaurantItemDto,
  FavoriteStatusDto,
  PaginatedResponse,
  RestaurantSummaryDto,
} from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import type { ApiRepositories, StoredUser } from '../../apps/api/src/repositories/contracts.js';
import type { FavoritesRepository } from '../../apps/api/src/repositories/favorites-contracts.js';
import { signAccessToken, type JwtConfig } from '../../apps/api/src/security/jwt.js';
import { FavoritesService } from '../../apps/api/src/services/favorites.service.js';

function makeDishDto(id: string, overrides?: Partial<DishDto>): DishDto {
  return {
    id,
    restaurantId: 'R001',
    restaurantName: 'Spice Garden',
    restaurantCity: 'Bengaluru',
    restaurantCuisine: 'South Indian',
    categoryId: null,
    name: `Dish ${id}`,
    description: 'Freshly prepared',
    imageUrl: null,
    price: 240,
    currency: 'INR',
    vegType: 'VEG',
    jainFriendly: false,
    spiceLevel: 2,
    prepMinutes: 15,
    rating: 4.5,
    isAvailable: true,
    isOrderable: true,
    ingredients: [],
    allergens: [],
    allergenDataSource: 'catalog-record',
    allergenDisclaimer: 'Catalog records only.',
    ...overrides,
  };
}

function makeRestaurantDto(
  id: string,
  overrides?: Partial<RestaurantSummaryDto>,
): RestaurantSummaryDto {
  return {
    id,
    name: `Kitchen ${id}`,
    city: 'Bengaluru',
    cuisine: 'South Indian',
    description: 'Authentic flavors',
    lat: 12.97,
    lng: 77.59,
    rating: 4.6,
    openHoursRaw: '08:00-23:00',
    isOpen: true,
    isCurrentlyOpen: true,
    priceBand: 2,
    categoryId: null,
    avgPrepMinutes: 18,
    deliveryEstimate: null,
    ...overrides,
  };
}

function createInMemoryFavoritesRepository() {
  const catalogDishes = new Map<string, DishDto>([
    ['D0001', makeDishDto('D0001')],
    ['D0002', makeDishDto('D0002', { isAvailable: false, isOrderable: false })],
    ['D0003', makeDishDto('D0003')],
  ]);
  const catalogRestaurants = new Map<string, RestaurantSummaryDto>([
    ['R001', makeRestaurantDto('R001')],
    ['R002', makeRestaurantDto('R002', { isOpen: false, isCurrentlyOpen: false })],
  ]);

  const favDishes = new Map<
    string,
    { id: string; userId: string; dishId: string; createdAt: Date }
  >();
  const favRestaurants = new Map<
    string,
    { id: string; userId: string; restaurantId: string; createdAt: Date }
  >();

  const repo: FavoritesRepository = {
    getFavoriteIds: async (userId) =>
      Promise.resolve({
        dishIds: [...favDishes.values()].filter((r) => r.userId === userId).map((r) => r.dishId),
        restaurantIds: [...favRestaurants.values()]
          .filter((r) => r.userId === userId)
          .map((r) => r.restaurantId),
      }),
    listFavoriteDishes: async (userId, options) => {
      const filtered = [...favDishes.values()]
        .filter((r) => r.userId === userId && catalogDishes.has(r.dishId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const start = (options.page - 1) * options.limit;
      const slice = filtered.slice(start, start + options.limit);
      return Promise.resolve({
        total: filtered.length,
        items: slice.map((r) => ({
          id: r.id,
          dishId: r.dishId,
          createdAt: r.createdAt.toISOString(),
          dish: catalogDishes.get(r.dishId) ?? makeDishDto(r.dishId),
        })),
      });
    },
    dishExists: async (dishId) => Promise.resolve(catalogDishes.has(dishId)),
    addFavoriteDish: async (userId, dishId) => {
      const dish = catalogDishes.get(dishId);
      if (!dish) return Promise.resolve(null);
      const key = `${userId}:${dishId}`;
      const existing = favDishes.get(key);
      if (existing) {
        return Promise.resolve({
          created: false,
          item: {
            id: existing.id,
            dishId,
            createdAt: existing.createdAt.toISOString(),
            dish,
          },
        });
      }
      const record = {
        id: crypto.randomUUID(),
        userId,
        dishId,
        createdAt: new Date(Date.now() + favDishes.size),
      };
      favDishes.set(key, record);
      return Promise.resolve({
        created: true,
        item: {
          id: record.id,
          dishId,
          createdAt: record.createdAt.toISOString(),
          dish,
        },
      });
    },
    removeFavoriteDish: async (userId, dishId) =>
      Promise.resolve(favDishes.delete(`${userId}:${dishId}`)),
    isDishFavorite: async (userId, dishId) => Promise.resolve(favDishes.has(`${userId}:${dishId}`)),

    listFavoriteRestaurants: async (userId, options) => {
      const filtered = [...favRestaurants.values()]
        .filter((r) => r.userId === userId && catalogRestaurants.has(r.restaurantId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const start = (options.page - 1) * options.limit;
      const slice = filtered.slice(start, start + options.limit);
      return Promise.resolve({
        total: filtered.length,
        items: slice.map((r) => ({
          id: r.id,
          restaurantId: r.restaurantId,
          createdAt: r.createdAt.toISOString(),
          restaurant: catalogRestaurants.get(r.restaurantId) ?? makeRestaurantDto(r.restaurantId),
        })),
      });
    },
    restaurantExists: async (restaurantId) => Promise.resolve(catalogRestaurants.has(restaurantId)),
    addFavoriteRestaurant: async (userId, restaurantId) => {
      const restaurant = catalogRestaurants.get(restaurantId);
      if (!restaurant) return Promise.resolve(null);
      const key = `${userId}:${restaurantId}`;
      const existing = favRestaurants.get(key);
      if (existing) {
        return Promise.resolve({
          created: false,
          item: {
            id: existing.id,
            restaurantId,
            createdAt: existing.createdAt.toISOString(),
            restaurant,
          },
        });
      }
      const record = {
        id: crypto.randomUUID(),
        userId,
        restaurantId,
        createdAt: new Date(Date.now() + favRestaurants.size),
      };
      favRestaurants.set(key, record);
      return Promise.resolve({
        created: true,
        item: {
          id: record.id,
          restaurantId,
          createdAt: record.createdAt.toISOString(),
          restaurant,
        },
      });
    },
    removeFavoriteRestaurant: async (userId, restaurantId) =>
      Promise.resolve(favRestaurants.delete(`${userId}:${restaurantId}`)),
    isRestaurantFavorite: async (userId, restaurantId) =>
      Promise.resolve(favRestaurants.has(`${userId}:${restaurantId}`)),
  };

  return { repo };
}

function createMinimalAuthRepos(): ApiRepositories {
  const users = new Map<string, StoredUser>([
    [
      'user-a',
      {
        id: 'user-a',
        email: 'a@twiggy.local',
        passwordHash: 'unused',
        role: 'CUSTOMER',
        isActive: true,
        createdAt: new Date(),
        lastLoginAt: null,
      },
    ],
    [
      'user-b',
      {
        id: 'user-b',
        email: 'b@twiggy.local',
        passwordHash: 'unused',
        role: 'CUSTOMER',
        isActive: true,
        createdAt: new Date(),
        lastLoginAt: null,
      },
    ],
  ]);
  return {
    auth: {
      findUserByEmail: () => Promise.resolve(null),
      findUserById: (id) => Promise.resolve(users.get(id) ?? null),
      createUserWithProfile: () => Promise.reject(new Error('not used')),
      updateLastLogin: () => Promise.resolve(),
      updatePasswordHash: () => Promise.resolve(),
      anonymizeAndDeactivateUser: () => Promise.resolve(),
      createRefreshToken: () => Promise.reject(new Error('not used')),
      findRefreshTokenByHash: () => Promise.resolve(null),
      revokeRefreshToken: () => Promise.resolve(),
      revokeAllUserRefreshTokens: () => Promise.resolve(),
    },
    users: {
      getProfileByUserId: () => Promise.resolve(null),
      updateProfileByUserId: () => Promise.resolve(null),
      replaceDietaryPreferences: () => Promise.resolve(null),
      replaceAllergies: () => Promise.resolve(null),
      listAddressesByUserId: () => Promise.resolve([]),
      findAddressByIdForUser: () => Promise.resolve(null),
      createAddressForUser: () => Promise.reject(new Error('not used')),
      updateAddressForUser: () => Promise.resolve(null),
      deleteAddressForUser: () => Promise.resolve(false),
    },
    preferences: {
      listDietaryPreferences: () => Promise.resolve([]),
      listAllergies: () => Promise.resolve([]),
      findDietaryPreferencesByCodes: () => Promise.resolve([]),
      findAllergiesByCodes: () => Promise.resolve([]),
    },
    audit: {
      record: () => Promise.resolve(),
      listRecent: () => Promise.resolve([]),
    },
  };
}

const JWT_CONFIG: JwtConfig = {
  accessSecret: 'test-access-secret-value-at-least-32-chars',
  refreshSecret: 'test-refresh-secret-value-at-least-32-chars',
  issuer: 'twiggy-test',
  audience: 'twiggy-test-api',
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
};

describe('Phase 8.10 — Favorites & Saved Foods API', () => {
  let server: Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server?.close(() => {
          resolve();
        });
      });
      server = null;
    }
  });

  async function startServer() {
    const onChanged = vi.fn<(userId: string) => void>();
    const { repo } = createInMemoryFavoritesRepository();
    const service = new FavoritesService(repo, onChanged);
    const app = createApp(loadEnv(), {
      repositories: createMinimalAuthRepos(),
      jwtConfig: JWT_CONFIG,
      favoritesService: service,
    });

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/favorites`;

    const tokenA = await signAccessToken(
      { id: 'user-a', email: 'a@twiggy.local', role: 'CUSTOMER' },
      JWT_CONFIG,
    );
    const tokenB = await signAccessToken(
      { id: 'user-b', email: 'b@twiggy.local', role: 'CUSTOMER' },
      JWT_CONFIG,
    );

    return { baseUrl, tokenA, tokenB, onChanged };
  }

  it('requires authentication on all favorites endpoints', async () => {
    const { baseUrl } = await startServer();

    expect((await fetch(`${baseUrl}/ids`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/dishes`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/dishes/D0001`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${baseUrl}/dishes/D0001/status`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/restaurants`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/restaurants/R001`, { method: 'POST' })).status).toBe(401);
  });

  it('handles add, duplicate prevention, unavailable items, pagination, validation, and user isolation', async () => {
    const { baseUrl, tokenA, tokenB, onChanged } = await startServer();

    // Nonexistent / invalid IDs
    expect(
      (
        await fetch(`${baseUrl}/dishes/D9999`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/dishes/bad!id`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).status,
    ).toBe(400);

    // Add dish D0001 (201) and repeat (200 idempotent, no duplicate)
    const add1 = await fetch(`${baseUrl}/dishes/D0001`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(add1.status).toBe(201);
    const add1Body = (await add1.json()) as ApiResponse<FavoriteDishItemDto>;
    expect(add1Body.data?.dishId).toBe('D0001');

    const addDup = await fetch(`${baseUrl}/dishes/D0001`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(addDup.status).toBe(200);

    // Add unavailable dish D0002 & dish D0003 for pagination
    await fetch(`${baseUrl}/dishes/D0002`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    await fetch(`${baseUrl}/dishes/D0003`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });

    // Pagination check (limit=2 -> 2 items, total 3, hasNextPage=true)
    const listRes = await fetch(`${baseUrl}/dishes?page=1&limit=2`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const listBody = (await listRes.json()) as ApiResponse<PaginatedResponse<FavoriteDishItemDto>>;
    expect(listRes.status).toBe(200);
    expect(listBody.data?.items).toHaveLength(2);
    expect(listBody.data?.pagination).toMatchObject({
      total: 3,
      totalPages: 2,
      hasNextPage: true,
    });

    // Unavailable dish still surfaces cleanly with live flags
    const fullList = (await (
      await fetch(`${baseUrl}/dishes?page=1&limit=10`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<PaginatedResponse<FavoriteDishItemDto>>;
    const unavailable = fullList.data?.items.find((i) => i.dishId === 'D0002');
    expect(unavailable?.dish.isAvailable).toBe(false);
    expect(unavailable?.dish.isOrderable).toBe(false);

    // Status & User B isolation
    const statusA = (await (
      await fetch(`${baseUrl}/dishes/D0001/status`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<FavoriteStatusDto>;
    expect(statusA.data?.isFavorite).toBe(true);

    const statusB = (await (
      await fetch(`${baseUrl}/dishes/D0001/status`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    ).json()) as ApiResponse<FavoriteStatusDto>;
    expect(statusB.data?.isFavorite).toBe(false);

    // User B deleting D0001 must NOT remove User A's favorite
    const delB = (await (
      await fetch(`${baseUrl}/dishes/D0001`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    ).json()) as ApiResponse<{ removed: boolean }>;
    expect(delB.data?.removed).toBe(false);

    const idsA = (await (
      await fetch(`${baseUrl}/ids`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<FavoriteIdsDto>;
    expect(idsA.data?.dishIds).toContain('D0001');

    // Restaurants add/duplicate/status/remove
    const addRest = await fetch(`${baseUrl}/restaurants/R002`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(addRest.status).toBe(201);
    const addRestDup = await fetch(`${baseUrl}/restaurants/R002`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(addRestDup.status).toBe(200);

    const restList = (await (
      await fetch(`${baseUrl}/restaurants`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<PaginatedResponse<FavoriteRestaurantItemDto>>;
    expect(restList.data?.items).toHaveLength(1);
    expect(restList.data?.items[0]?.restaurant.isCurrentlyOpen).toBe(false);

    const remRest = (await (
      await fetch(`${baseUrl}/restaurants/R002`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<{ removed: boolean }>;
    expect(remRest.data?.removed).toBe(true);
    expect(onChanged).toHaveBeenCalledWith('user-a');
  });
});
