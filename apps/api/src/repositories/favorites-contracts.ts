import crypto from 'node:crypto';
import type { PrismaClient } from '@twiggy/database';
import type {
  FavoriteDishItemDto,
  FavoriteIdsDto,
  FavoriteRestaurantItemDto,
} from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import { dishSelect, mapDish, mapHour } from './prisma-commerce-repository.js';

export interface FavoritesListOptions {
  page: number;
  limit: number;
}

export interface FavoritesRepository {
  getFavoriteIds(userId: string): Promise<FavoriteIdsDto>;
  listFavoriteDishes(
    userId: string,
    options: FavoritesListOptions,
  ): Promise<{ items: FavoriteDishItemDto[]; total: number }>;
  dishExists(dishId: string): Promise<boolean>;
  addFavoriteDish(
    userId: string,
    dishId: string,
  ): Promise<{ item: FavoriteDishItemDto; created: boolean } | null>;
  removeFavoriteDish(userId: string, dishId: string): Promise<boolean>;
  isDishFavorite(userId: string, dishId: string): Promise<boolean>;

  listFavoriteRestaurants(
    userId: string,
    options: FavoritesListOptions,
  ): Promise<{ items: FavoriteRestaurantItemDto[]; total: number }>;
  restaurantExists(restaurantId: string): Promise<boolean>;
  addFavoriteRestaurant(
    userId: string,
    restaurantId: string,
  ): Promise<{ item: FavoriteRestaurantItemDto; created: boolean } | null>;
  removeFavoriteRestaurant(userId: string, restaurantId: string): Promise<boolean>;
  isRestaurantFavorite(userId: string, restaurantId: string): Promise<boolean>;
}

const restaurantSummarySelect = {
  id: true,
  name: true,
  city: true,
  cuisine: true,
  description: true,
  lat: true,
  lng: true,
  rating: true,
  openHoursRaw: true,
  isOpen: true,
  priceBand: true,
  categoryId: true,
  hours: {
    orderBy: { dayOfWeek: 'asc' as const },
    select: {
      dayOfWeek: true,
      openTime: true,
      closeTime: true,
      closesNextDay: true,
      isClosed: true,
    },
  },
};

export function createPrismaFavoritesRepository(prisma: PrismaClient): FavoritesRepository {
  return {
    async getFavoriteIds(userId) {
      const [dishes, restaurants] = await Promise.all([
        prisma.favoriteDish.findMany({
          where: { userId },
          select: { dishId: true },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.favoriteRestaurant.findMany({
          where: { userId },
          select: { restaurantId: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      return {
        dishIds: dishes.map((d) => d.dishId),
        restaurantIds: restaurants.map((r) => r.restaurantId),
      };
    },

    async listFavoriteDishes(userId, options) {
      const now = new Date();
      const [rows, total] = await Promise.all([
        prisma.favoriteDish.findMany({
          where: { userId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (options.page - 1) * options.limit,
          take: options.limit,
          include: { dish: { select: dishSelect } },
        }),
        prisma.favoriteDish.count({ where: { userId } }),
      ]);

      return {
        items: rows.map((row) => ({
          id: row.id,
          dishId: row.dishId,
          createdAt: row.createdAt.toISOString(),
          dish: mapDish(row.dish, now),
        })),
        total,
      };
    },

    async dishExists(dishId) {
      const row = await prisma.dish.findUnique({ where: { id: dishId }, select: { id: true } });
      return row !== null;
    },

    async addFavoriteDish(userId, dishId) {
      const now = new Date();
      const insertRes = await prisma.favoriteDish.createMany({
        data: [{ id: crypto.randomUUID(), userId, dishId }],
        skipDuplicates: true,
      });
      const row = await prisma.favoriteDish.findUnique({
        where: { userId_dishId: { userId, dishId } },
        include: { dish: { select: dishSelect } },
      });
      if (!row) return null;
      return {
        created: insertRes.count > 0,
        item: {
          id: row.id,
          dishId: row.dishId,
          createdAt: row.createdAt.toISOString(),
          dish: mapDish(row.dish, now),
        },
      };
    },

    async removeFavoriteDish(userId, dishId) {
      const result = await prisma.favoriteDish.deleteMany({
        where: { userId, dishId },
      });
      return result.count > 0;
    },

    async isDishFavorite(userId, dishId) {
      const row = await prisma.favoriteDish.findUnique({
        where: { userId_dishId: { userId, dishId } },
        select: { id: true },
      });
      return row !== null;
    },

    async listFavoriteRestaurants(userId, options) {
      const now = new Date();
      const [rows, total] = await Promise.all([
        prisma.favoriteRestaurant.findMany({
          where: { userId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (options.page - 1) * options.limit,
          take: options.limit,
          include: { restaurant: { select: restaurantSummarySelect } },
        }),
        prisma.favoriteRestaurant.count({ where: { userId } }),
      ]);

      const restaurantIds = rows.map((r) => r.restaurantId);
      const avgPreps =
        restaurantIds.length > 0
          ? await prisma.dish.groupBy({
              by: ['restaurantId'],
              where: { restaurantId: { in: restaurantIds } },
              _avg: { prepMinutes: true },
            })
          : [];
      const avgPrepMap = new Map<string, number>();
      for (const entry of avgPreps) {
        if (entry._avg.prepMinutes !== null) {
          avgPrepMap.set(entry.restaurantId, Math.round(entry._avg.prepMinutes));
        }
      }

      return {
        items: rows.map((row) => {
          const r = row.restaurant;
          const availability = evaluateRestaurantAvailability(
            r.id,
            r.isOpen,
            r.hours.map(mapHour),
            now,
          );
          return {
            id: row.id,
            restaurantId: row.restaurantId,
            createdAt: row.createdAt.toISOString(),
            restaurant: {
              id: r.id,
              name: r.name,
              city: r.city,
              cuisine: r.cuisine,
              description: r.description,
              lat: r.lat,
              lng: r.lng,
              rating: r.rating,
              openHoursRaw: r.openHoursRaw,
              isOpen: r.isOpen,
              isCurrentlyOpen: availability.isOpen,
              priceBand: r.priceBand,
              categoryId: r.categoryId,
              avgPrepMinutes: avgPrepMap.get(r.id) ?? null,
              deliveryEstimate: null,
            },
          };
        }),
        total,
      };
    },

    async restaurantExists(restaurantId) {
      const row = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { id: true },
      });
      return row !== null;
    },

    async addFavoriteRestaurant(userId, restaurantId) {
      const now = new Date();
      const insertRes = await prisma.favoriteRestaurant.createMany({
        data: [{ id: crypto.randomUUID(), userId, restaurantId }],
        skipDuplicates: true,
      });
      const row = await prisma.favoriteRestaurant.findUnique({
        where: { userId_restaurantId: { userId, restaurantId } },
        include: { restaurant: { select: restaurantSummarySelect } },
      });
      if (!row) return null;
      const avgPrep = await prisma.dish.aggregate({
        where: { restaurantId },
        _avg: { prepMinutes: true },
      });
      const r = row.restaurant;
      const availability = evaluateRestaurantAvailability(
        r.id,
        r.isOpen,
        r.hours.map(mapHour),
        now,
      );
      return {
        created: insertRes.count > 0,
        item: {
          id: row.id,
          restaurantId: row.restaurantId,
          createdAt: row.createdAt.toISOString(),
          restaurant: {
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHoursRaw: r.openHoursRaw,
            isOpen: r.isOpen,
            isCurrentlyOpen: availability.isOpen,
            priceBand: r.priceBand,
            categoryId: r.categoryId,
            avgPrepMinutes:
              avgPrep._avg.prepMinutes !== null ? Math.round(avgPrep._avg.prepMinutes) : null,
            deliveryEstimate: null,
          },
        },
      };
    },

    async removeFavoriteRestaurant(userId, restaurantId) {
      const result = await prisma.favoriteRestaurant.deleteMany({
        where: { userId, restaurantId },
      });
      return result.count > 0;
    },

    async isRestaurantFavorite(userId, restaurantId) {
      const row = await prisma.favoriteRestaurant.findUnique({
        where: { userId_restaurantId: { userId, restaurantId } },
        select: { id: true },
      });
      return row !== null;
    },
  };
}
