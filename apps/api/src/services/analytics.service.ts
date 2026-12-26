import type { PrismaClient } from '@twiggy/database';
import {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  UserScopedRecommendationCache,
  computePreferenceConfidence,
  type PreferenceConfidenceLevel,
} from '@twiggy/recommendation-engine';
import {
  HTTP_STATUS,
  type AnalyticsCuisinesDto,
  type AnalyticsDateRangeDto,
  type AnalyticsInsightsDto,
  type AnalyticsNamedCountDto,
  type AnalyticsOrdersDto,
  type AnalyticsOverviewDto,
  type AnalyticsPreferencesDto,
  type AnalyticsRangePreset,
  type AnalyticsSpendingBucketDto,
  type AnalyticsSpendingDto,
  type AnalyticsTimeBucketDto,
  type PersonalInsightDto,
  type PersonalizationExplanationsDto,
  type PersonalizationProfileDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type { RecommendationService } from './recommendation.service.js';
import type { UserService } from './user.service.js';

export const ANALYTICS_TIMEZONE = 'Asia/Kolkata' as const;
const MAX_ORDERS_SCAN = 500;
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface AnalyticsRangeInput {
  preset?: AnalyticsRangePreset;
  from?: string;
  to?: string;
}

interface LoadedAnalyticsOrder {
  id: string;
  status: string;
  totalPaise: number;
  totalAmount: number;
  placedAt: Date;
  restaurantId: string;
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
  };
  items: {
    dishId: string;
    dishNameSnapshot: string;
    quantity: number;
    lineTotalPaise: number;
    lineTotal: number;
    dish: {
      vegType: 'VEG' | 'EGG' | 'NONVEG';
      jainFriendly: boolean;
      spiceLevel: number;
      category: { name: string } | null;
    } | null;
  }[];
}

function getPaise(paiseField: number, rupeeField: number): number {
  return paiseField > 0 ? paiseField : Math.round(rupeeField * 100);
}

function toIstParts(date: Date): {
  year: number;
  month: number; // 1..12
  day: number;
  weekdayIndex: number; // 0=Sun..6=Sat
  hour: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ANALYTICS_TIMEZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? date.getUTCDate());
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const hour = rawHour === 24 ? 0 : rawHour;
  const wdStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const wdMap = new Map<string, number>([
    ['Sun', 0],
    ['Mon', 1],
    ['Tue', 2],
    ['Wed', 3],
    ['Thu', 4],
    ['Fri', 5],
    ['Sat', 6],
  ]);
  return { year, month, day, weekdayIndex: wdMap.get(wdStr) ?? 0, hour };
}

function monthKey(date: Date): { key: string; label: string } {
  const { year, month } = toIstParts(date);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const label = `${MONTH_LABELS[month - 1] ?? 'Jan'} ${year}`;
  return { key, label };
}

function isoWeekKey(date: Date): { key: string; label: string } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const key = `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  return { key, label: `W${weekNo} ${d.getUTCFullYear()}` };
}

function timeOfDayBucket(hour: number): { key: string; label: string } {
  if (hour >= 5 && hour < 11) return { key: 'breakfast', label: 'Morning (5–11)' };
  if (hour >= 11 && hour < 16) return { key: 'lunch', label: 'Afternoon (11–16)' };
  if (hour >= 16 && hour < 19) return { key: 'snacks', label: 'Evening (16–19)' };
  if (hour >= 19 && hour < 23) return { key: 'dinner', label: 'Night (19–23)' };
  return { key: 'late_night', label: 'Late night (23–5)' };
}

function roundPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function toNamedCounts(
  counts: Map<string, { label: string; count: number }>,
  limit = 10,
): AnalyticsNamedCountDto[] {
  const total = [...counts.values()].reduce((s, v) => s + v.count, 0);
  return [...counts.entries()]
    .map(([id, v]) => ({
      id,
      label: v.label,
      count: v.count,
      sharePercent: roundPct(v.count, total),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

function toSpendingBuckets(
  buckets: Map<string, { label: string; orderCount: number; totalPaise: number }>,
  limit = 10,
): AnalyticsSpendingBucketDto[] {
  const total = [...buckets.values()].reduce((s, v) => s + v.totalPaise, 0);
  return [...buckets.entries()]
    .map(([id, v]) => ({
      id,
      label: v.label,
      orderCount: v.orderCount,
      totalPaise: v.totalPaise,
      sharePercent: roundPct(v.totalPaise, total),
    }))
    .sort((a, b) => b.totalPaise - a.totalPaise || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function resolveAnalyticsDateRange(
  input: AnalyticsRangeInput = {},
  now: Date = new Date(),
): { dto: AnalyticsDateRangeDto; fromDate: Date | null; toDate: Date | null } {
  const preset: AnalyticsRangePreset = input.preset ?? 'all';
  let fromDate: Date | null = null;
  let toDate: Date | null = null;

  if (input.from) {
    const parsed = new Date(input.from);
    if (Number.isNaN(parsed.getTime())) {
      throw new HttpError(HTTP_STATUS.BAD_REQUEST, 'INVALID_DATE_RANGE', 'Invalid "from" date.');
    }
    fromDate = parsed;
  }
  if (input.to) {
    const parsed = new Date(input.to);
    if (Number.isNaN(parsed.getTime())) {
      throw new HttpError(HTTP_STATUS.BAD_REQUEST, 'INVALID_DATE_RANGE', 'Invalid "to" date.');
    }
    toDate = parsed;
  }

  if (!fromDate && !toDate && preset !== 'all') {
    toDate = now;
    const days = preset === 'week' ? 7 : preset === 'month' ? 30 : 365;
    fromDate = new Date(now.getTime() - days * 86_400_000);
  }

  if (fromDate && toDate) {
    if (fromDate.getTime() > toDate.getTime()) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_DATE_RANGE',
        '"from" date must be earlier than or equal to "to" date.',
      );
    }
    const maxRangeMs = 5 * 366 * 86_400_000;
    if (toDate.getTime() - fromDate.getTime() > maxRangeMs) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_DATE_RANGE',
        'Date range cannot exceed 5 years.',
      );
    }
  }

  return {
    dto: {
      preset,
      from: fromDate ? fromDate.toISOString() : null,
      to: toDate ? toDate.toISOString() : null,
      timezone: ANALYTICS_TIMEZONE,
    },
    fromDate,
    toDate,
  };
}

/**
 * Pure analytics computation engine operating strictly on one user's actual orders.
 * Never fabricates activity and strictly separates CANCELLED orders from completed purchases.
 */
export function computeCompletedAndCancelledStats(orders: readonly LoadedAnalyticsOrder[]) {
  const completed: LoadedAnalyticsOrder[] = [];
  const cancelled: LoadedAnalyticsOrder[] = [];
  for (const o of orders) {
    if (o.status === 'CANCELLED') cancelled.push(o);
    else completed.push(o);
  }
  return { completed, cancelled };
}

export class AnalyticsService {
  private readonly cache = new UserScopedRecommendationCache<unknown>(120);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly userService: UserService,
    private readonly recommendationService?: RecommendationService,
  ) {}

  invalidateUserCache(userId: string): void {
    this.cache.invalidateUser(userId);
  }

  private async loadScopedOrders(
    userId: string,
    fromDate: Date | null,
    toDate: Date | null,
  ): Promise<LoadedAnalyticsOrder[]> {
    const placedAtFilter =
      fromDate || toDate
        ? {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
          }
        : undefined;

    const rows = await this.prisma.order.findMany({
      where: {
        userId,
        ...(placedAtFilter ? { placedAt: placedAtFilter } : {}),
      },
      orderBy: { placedAt: 'desc' },
      take: MAX_ORDERS_SCAN,
      select: {
        id: true,
        status: true,
        totalPaise: true,
        totalAmount: true,
        placedAt: true,
        restaurantId: true,
        restaurant: {
          select: { id: true, name: true, cuisine: true, city: true },
        },
        items: {
          select: {
            dishId: true,
            dishNameSnapshot: true,
            quantity: true,
            lineTotalPaise: true,
            lineTotal: true,
            dish: {
              select: {
                vegType: true,
                jainFriendly: true,
                spiceLevel: true,
                category: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    return rows;
  }

  private async loadFavoritesAndFeedback(userId: string) {
    const [favDishes, favRestaurants, feedbackRows] = await Promise.all([
      this.prisma.favoriteDish.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          dishId: true,
          dish: {
            select: {
              id: true,
              name: true,
              isAvailable: true,
              restaurant: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.favoriteRestaurant.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          restaurantId: true,
          restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { actorUserId: userId, entityType: 'RecommendationFeedback' },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: { entityId: true, metadata: true, createdAt: true },
      }),
    ]);

    const likedDishIds = new Set<string>();
    const dislikedDishIds = new Set<string>();
    const dishFeedbackSeen = new Set<string>();

    for (const row of feedbackRows) {
      const meta =
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      if (meta.targetType === 'PREFERENCES' && meta.feedbackAction === 'RESET') break;
      if (meta.targetType === 'DISH' && row.entityId && !dishFeedbackSeen.has(row.entityId)) {
        dishFeedbackSeen.add(row.entityId);
        if (meta.feedbackAction === 'LIKE' || meta.feedbackAction === 'FAVOURITE') {
          likedDishIds.add(row.entityId);
        } else if (meta.feedbackAction === 'DISLIKE') {
          dislikedDishIds.add(row.entityId);
        }
      }
    }

    return { favDishes, favRestaurants, feedbackRows, likedDishIds, dislikedDishIds };
  }

  async getOverview(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsOverviewDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const cacheKey = `overview:${range.dto.preset}:${range.dto.from ?? ''}:${range.dto.to ?? ''}`;
    const cached = this.cache.get(userId, cacheKey) as AnalyticsOverviewDto | undefined;
    if (cached) return cached;

    const [orders, favRestaurants] = await Promise.all([
      this.loadScopedOrders(userId, range.fromDate, range.toDate),
      this.prisma.favoriteRestaurant.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
        },
      }),
    ]);

    const { completed, cancelled } = computeCompletedAndCancelledStats(orders);
    const totalSpendingPaise = completed.reduce(
      (s, o) => s + getPaise(o.totalPaise, o.totalAmount),
      0,
    );
    const averageOrderValuePaise =
      completed.length > 0 ? Math.round(totalSpendingPaise / completed.length) : 0;

    const cuisineCounts = new Map<string, { label: string; count: number }>();
    const dishCounts = new Map<string, { label: string; count: number }>();
    const restCounts = new Map<
      string,
      { id: string; name: string; cuisine: string; city: string; count: number }
    >();

    for (const o of completed) {
      const ck = o.restaurant.cuisine.trim().toLowerCase();
      const prevC = cuisineCounts.get(ck);
      cuisineCounts.set(ck, { label: o.restaurant.cuisine, count: (prevC?.count ?? 0) + 1 });

      const prevR = restCounts.get(o.restaurant.id);
      restCounts.set(o.restaurant.id, {
        ...o.restaurant,
        count: (prevR?.count ?? 0) + 1,
      });

      for (const item of o.items) {
        const prevD = dishCounts.get(item.dishId);
        dishCounts.set(item.dishId, {
          label: item.dishNameSnapshot,
          count: (prevD?.count ?? 0) + item.quantity,
        });
      }
    }

    let orderingFrequencyPerWeek: number | null = null;
    if (completed.length >= 2) {
      const oldest = completed[completed.length - 1]?.placedAt.getTime() ?? Date.now();
      const newest = completed[0]?.placedAt.getTime() ?? Date.now();
      const spanWeeks = Math.max(1, (newest - oldest) / (7 * 86_400_000));
      orderingFrequencyPerWeek = Math.round((completed.length / spanWeeks) * 10) / 10;
    } else if (completed.length === 1 && range.fromDate && range.toDate) {
      const spanWeeks = Math.max(
        1,
        (range.toDate.getTime() - range.fromDate.getTime()) / (7 * 86_400_000),
      );
      orderingFrequencyPerWeek = Math.round((1 / spanWeeks) * 10) / 10;
    }

    const topCuisine = toNamedCounts(cuisineCounts, 1)[0] ?? null;
    const topDish = toNamedCounts(dishCounts, 1)[0] ?? null;
    const explicitFavRest = favRestaurants[0]?.restaurant ?? null;
    const mostOrderedRest = [...restCounts.values()].sort((a, b) => b.count - a.count)[0] ?? null;

    const favoriteRestaurant: AnalyticsOverviewDto['favoriteRestaurant'] = explicitFavRest
      ? {
          ...explicitFavRest,
          source: 'EXPLICIT_FAVORITE',
          orderCount: restCounts.get(explicitFavRest.id)?.count ?? 0,
        }
      : mostOrderedRest
        ? {
            id: mostOrderedRest.id,
            name: mostOrderedRest.name,
            cuisine: mostOrderedRest.cuisine,
            city: mostOrderedRest.city,
            source: 'MOST_ORDERED',
            orderCount: mostOrderedRest.count,
          }
        : null;

    const result: AnalyticsOverviewDto = {
      range: range.dto,
      completedOrders: completed.length,
      cancelledOrders: cancelled.length,
      totalOrdersConsidered: orders.length,
      totalSpendingPaise,
      averageOrderValuePaise,
      orderingFrequencyPerWeek,
      mostOrderedCuisine: topCuisine,
      mostOrderedDish: topDish,
      favoriteRestaurant,
      hasSufficientData: completed.length > 0,
      emptyStateMessage:
        completed.length === 0
          ? 'No completed orders in this period yet. Place your first order to unlock personalized analytics.'
          : null,
      currency: 'INR',
      generatedAt: new Date().toISOString(),
    };

    this.cache.set(userId, cacheKey, result);
    return result;
  }

  async getOrdersAnalytics(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsOrdersDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const cacheKey = `orders:${range.dto.preset}:${range.dto.from ?? ''}:${range.dto.to ?? ''}`;
    const cached = this.cache.get(userId, cacheKey) as AnalyticsOrdersDto | undefined;
    if (cached) return cached;

    const orders = await this.loadScopedOrders(userId, range.fromDate, range.toDate);
    const { completed, cancelled } = computeCompletedAndCancelledStats(orders);

    const weekly = new Map<string, AnalyticsTimeBucketDto>();
    const monthly = new Map<string, AnalyticsTimeBucketDto>();
    const yearly = new Map<string, AnalyticsTimeBucketDto>();
    const byDay = new Map<string, AnalyticsTimeBucketDto>();
    const byTod = new Map<string, AnalyticsTimeBucketDto>();

    for (const label of DAY_LABELS) {
      byDay.set(label, {
        key: label,
        label,
        completedOrders: 0,
        cancelledOrders: 0,
        totalPaise: 0,
      });
    }
    for (const b of [
      { key: 'breakfast', label: 'Morning (5–11)' },
      { key: 'lunch', label: 'Afternoon (11–16)' },
      { key: 'snacks', label: 'Evening (16–19)' },
      { key: 'dinner', label: 'Night (19–23)' },
      { key: 'late_night', label: 'Late night (23–5)' },
    ]) {
      byTod.set(b.key, { ...b, completedOrders: 0, cancelledOrders: 0, totalPaise: 0 });
    }

    const cuisineCounts = new Map<string, { label: string; count: number }>();
    const restCounts = new Map<string, { label: string; count: number }>();

    const touchBucket = (
      map: Map<string, AnalyticsTimeBucketDto>,
      key: string,
      label: string,
      isCancelled: boolean,
      amountPaise: number,
    ) => {
      const existing = map.get(key) ?? {
        key,
        label,
        completedOrders: 0,
        cancelledOrders: 0,
        totalPaise: 0,
      };
      if (isCancelled) {
        existing.cancelledOrders += 1;
      } else {
        existing.completedOrders += 1;
        existing.totalPaise += amountPaise;
      }
      map.set(key, existing);
    };

    for (const o of orders) {
      const isCancelled = o.status === 'CANCELLED';
      const paise = getPaise(o.totalPaise, o.totalAmount);
      const wk = isoWeekKey(o.placedAt);
      const mo = monthKey(o.placedAt);
      const ist = toIstParts(o.placedAt);
      const yr = String(ist.year);
      const dayLabel = DAY_LABELS[ist.weekdayIndex] ?? 'Sun';
      const tod = timeOfDayBucket(ist.hour);

      touchBucket(weekly, wk.key, wk.label, isCancelled, paise);
      touchBucket(monthly, mo.key, mo.label, isCancelled, paise);
      touchBucket(yearly, yr, yr, isCancelled, paise);
      touchBucket(byDay, dayLabel, dayLabel, isCancelled, paise);
      touchBucket(byTod, tod.key, tod.label, isCancelled, paise);

      if (!isCancelled) {
        const ck = o.restaurant.cuisine.trim().toLowerCase();
        cuisineCounts.set(ck, {
          label: o.restaurant.cuisine,
          count: (cuisineCounts.get(ck)?.count ?? 0) + 1,
        });
        restCounts.set(o.restaurant.id, {
          label: o.restaurant.name,
          count: (restCounts.get(o.restaurant.id)?.count ?? 0) + 1,
        });
      }
    }

    const sortByKey = (map: Map<string, AnalyticsTimeBucketDto>) =>
      [...map.values()].sort((a, b) => a.key.localeCompare(b.key));

    const result: AnalyticsOrdersDto = {
      range: range.dto,
      completedOrders: completed.length,
      cancelledOrders: cancelled.length,
      weeklyTrends: sortByKey(weekly),
      monthlyTrends: sortByKey(monthly),
      yearlyTrends: sortByKey(yearly),
      byDayOfWeek: DAY_LABELS.map((d) => byDay.get(d)).filter(
        (x): x is AnalyticsTimeBucketDto => x !== undefined,
      ),
      byTimeOfDay: [...byTod.values()],
      cuisineDistribution: toNamedCounts(cuisineCounts, 10),
      restaurantDistribution: toNamedCounts(restCounts, 10),
    };

    this.cache.set(userId, cacheKey, result);
    return result;
  }

  async getSpendingAnalytics(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsSpendingDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const cacheKey = `spending:${range.dto.preset}:${range.dto.from ?? ''}:${range.dto.to ?? ''}`;
    const cached = this.cache.get(userId, cacheKey) as AnalyticsSpendingDto | undefined;
    if (cached) return cached;

    const orders = await this.loadScopedOrders(userId, range.fromDate, range.toDate);
    const { completed, cancelled } = computeCompletedAndCancelledStats(orders);

    const monthly = new Map<string, AnalyticsTimeBucketDto>();
    const byCuisine = new Map<string, { label: string; orderCount: number; totalPaise: number }>();
    const byRestaurant = new Map<
      string,
      { label: string; orderCount: number; totalPaise: number }
    >();

    let totalSpendingPaise = 0;

    for (const o of orders) {
      const mo = monthKey(o.placedAt);
      const existing = monthly.get(mo.key) ?? {
        key: mo.key,
        label: mo.label,
        completedOrders: 0,
        cancelledOrders: 0,
        totalPaise: 0,
      };
      if (o.status === 'CANCELLED') {
        existing.cancelledOrders += 1;
        monthly.set(mo.key, existing);
        continue;
      }

      const paise = getPaise(o.totalPaise, o.totalAmount);
      totalSpendingPaise += paise;
      existing.completedOrders += 1;
      existing.totalPaise += paise;
      monthly.set(mo.key, existing);

      const ck = o.restaurant.cuisine.trim().toLowerCase();
      const prevC = byCuisine.get(ck);
      byCuisine.set(ck, {
        label: o.restaurant.cuisine,
        orderCount: (prevC?.orderCount ?? 0) + 1,
        totalPaise: (prevC?.totalPaise ?? 0) + paise,
      });

      const prevR = byRestaurant.get(o.restaurant.id);
      byRestaurant.set(o.restaurant.id, {
        label: o.restaurant.name,
        orderCount: (prevR?.orderCount ?? 0) + 1,
        totalPaise: (prevR?.totalPaise ?? 0) + paise,
      });
    }

    const monthlyTrends = [...monthly.values()].sort((a, b) => a.key.localeCompare(b.key));
    const highestMonth =
      monthlyTrends
        .filter((m) => m.completedOrders > 0)
        .sort((a, b) => b.totalPaise - a.totalPaise)[0] ?? null;

    const result: AnalyticsSpendingDto = {
      range: range.dto,
      completedOrders: completed.length,
      cancelledOrders: cancelled.length,
      cancelledOrdersExcludedNotice:
        'Cancelled orders are tracked separately and excluded from total spending, average order value, and cuisine/restaurant spend totals.',
      totalSpendingPaise,
      averageOrderValuePaise:
        completed.length > 0 ? Math.round(totalSpendingPaise / completed.length) : 0,
      highestSpendingMonth: highestMonth
        ? {
            key: highestMonth.key,
            label: highestMonth.label,
            totalPaise: highestMonth.totalPaise,
            orderCount: highestMonth.completedOrders,
          }
        : null,
      monthlyTrends,
      byCuisine: toSpendingBuckets(byCuisine, 10),
      byRestaurant: toSpendingBuckets(byRestaurant, 10),
      currency: 'INR',
    };

    this.cache.set(userId, cacheKey, result);
    return result;
  }

  async getCuisineAnalytics(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsCuisinesDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const orders = await this.loadScopedOrders(userId, range.fromDate, range.toDate);
    const { completed } = computeCompletedAndCancelledStats(orders);

    const cuisineMap = new Map<
      string,
      { cuisine: string; orderCount: number; dishUnits: number; totalPaise: number }
    >();
    const categoryCounts = new Map<string, { label: string; count: number }>();
    let totalDishUnits = 0;

    for (const o of completed) {
      const ck = o.restaurant.cuisine.trim().toLowerCase();
      const prev = cuisineMap.get(ck) ?? {
        cuisine: o.restaurant.cuisine,
        orderCount: 0,
        dishUnits: 0,
        totalPaise: 0,
      };
      prev.orderCount += 1;
      prev.totalPaise += getPaise(o.totalPaise, o.totalAmount);

      for (const item of o.items) {
        prev.dishUnits += item.quantity;
        totalDishUnits += item.quantity;
        const catName = item.dish?.category?.name;
        if (catName) {
          const catKey = catName.toLowerCase();
          categoryCounts.set(catKey, {
            label: catName,
            count: (categoryCounts.get(catKey)?.count ?? 0) + item.quantity,
          });
        }
      }
      cuisineMap.set(ck, prev);
    }

    const distribution = [...cuisineMap.values()]
      .map((entry) => ({
        ...entry,
        sharePercent: roundPct(entry.orderCount, completed.length),
      }))
      .sort((a, b) => b.orderCount - a.orderCount || b.totalPaise - a.totalPaise);

    return {
      range: range.dto,
      totalDishUnits,
      distribution,
      categories: toNamedCounts(categoryCounts, 10),
    };
  }

  async getPreferencesAnalytics(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsPreferencesDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const [profile, orders, favs] = await Promise.all([
      this.userService.getProfile(userId),
      this.loadScopedOrders(userId, range.fromDate, range.toDate),
      this.loadFavoritesAndFeedback(userId),
    ]);
    const { completed } = computeCompletedAndCancelledStats(orders);

    const cuisineCounts = new Map<string, { label: string; count: number }>();
    const dishCounts = new Map<string, { label: string; count: number }>();
    const dishOrderAppearances = new Map<
      string,
      { dishName: string; orderIds: Set<string>; totalUnits: number }
    >();
    const restCounts = new Map<string, { label: string; count: number }>();
    const catCounts = new Map<string, { label: string; count: number }>();
    const vegCounts = new Map<'VEG' | 'EGG' | 'NONVEG', number>();
    let jainFriendlyUnits = 0;
    let totalUnitsWithMetadata = 0;

    const dietCodes = profile.dietaryPreferences.map((d) => d.code.toLowerCase());
    const wantsVeg = dietCodes.includes('veg') || dietCodes.includes('vegan');
    const wantsJain = dietCodes.includes('jain');
    const wantsEgg = dietCodes.includes('egg');
    const mismatchesMap = new Map<
      string,
      { dishId: string; dishName: string; orderIds: Set<string>; observation: string }
    >();

    for (const o of completed) {
      const ck = o.restaurant.cuisine.trim().toLowerCase();
      cuisineCounts.set(ck, {
        label: o.restaurant.cuisine,
        count: (cuisineCounts.get(ck)?.count ?? 0) + 1,
      });
      restCounts.set(o.restaurant.id, {
        label: o.restaurant.name,
        count: (restCounts.get(o.restaurant.id)?.count ?? 0) + 1,
      });

      for (const item of o.items) {
        dishCounts.set(item.dishId, {
          label: item.dishNameSnapshot,
          count: (dishCounts.get(item.dishId)?.count ?? 0) + item.quantity,
        });
        const app = dishOrderAppearances.get(item.dishId) ?? {
          dishName: item.dishNameSnapshot,
          orderIds: new Set<string>(),
          totalUnits: 0,
        };
        app.orderIds.add(o.id);
        app.totalUnits += item.quantity;
        dishOrderAppearances.set(item.dishId, app);

        if (item.dish) {
          totalUnitsWithMetadata += item.quantity;
          vegCounts.set(item.dish.vegType, (vegCounts.get(item.dish.vegType) ?? 0) + item.quantity);
          if (item.dish.jainFriendly) jainFriendlyUnits += item.quantity;
          if (item.dish.category?.name) {
            const k = item.dish.category.name.toLowerCase();
            catCounts.set(k, {
              label: item.dish.category.name,
              count: (catCounts.get(k)?.count ?? 0) + item.quantity,
            });
          }

          let mismatchObs: string | null = null;
          if (wantsVeg && item.dish.vegType !== 'VEG') {
            mismatchObs = `Catalog lists this dish as ${item.dish.vegType}, differing from your current veg/vegan preference.`;
          } else if (wantsEgg && item.dish.vegType === 'NONVEG') {
            mismatchObs =
              'Catalog lists this dish as NONVEG, differing from your current eggetarian preference.';
          } else if (wantsJain && !item.dish.jainFriendly) {
            mismatchObs =
              'Catalog does not mark this dish as Jain-friendly, differing from your current Jain preference.';
          }
          if (mismatchObs) {
            const existing = mismatchesMap.get(item.dishId) ?? {
              dishId: item.dishId,
              dishName: item.dishNameSnapshot,
              orderIds: new Set<string>(),
              observation: mismatchObs,
            };
            existing.orderIds.add(o.id);
            mismatchesMap.set(item.dishId, existing);
          }
        }
      }
    }

    const feedbackDishIds = [...new Set([...favs.likedDishIds, ...favs.dislikedDishIds])];
    const feedbackDishes =
      feedbackDishIds.length > 0
        ? await this.prisma.dish.findMany({
            where: { id: { in: feedbackDishIds } },
            select: { id: true, name: true },
          })
        : [];
    const dishNameById = new Map(feedbackDishes.map((d) => [d.id, d.name]));

    const repeatedDishes = [...dishOrderAppearances.entries()]
      .filter(([, v]) => v.orderIds.size >= 2)
      .map(([dishId, v]) => ({
        dishId,
        dishName: v.dishName,
        orderCount: v.orderIds.size,
        totalUnits: v.totalUnits,
      }))
      .sort((a, b) => b.orderCount - a.orderCount || b.totalUnits - a.totalUnits)
      .slice(0, 10);

    const orderedDishDistribution: AnalyticsPreferencesDto['dietaryOverview']['orderedDishDistribution'] =
      (['VEG', 'EGG', 'NONVEG'] as const)
        .filter((vt) => (vegCounts.get(vt) ?? 0) > 0)
        .map((vt) => {
          const units = vegCounts.get(vt) ?? 0;
          return {
            vegType: vt,
            units,
            sharePercent: roundPct(units, totalUnitsWithMetadata),
          };
        });

    return {
      range: range.dto,
      explicit: {
        dietaryPreferences: profile.dietaryPreferences,
        allergies: profile.allergies,
        cuisinePreferences: profile.cuisinePreferences,
        spicePreference: profile.spicePreference,
        budgetMin: profile.budgetMin,
        budgetMax: profile.budgetMax,
        favoriteDishes: favs.favDishes.map((f) => ({
          id: f.dish.id,
          name: f.dish.name,
          restaurantName: f.dish.restaurant.name,
          isAvailable: f.dish.isAvailable,
        })),
        favoriteRestaurants: favs.favRestaurants.map((f) => f.restaurant),
      },
      behavioral: {
        topCuisines: toNamedCounts(cuisineCounts, 8),
        topDishes: toNamedCounts(dishCounts, 8),
        topRestaurants: toNamedCounts(restCounts, 8),
        repeatedDishes,
        likedDishes: [...favs.likedDishIds].map((id) => ({
          dishId: id,
          dishName: dishNameById.get(id) ?? null,
        })),
        dislikedDishes: [...favs.dislikedDishIds].map((id) => ({
          dishId: id,
          dishName: dishNameById.get(id) ?? null,
        })),
        categories: toNamedCounts(catCounts, 8),
        note: 'Behavioral signals reflect completed orders and explicit feedback only — viewing a dish is never treated as liking it.',
      },
      dietaryOverview: {
        savedDietaryCodes: dietCodes,
        savedAllergyCodes: profile.allergies.map((a) => a.code),
        orderedDishDistribution,
        jainFriendlyUnits,
        totalUnitsWithMetadata,
        mismatches: [...mismatchesMap.values()].map((m) => ({
          dishId: m.dishId,
          dishName: m.dishName,
          orderCount: m.orderIds.size,
          observation: m.observation,
        })),
        disclaimer:
          'Informational catalog observations only. Incomplete allergen metadata is never interpreted as allergen consumption, and no medical advice is provided.',
      },
    };
  }

  async getInsights(
    userId: string,
    rangeInput: AnalyticsRangeInput = {},
  ): Promise<AnalyticsInsightsDto> {
    const range = resolveAnalyticsDateRange(rangeInput);
    const orders = await this.loadScopedOrders(userId, range.fromDate, range.toDate);
    const { completed } = computeCompletedAndCancelledStats(orders);

    const insights: PersonalInsightDto[] = [];
    if (completed.length === 0) {
      return {
        range: range.dto,
        insights: [],
        hasSufficientData: false,
        disclaimer:
          'Insights appear once you have completed orders. No estimates or fabricated trends are shown.',
      };
    }

    // 1. Most ordered cuisine
    const cuisineCounts = new Map<string, { label: string; count: number }>();
    const todCounts = new Map<string, { label: string; count: number }>();
    const restCounts = new Map<string, { label: string; count: number }>();
    const dishOrderCounts = new Map<string, { label: string; orderIds: Set<string> }>();
    const monthSpend = new Map<string, { totalPaise: number; count: number }>();

    for (const o of completed) {
      const ck = o.restaurant.cuisine.trim().toLowerCase();
      cuisineCounts.set(ck, {
        label: o.restaurant.cuisine,
        count: (cuisineCounts.get(ck)?.count ?? 0) + 1,
      });

      const tod = timeOfDayBucket(toIstParts(o.placedAt).hour);
      todCounts.set(tod.key, {
        label: tod.label,
        count: (todCounts.get(tod.key)?.count ?? 0) + 1,
      });

      restCounts.set(o.restaurant.id, {
        label: o.restaurant.name,
        count: (restCounts.get(o.restaurant.id)?.count ?? 0) + 1,
      });

      const mo = monthKey(o.placedAt).key;
      const ms = monthSpend.get(mo) ?? { totalPaise: 0, count: 0 };
      ms.totalPaise += getPaise(o.totalPaise, o.totalAmount);
      ms.count += 1;
      monthSpend.set(mo, ms);

      for (const item of o.items) {
        const d = dishOrderCounts.get(item.dishId) ?? {
          label: item.dishNameSnapshot,
          orderIds: new Set<string>(),
        };
        d.orderIds.add(o.id);
        dishOrderCounts.set(item.dishId, d);
      }
    }

    const topCuisine = toNamedCounts(cuisineCounts, 1)[0];
    if (topCuisine) {
      insights.push({
        id: 'top-cuisine',
        category: 'CUISINE',
        text: `Your most frequently ordered cuisine is ${topCuisine.label} (${topCuisine.count} completed order${topCuisine.count === 1 ? '' : 's'}).`,
        basis: 'Completed order history in selected range',
      });
    }

    const topTod = toNamedCounts(todCounts, 1)[0];
    if (topTod && completed.length >= 2) {
      insights.push({
        id: 'peak-time',
        category: 'TIMING',
        text: `You usually place orders during ${topTod.label.toLowerCase()} (${topTod.count} of ${completed.length} completed orders).`,
        basis: `Timestamps in ${ANALYTICS_TIMEZONE}`,
      });
    }

    const topRest = toNamedCounts(restCounts, 1)[0];
    if (topRest && topRest.count >= 2) {
      insights.push({
        id: 'repeat-restaurant',
        category: 'LOYALTY',
        text: `You frequently reorder from ${topRest.label} (${topRest.count} completed orders).`,
        basis: 'Completed order count per restaurant',
      });
    }

    const topRepeatDish = [...dishOrderCounts.entries()]
      .filter(([, v]) => v.orderIds.size >= 2)
      .sort((a, b) => b[1].orderIds.size - a[1].orderIds.size)[0];
    if (topRepeatDish) {
      insights.push({
        id: 'repeat-dish',
        category: 'PREFERENCE',
        text: `You reordered ${topRepeatDish[1].label} across ${topRepeatDish[1].orderIds.size} separate orders.`,
        basis: 'Distinct completed orders containing this dish',
      });
    }

    // Month-over-month average order value comparison (only if both months have real completed orders)
    const monthsSorted = [...monthSpend.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    if (monthsSorted.length >= 2) {
      const prev = monthsSorted[monthsSorted.length - 2];
      const curr = monthsSorted[monthsSorted.length - 1];
      if (prev && curr && prev[1].count > 0 && curr[1].count > 0) {
        const prevAov = Math.round(prev[1].totalPaise / prev[1].count);
        const currAov = Math.round(curr[1].totalPaise / curr[1].count);
        if (currAov !== prevAov) {
          const dir = currAov > prevAov ? 'increased' : 'decreased';
          insights.push({
            id: 'aov-trend',
            category: 'SPENDING',
            text: `Your average completed order value ${dir} from ₹${(prevAov / 100).toFixed(0)} (${prev[0]}) to ₹${(currAov / 100).toFixed(0)} (${curr[0]}).`,
            basis: 'Completed order totals only (cancelled orders excluded)',
          });
        }
      }
    }

    return {
      range: range.dto,
      insights,
      hasSufficientData: insights.length > 0,
      disclaimer:
        'Insights are derived strictly from your recorded completed orders. No health, medical, or fabricated claims are generated.',
    };
  }

  async getPersonalizationProfile(userId: string): Promise<PersonalizationProfileDto> {
    const [profile, orders, favs] = await Promise.all([
      this.userService.getProfile(userId),
      this.loadScopedOrders(userId, null, null),
      this.loadFavoritesAndFeedback(userId),
    ]);
    const { completed } = computeCompletedAndCancelledStats(orders);

    const nowMs = Date.now();
    const recencyMap = new Map<string, { label: string; weight: number; rawUnits: number }>();
    let weightedSpiceSum = 0;
    let totalWeight = 0;

    for (const o of completed) {
      const ageDays = Math.max(0, (nowMs - o.placedAt.getTime()) / 86_400_000);
      const decay = Math.exp(-ageDays / 30);
      const ck = o.restaurant.cuisine.trim().toLowerCase();

      for (const item of o.items) {
        const w = item.quantity * decay;
        const prev = recencyMap.get(ck) ?? {
          label: o.restaurant.cuisine,
          weight: 0,
          rawUnits: 0,
        };
        prev.weight += w;
        prev.rawUnits += item.quantity;
        recencyMap.set(ck, prev);
        if (item.dish) {
          weightedSpiceSum += item.dish.spiceLevel * w;
          totalWeight += w;
        }
      }
    }

    const totalFavs = favs.favDishes.length + favs.favRestaurants.length;
    const overall: PreferenceConfidenceLevel = computePreferenceConfidence({
      completedOrders: completed.length,
      explicitFavorites: totalFavs,
      feedbackCount: favs.likedDishIds.size + favs.dislikedDishIds.size,
    });

    const topCuisines = [...recencyMap.values()]
      .map((entry) => {
        const confidence: PreferenceConfidenceLevel =
          entry.rawUnits >= 4 ? 'HIGH' : entry.rawUnits >= 2 ? 'MEDIUM' : 'LOW';
        return {
          cuisine: entry.label,
          score: Math.round(Math.min(1, Math.log2(1 + entry.weight) / 3) * 1000) / 1000,
          recencyWeightedUnits: Math.round(entry.weight * 100) / 100,
          confidence,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    const hasReset = favs.feedbackRows.some((r) => {
      const meta =
        r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata)
          ? (r.metadata as Record<string, unknown>)
          : {};
      return meta.targetType === 'PREFERENCES' && meta.feedbackAction === 'RESET';
    });

    return {
      confidence: {
        overall,
        completedOrders: completed.length,
        explicitFavorites: totalFavs,
        feedbackEvents: favs.likedDishIds.size + favs.dislikedDishIds.size,
        explanation:
          overall === 'HIGH'
            ? 'Backed by consistent repeat orders and explicit favorites/feedback.'
            : overall === 'MEDIUM'
              ? 'Informed by repeated ordering activity or saved favorites.'
              : 'Limited activity so far — recommendations rely mainly on your explicit profile settings.',
      },
      explicitPreferences: {
        dietaryCodes: profile.dietaryPreferences.map((d) => d.code),
        allergyCodes: profile.allergies.map((a) => a.code),
        cuisinePreferences: profile.cuisinePreferences,
        spicePreference: profile.spicePreference,
        budgetMin: profile.budgetMin,
        budgetMax: profile.budgetMax,
        preferredCity: profile.preferredCity,
      },
      inferredPreferences: {
        topCuisines,
        inferredSpiceLevel:
          totalWeight >= 1.5 ? Math.round((weightedSpiceSum / totalWeight) * 10) / 10 : null,
        favoriteDishCount: favs.favDishes.length,
        favoriteRestaurantCount: favs.favRestaurants.length,
        positiveFeedbackCount: favs.likedDishIds.size,
        negativeFeedbackCount: favs.dislikedDishIds.size,
        personalizationStrength: hasReset && favs.favDishes.length === 0 ? 0 : 1,
        recencyHalfLifeDays: 30,
      },
      safetyGuarantee:
        'Explicit dietary restrictions, saved allergies, budget limits, and restaurant/dish availability always execute as hard filters before ranking and can never be overridden by behavioral scores.',
    };
  }

  async getPersonalizationExplanations(userId: string): Promise<PersonalizationExplanationsDto> {
    const profileInfo = await this.getPersonalizationProfile(userId);
    const recs = this.recommendationService
      ? await this.recommendationService.getDishRecommendations(userId, { limit: 6 })
      : null;

    return {
      scoringModel: {
        formula:
          'score = clamp(sum(factor_i * weight_i) + contextBonus + feedbackAdjustment, 0, 1) * 100',
        hardFilters: [
          'Dish and restaurant must be open and orderable',
          'Explicit dietary restrictions (veg, vegan, egg, Jain)',
          'Saved allergy exclusions (missing allergen data excluded when allergies are saved)',
          'Requested budget ceiling, cuisine, city, and delivery ETA limit',
        ],
        weights: { ...DEFAULT_RECOMMENDATION_WEIGHTS },
        recencyDecayDescription:
          'Historical order quantities are weighted by exp(-ageDays / 30) so recent activity contributes more strongly than older orders, then dampened via log2(1 + weightedCount) / 3.',
      },
      recommendations: (recs?.items ?? []).map((item) => ({
        dishId: item.dish.id,
        dishName: item.dish.name,
        restaurantName: item.dish.restaurantName,
        score: item.score,
        explanations: [...item.explanations],
        confidence: profileInfo.confidence.overall,
      })),
      safetyDisclaimer:
        recs?.safetyDisclaimer ??
        'Catalog dietary and allergen records only; does not guarantee medical safety.',
    };
  }
}
