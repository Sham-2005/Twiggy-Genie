import type { Prisma, PrismaClient } from '@twiggy/database';
import type {
  DishDto,
  FoodCategoryDto,
  PaginatedResponse,
  PaginationMeta,
  RestaurantDetailDto,
  RestaurantHourDto,
  RestaurantSummaryDto,
} from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import { calculateDistanceKm, estimateDelivery } from '../commerce/geo.js';
import type {
  AdminCommerceRepository,
  CommerceRepository,
  CreateCategoryInput,
  CreateDishInput,
  CreateRestaurantInput,
  DishQueryParams,
  RestaurantQueryParams,
  UpdateCategoryInput,
  UpdateDishInput,
  UpdateRestaurantInput,
} from './commerce-contracts.js';

const ALLERGEN_DISCLAIMER =
  'Allergen records reflect catalog data only and are not lab-certified allergen-free. Confirm with the restaurant for severe allergies.';

function buildPagination(page: number, limit: number, total: number): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}

export function mapHour(h: {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  closesNextDay: boolean;
  isClosed: boolean;
}): RestaurantHourDto {
  return {
    dayOfWeek: h.dayOfWeek,
    openTime: h.openTime,
    closeTime: h.closeTime,
    closesNextDay: h.closesNextDay,
    isClosed: h.isClosed,
  };
}

function parseHoursRaw(raw: string): RestaurantHourDto[] {
  const match = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(raw.trim());
  if (!match?.[1] || !match[2]) return [];
  const openTime = match[1];
  const closeTime = match[2];
  const closesNextDay = closeTime <= openTime;
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    openTime,
    closeTime,
    closesNextDay,
    isClosed: false,
  }));
}

export const dishSelect = {
  id: true,
  restaurantId: true,
  categoryId: true,
  name: true,
  description: true,
  imageUrl: true,
  vegType: true,
  jainFriendly: true,
  spiceLevel: true,
  price: true,
  prepMinutes: true,
  rating: true,
  isAvailable: true,
  restaurant: {
    select: {
      name: true,
      city: true,
      cuisine: true,
      isOpen: true,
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
    },
  },
  ingredients: {
    orderBy: { name: 'asc' as const },
    select: { name: true, isOptional: true, isAllergenSource: true },
  },
  allergens: {
    select: {
      allergy: {
        select: { code: true, label: true },
      },
    },
  },
} satisfies Prisma.DishSelect;

type SelectedDish = Prisma.DishGetPayload<{ select: typeof dishSelect }>;

export function mapDish(row: SelectedDish, now: Date): DishDto {
  const availability = evaluateRestaurantAvailability(
    row.restaurantId,
    row.restaurant.isOpen,
    row.restaurant.hours.map(mapHour),
    now,
  );
  const allergens = row.allergens
    .map((entry) => ({ code: entry.allergy.code, label: entry.allergy.label }))
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    id: row.id,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurant.name,
    restaurantCity: row.restaurant.city,
    restaurantCuisine: row.restaurant.cuisine,
    categoryId: row.categoryId,
    name: row.name,
    description: row.description,
    imageUrl: row.imageUrl,
    price: row.price,
    currency: 'INR',
    vegType: row.vegType,
    jainFriendly: row.jainFriendly,
    spiceLevel: row.spiceLevel,
    prepMinutes: row.prepMinutes,
    rating: row.rating,
    isAvailable: row.isAvailable,
    isOrderable: row.isAvailable && availability.isOpen,
    ingredients: row.ingredients,
    allergens,
    allergenDataSource: 'catalog-record',
    allergenDisclaimer: ALLERGEN_DISCLAIMER,
  };
}

export function createPrismaCommerceRepository(prisma: PrismaClient): CommerceRepository {
  return {
    async listRestaurants(
      params: RestaurantQueryParams,
    ): Promise<PaginatedResponse<RestaurantSummaryDto>> {
      const now = params.now ?? new Date();
      const where: Prisma.RestaurantWhereInput = {};

      if (params.city) {
        where.city = { equals: params.city, mode: 'insensitive' };
      }
      if (params.cuisine) {
        where.cuisine = { contains: params.cuisine, mode: 'insensitive' };
      }
      if (params.minRating !== undefined) {
        where.rating = { gte: params.minRating };
      }
      if (params.priceBand !== undefined) {
        where.priceBand = params.priceBand;
      } else if (params.minPriceBand !== undefined || params.maxPriceBand !== undefined) {
        where.priceBand = {
          ...(params.minPriceBand !== undefined ? { gte: params.minPriceBand } : {}),
          ...(params.maxPriceBand !== undefined ? { lte: params.maxPriceBand } : {}),
        };
      }
      if (params.availableOnly) {
        where.isOpen = true;
      }
      if (params.q) {
        where.OR = [
          { name: { contains: params.q, mode: 'insensitive' } },
          { cuisine: { contains: params.q, mode: 'insensitive' } },
        ];
      }
      if (params.vegOnly || params.jainOnly) {
        where.dishes = {
          some: {
            ...(params.vegOnly ? { vegType: 'VEG' } : {}),
            ...(params.jainOnly ? { jainFriendly: true } : {}),
          },
        };
      }

      const hasCoords = params.lat !== undefined && params.lng !== undefined;
      const needsInMemoryFilterOrSort =
        params.availableOnly === true ||
        params.maxDeliveryMinutes !== undefined ||
        params.maxDistanceKm !== undefined ||
        (hasCoords && params.sortBy === 'distance');

      const orderBy: Prisma.RestaurantOrderByWithRelationInput =
        params.sortBy === 'name'
          ? { name: params.sortOrder }
          : params.sortBy === 'priceBand'
            ? { priceBand: params.sortOrder }
            : { rating: params.sortOrder };

      const [rows, avgPreps] = await Promise.all([
        prisma.restaurant.findMany({
          where,
          orderBy,
          ...(needsInMemoryFilterOrSort
            ? {}
            : { skip: (params.page - 1) * params.limit, take: params.limit }),
          select: {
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
              orderBy: { dayOfWeek: 'asc' },
              select: {
                dayOfWeek: true,
                openTime: true,
                closeTime: true,
                closesNextDay: true,
                isClosed: true,
              },
            },
          },
        }),
        prisma.dish.groupBy({
          by: ['restaurantId'],
          _avg: { prepMinutes: true },
        }),
      ]);

      const avgPrepByRestaurant = new Map<string, number>();
      for (const entry of avgPreps) {
        if (entry._avg.prepMinutes !== null) {
          avgPrepByRestaurant.set(entry.restaurantId, Math.round(entry._avg.prepMinutes));
        }
      }

      let mapped: RestaurantSummaryDto[] = rows.map((row) => {
        const availability = evaluateRestaurantAvailability(
          row.id,
          row.isOpen,
          row.hours.map(mapHour),
          now,
        );
        const avgPrep = avgPrepByRestaurant.get(row.id) ?? null;
        const deliveryEstimate =
          hasCoords && params.lat !== undefined && params.lng !== undefined
            ? estimateDelivery(
                avgPrep ?? 20,
                calculateDistanceKm(params.lat, params.lng, row.lat, row.lng),
              )
            : null;

        return {
          id: row.id,
          name: row.name,
          city: row.city,
          cuisine: row.cuisine,
          description: row.description,
          lat: row.lat,
          lng: row.lng,
          rating: row.rating,
          openHoursRaw: row.openHoursRaw,
          isOpen: row.isOpen,
          isCurrentlyOpen: availability.isOpen,
          priceBand: row.priceBand,
          categoryId: row.categoryId,
          avgPrepMinutes: avgPrep,
          deliveryEstimate,
        };
      });

      if (needsInMemoryFilterOrSort) {
        if (params.availableOnly) {
          mapped = mapped.filter((r) => r.isCurrentlyOpen);
        }
        if (params.maxDistanceKm !== undefined) {
          mapped = mapped.filter(
            (r) =>
              r.deliveryEstimate !== null &&
              r.deliveryEstimate.distanceKm <= (params.maxDistanceKm ?? Infinity),
          );
        }
        if (params.maxDeliveryMinutes !== undefined) {
          const maxMins = params.maxDeliveryMinutes;
          mapped = mapped.filter((r) => {
            const estimate = r.deliveryEstimate?.estimatedDeliveryMinutes ?? r.avgPrepMinutes;
            return estimate !== null && estimate <= maxMins;
          });
        }
        if (hasCoords && params.sortBy === 'distance') {
          mapped.sort((a, b) => {
            const da = a.deliveryEstimate?.distanceKm ?? Infinity;
            const db = b.deliveryEstimate?.distanceKm ?? Infinity;
            return params.sortOrder === 'desc' ? db - da : da - db;
          });
        }
        const total = mapped.length;
        const start = (params.page - 1) * params.limit;
        return {
          items: mapped.slice(start, start + params.limit),
          pagination: buildPagination(params.page, params.limit, total),
        };
      }

      const total = await prisma.restaurant.count({ where });
      return {
        items: mapped,
        pagination: buildPagination(params.page, params.limit, total),
      };
    },

    async getRestaurantById(
      restaurantId: string,
      coords?: { lat: number; lng: number },
      now: Date = new Date(),
    ): Promise<RestaurantDetailDto | null> {
      const row = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: {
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
            orderBy: { dayOfWeek: 'asc' },
            select: {
              dayOfWeek: true,
              openTime: true,
              closeTime: true,
              closesNextDay: true,
              isClosed: true,
            },
          },
          _count: { select: { dishes: true } },
        },
      });
      if (!row) return null;

      const avg = await prisma.dish.aggregate({
        where: { restaurantId },
        _avg: { prepMinutes: true },
      });
      const avgPrep = avg._avg.prepMinutes !== null ? Math.round(avg._avg.prepMinutes) : null;
      const hours = row.hours.map(mapHour);
      const availability = evaluateRestaurantAvailability(row.id, row.isOpen, hours, now);
      const deliveryEstimate = coords
        ? estimateDelivery(
            avgPrep ?? 20,
            calculateDistanceKm(coords.lat, coords.lng, row.lat, row.lng),
          )
        : null;

      return {
        id: row.id,
        name: row.name,
        city: row.city,
        cuisine: row.cuisine,
        description: row.description,
        lat: row.lat,
        lng: row.lng,
        rating: row.rating,
        openHoursRaw: row.openHoursRaw,
        isOpen: row.isOpen,
        isCurrentlyOpen: availability.isOpen,
        priceBand: row.priceBand,
        categoryId: row.categoryId,
        avgPrepMinutes: avgPrep,
        deliveryEstimate,
        hours,
        availability,
        dishCount: row._count.dishes,
      };
    },

    async getRestaurantHours(
      restaurantId: string,
    ): Promise<{ isOpen: boolean; hours: RestaurantHourDto[] } | null> {
      const row = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: {
          isOpen: true,
          hours: {
            orderBy: { dayOfWeek: 'asc' },
            select: {
              dayOfWeek: true,
              openTime: true,
              closeTime: true,
              closesNextDay: true,
              isClosed: true,
            },
          },
        },
      });
      if (!row) return null;
      return { isOpen: row.isOpen, hours: row.hours.map(mapHour) };
    },

    async listDishes(params: DishQueryParams): Promise<PaginatedResponse<DishDto>> {
      const now = params.now ?? new Date();
      const where: Prisma.DishWhereInput = {};

      if (params.restaurantId) {
        where.restaurantId = params.restaurantId;
      }
      if (params.q) {
        where.OR = [
          { name: { contains: params.q, mode: 'insensitive' } },
          { description: { contains: params.q, mode: 'insensitive' } },
        ];
      }
      if (params.city || params.cuisine || params.availableOnly) {
        where.restaurant = {
          ...(params.city ? { city: { equals: params.city, mode: 'insensitive' } } : {}),
          ...(params.cuisine ? { cuisine: { contains: params.cuisine, mode: 'insensitive' } } : {}),
          ...(params.availableOnly ? { isOpen: true } : {}),
        };
      }
      if (params.category) {
        where.OR = [
          ...(where.OR ?? []),
          { categoryId: params.category },
          { category: { slug: { equals: params.category, mode: 'insensitive' } } },
        ];
        // When both q and category are supplied, keep both conditions via AND.
        if (params.q) {
          delete where.OR;
          where.AND = [
            {
              OR: [
                { name: { contains: params.q, mode: 'insensitive' } },
                { description: { contains: params.q, mode: 'insensitive' } },
              ],
            },
            {
              OR: [
                { categoryId: params.category },
                { category: { slug: { equals: params.category, mode: 'insensitive' } } },
              ],
            },
          ];
        }
      }
      if (params.minPrice !== undefined || params.maxPrice !== undefined) {
        where.price = {
          ...(params.minPrice !== undefined ? { gte: params.minPrice } : {}),
          ...(params.maxPrice !== undefined ? { lte: params.maxPrice } : {}),
        };
      }
      if (params.minRating !== undefined) {
        where.rating = { gte: params.minRating };
      }
      if (params.vegType) {
        where.vegType = params.vegType;
      }
      if (params.jainFriendly !== undefined) {
        where.jainFriendly = params.jainFriendly;
      }
      if (params.minSpiceLevel !== undefined || params.maxSpiceLevel !== undefined) {
        where.spiceLevel = {
          ...(params.minSpiceLevel !== undefined ? { gte: params.minSpiceLevel } : {}),
          ...(params.maxSpiceLevel !== undefined ? { lte: params.maxSpiceLevel } : {}),
        };
      }
      if (params.availableOnly) {
        where.isAvailable = true;
      }
      if (params.excludeAllergens && params.excludeAllergens.length > 0) {
        const normalized = params.excludeAllergens.map((c) => c.trim().toLowerCase());
        where.NOT = {
          allergens: {
            some: {
              allergy: {
                code: { in: normalized },
              },
            },
          },
        };
      }

      const orderBy: Prisma.DishOrderByWithRelationInput =
        params.sortBy === 'price'
          ? { price: params.sortOrder }
          : params.sortBy === 'prepMinutes'
            ? { prepMinutes: params.sortOrder }
            : params.sortBy === 'name'
              ? { name: params.sortOrder }
              : { rating: params.sortOrder };

      const [rows, total] = await Promise.all([
        prisma.dish.findMany({
          where,
          orderBy,
          skip: (params.page - 1) * params.limit,
          take: params.limit,
          select: dishSelect,
        }),
        prisma.dish.count({ where }),
      ]);

      return {
        items: rows.map((row) => mapDish(row, now)),
        pagination: buildPagination(params.page, params.limit, total),
      };
    },

    async getDishById(dishId: string, now: Date = new Date()): Promise<DishDto | null> {
      const row = await prisma.dish.findUnique({
        where: { id: dishId },
        select: dishSelect,
      });
      return row ? mapDish(row, now) : null;
    },

    async getDishAvailabilityContext(dishId: string) {
      const row = await prisma.dish.findUnique({
        where: { id: dishId },
        select: {
          id: true,
          restaurantId: true,
          isAvailable: true,
          restaurant: {
            select: {
              isOpen: true,
              hours: {
                orderBy: { dayOfWeek: 'asc' },
                select: {
                  dayOfWeek: true,
                  openTime: true,
                  closeTime: true,
                  closesNextDay: true,
                  isClosed: true,
                },
              },
            },
          },
        },
      });
      if (!row) return null;

      return {
        dishId: row.id,
        restaurantId: row.restaurantId,
        dishAvailable: row.isAvailable,
        restaurantIsOpenFlag: row.restaurant.isOpen,
        hours: row.restaurant.hours.map(mapHour),
      };
    },

    async listCategories(): Promise<FoodCategoryDto[]> {
      const rows = await prisma.foodCategory.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          _count: { select: { restaurants: true, dishes: true } },
        },
      });
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description,
        restaurantCount: row._count.restaurants,
        dishCount: row._count.dishes,
      }));
    },
  };
}

export function createPrismaAdminCommerceRepository(
  prisma: PrismaClient,
  commerceRepo: CommerceRepository,
): AdminCommerceRepository {
  return {
    async createRestaurant(input: CreateRestaurantInput): Promise<RestaurantDetailDto> {
      const hours = input.hours ?? parseHoursRaw(input.openHoursRaw);

      await prisma.$transaction(async (tx) => {
        await tx.restaurant.create({
          data: {
            id: input.id,
            name: input.name,
            city: input.city,
            cuisine: input.cuisine,
            description: input.description,
            lat: input.lat,
            lng: input.lng,
            rating: input.rating,
            openHoursRaw: input.openHoursRaw,
            isOpen: input.isOpen,
            priceBand: input.priceBand,
            categoryId: input.categoryId ?? null,
          },
        });
        if (hours.length > 0) {
          await tx.restaurantHour.createMany({
            data: hours.map((h) => ({ restaurantId: input.id, ...h })),
            skipDuplicates: true,
          });
        }
      });

      const created = await commerceRepo.getRestaurantById(input.id);
      if (!created) throw new Error('Failed to load created restaurant.');
      return created;
    },

    async updateRestaurant(
      restaurantId: string,
      input: UpdateRestaurantInput,
    ): Promise<RestaurantDetailDto | null> {
      const existing = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { id: true },
      });
      if (!existing) return null;

      const data: Prisma.RestaurantUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.city !== undefined) data.city = input.city;
      if (input.cuisine !== undefined) data.cuisine = input.cuisine;
      if (input.description !== undefined) data.description = input.description;
      if (input.lat !== undefined) data.lat = input.lat;
      if (input.lng !== undefined) data.lng = input.lng;
      if (input.rating !== undefined) data.rating = input.rating;
      if (input.openHoursRaw !== undefined) data.openHoursRaw = input.openHoursRaw;
      if (input.isOpen !== undefined) data.isOpen = input.isOpen;
      if (input.priceBand !== undefined) data.priceBand = input.priceBand;
      if (input.categoryId !== undefined) {
        data.category =
          input.categoryId === null ? { disconnect: true } : { connect: { id: input.categoryId } };
      }

      await prisma.restaurant.update({ where: { id: restaurantId }, data });
      return commerceRepo.getRestaurantById(restaurantId);
    },

    async updateRestaurantAvailability(
      restaurantId: string,
      isOpen: boolean,
      hours?: RestaurantHourDto[],
    ): Promise<RestaurantDetailDto | null> {
      const existing = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { id: true },
      });
      if (!existing) return null;

      await prisma.$transaction(async (tx) => {
        await tx.restaurant.update({
          where: { id: restaurantId },
          data: { isOpen },
        });
        if (hours && hours.length > 0) {
          for (const h of hours) {
            await tx.restaurantHour.upsert({
              where: {
                restaurantId_dayOfWeek: { restaurantId, dayOfWeek: h.dayOfWeek },
              },
              update: {
                openTime: h.openTime,
                closeTime: h.closeTime,
                closesNextDay: h.closesNextDay,
                isClosed: h.isClosed,
              },
              create: { restaurantId, ...h },
            });
          }
        }
      });

      return commerceRepo.getRestaurantById(restaurantId);
    },

    async createDish(input: CreateDishInput): Promise<DishDto> {
      await prisma.$transaction(async (tx) => {
        await tx.dish.create({
          data: {
            id: input.id,
            restaurantId: input.restaurantId,
            categoryId: input.categoryId ?? null,
            name: input.name,
            description: input.description ?? null,
            imageUrl: input.imageUrl ?? null,
            vegType: input.vegType,
            jainFriendly: input.jainFriendly,
            spiceLevel: input.spiceLevel,
            price: input.price,
            prepMinutes: input.prepMinutes,
            rating: input.rating,
            isAvailable: input.isAvailable,
          },
        });
        if (input.allergenCodes && input.allergenCodes.length > 0) {
          const allergies = await tx.allergy.findMany({
            where: { code: { in: input.allergenCodes.map((c) => c.toLowerCase()) } },
            select: { id: true },
          });
          if (allergies.length > 0) {
            await tx.dishAllergen.createMany({
              data: allergies.map((a) => ({ dishId: input.id, allergyId: a.id })),
              skipDuplicates: true,
            });
          }
        }
        if (input.ingredients && input.ingredients.length > 0) {
          await tx.dishIngredient.createMany({
            data: input.ingredients.map((ing) => ({
              dishId: input.id,
              name: ing.name,
              isOptional: ing.isOptional ?? false,
              isAllergenSource: ing.isAllergenSource ?? false,
            })),
            skipDuplicates: true,
          });
        }
      });

      const created = await commerceRepo.getDishById(input.id);
      if (!created) throw new Error('Failed to load created dish.');
      return created;
    },

    async updateDish(dishId: string, input: UpdateDishInput): Promise<DishDto | null> {
      const existing = await prisma.dish.findUnique({
        where: { id: dishId },
        select: { id: true },
      });
      if (!existing) return null;

      const data: Prisma.DishUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description;
      if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl;
      if (input.vegType !== undefined) data.vegType = input.vegType;
      if (input.jainFriendly !== undefined) data.jainFriendly = input.jainFriendly;
      if (input.spiceLevel !== undefined) data.spiceLevel = input.spiceLevel;
      if (input.price !== undefined) data.price = input.price;
      if (input.prepMinutes !== undefined) data.prepMinutes = input.prepMinutes;
      if (input.rating !== undefined) data.rating = input.rating;
      if (input.isAvailable !== undefined) data.isAvailable = input.isAvailable;
      if (input.categoryId !== undefined) {
        data.category =
          input.categoryId === null ? { disconnect: true } : { connect: { id: input.categoryId } };
      }

      await prisma.dish.update({ where: { id: dishId }, data });
      return commerceRepo.getDishById(dishId);
    },

    async createCategory(input: CreateCategoryInput): Promise<FoodCategoryDto> {
      const row = await prisma.foodCategory.create({
        data: {
          slug: input.slug,
          name: input.name,
          description: input.description ?? null,
        },
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          _count: { select: { restaurants: true, dishes: true } },
        },
      });
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description,
        restaurantCount: row._count.restaurants,
        dishCount: row._count.dishes,
      };
    },

    async updateCategory(
      categoryId: string,
      input: UpdateCategoryInput,
    ): Promise<FoodCategoryDto | null> {
      const existing = await prisma.foodCategory.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });
      if (!existing) return null;

      const data: Prisma.FoodCategoryUpdateInput = {};
      if (input.slug !== undefined) data.slug = input.slug;
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description;

      const row = await prisma.foodCategory.update({
        where: { id: categoryId },
        data,
        select: {
          id: true,
          slug: true,
          name: true,
          description: true,
          _count: { select: { restaurants: true, dishes: true } },
        },
      });
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description,
        restaurantCount: row._count.restaurants,
        dishCount: row._count.dishes,
      };
    },

    async deleteCategory(categoryId: string): Promise<boolean> {
      const result = await prisma.foodCategory.deleteMany({
        where: { id: categoryId },
      });
      return result.count > 0;
    },
  };
}
