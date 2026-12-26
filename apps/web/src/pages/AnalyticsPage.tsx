import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Clock,
  Heart,
  Leaf,
  Lightbulb,
  ShieldAlert,
  Sparkles,
  Store,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import type {
  AnalyticsRangePreset,
  AnalyticsSpendingBucketDto,
  AnalyticsTimeBucketDto,
} from '@twiggy/shared';
import { analyticsApi, ApiClientError } from '../lib/api-client';
import { formatPaise } from '../lib/use-cart';
import { Badge, EmptyState, ErrorState, Skeleton } from '../components/ui/primitives';

const RANGE_OPTIONS: { value: AnalyticsRangePreset; label: string }[] = [
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'Last 30 days' },
  { value: 'year', label: 'Last year' },
  { value: 'all', label: 'All time' },
];

type TrendGranularity = 'weekly' | 'monthly' | 'yearly';

function BarColumnChart({
  title,
  ariaLabel,
  buckets,
  mode,
}: {
  title: string;
  ariaLabel: string;
  buckets: AnalyticsTimeBucketDto[];
  mode: 'orders' | 'spending';
}) {
  if (buckets.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border-strong bg-bg p-5 text-xs text-ink-muted">
        Not enough completed order data for {title.toLowerCase()} yet.
      </div>
    );
  }
  const maxVal = Math.max(
    1,
    ...buckets.map((b) => (mode === 'spending' ? b.totalPaise : b.completedOrders)),
  );
  const svgWidth = Math.max(320, buckets.length * 56);
  const barWidth = Math.min(34, Math.max(16, Math.floor((svgWidth - 40) / buckets.length) - 14));
  const chartHeight = 140;

  return (
    <figure className="space-y-2">
      <figcaption className="text-xs font-semibold text-ink">{title}</figcaption>
      <div className="overflow-x-auto rounded-2xl border border-border bg-bg p-3">
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox={`0 0 ${svgWidth} ${chartHeight + 38}`}
          className="h-44 w-full min-w-[280px]"
        >
          <title>{ariaLabel}</title>
          {buckets.map((b, idx) => {
            const raw = mode === 'spending' ? b.totalPaise : b.completedOrders;
            const barH = raw > 0 ? Math.max(6, Math.round((raw / maxVal) * chartHeight)) : 2;
            const step = (svgWidth - 20) / buckets.length;
            const x = 10 + idx * step + (step - barWidth) / 2;
            const y = chartHeight - barH + 8;
            const fill = mode === 'spending' ? '#ea580c' : '#143d2b';
            return (
              <g key={b.key}>
                <rect x={x} y={y} width={barWidth} height={barH} rx={6} fill={fill} opacity={0.9}>
                  <title>
                    {b.label}:{' '}
                    {mode === 'spending'
                      ? formatPaise(b.totalPaise)
                      : `${b.completedOrders} completed (${b.cancelledOrders} cancelled)`}
                  </title>
                </rect>
                <text
                  x={x + barWidth / 2}
                  y={chartHeight + 24}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#52525b"
                >
                  {b.label.length > 9 ? b.label.slice(0, 9) : b.label}
                </text>
                {raw > 0 ? (
                  <text
                    x={x + barWidth / 2}
                    y={Math.max(10, y - 3)}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#18181b"
                    fontWeight="600"
                  >
                    {mode === 'spending' ? `₹${Math.round(raw / 100)}` : raw}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: mode === 'spending' ? '#ea580c' : '#143d2b' }}
            aria-hidden="true"
          />
          {mode === 'spending' ? 'Completed order spend (INR)' : 'Completed orders'}
        </span>
        <span>Cancelled orders are excluded from bars.</span>
      </div>
    </figure>
  );
}

function HorizontalShareBars({
  items,
  color = '#84cc16',
  valueFormatter,
}: {
  items: { id: string; label: string; value: number; sharePercent: number }[];
  color?: string;
  valueFormatter: (val: number, share: number) => string;
}) {
  if (items.length === 0) {
    return <p className="text-xs text-ink-muted">No recorded data in this period yet.</p>;
  }
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.id} className="space-y-1 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-ink">{item.label}</span>
            <span className="shrink-0 text-ink-muted tabular-nums">
              {valueFormatter(item.value, item.sharePercent)}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.max(item.sharePercent > 0 ? 4 : 0, Math.min(100, item.sharePercent))}%`,
                backgroundColor: color,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsPage() {
  const [preset, setPreset] = useState<AnalyticsRangePreset>('all');
  const [granularity, setGranularity] = useState<TrendGranularity>('monthly');

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', preset],
    queryFn: ({ signal }) => analyticsApi.getOverview({ preset }, signal),
    staleTime: 60_000,
  });

  const ordersQuery = useQuery({
    queryKey: ['analytics', 'orders', preset],
    queryFn: ({ signal }) => analyticsApi.getOrders({ preset }, signal),
    staleTime: 60_000,
  });

  const spendingQuery = useQuery({
    queryKey: ['analytics', 'spending', preset],
    queryFn: ({ signal }) => analyticsApi.getSpending({ preset }, signal),
    staleTime: 60_000,
  });

  const preferencesQuery = useQuery({
    queryKey: ['analytics', 'preferences', preset],
    queryFn: ({ signal }) => analyticsApi.getPreferences({ preset }, signal),
    staleTime: 60_000,
  });

  const insightsQuery = useQuery({
    queryKey: ['analytics', 'insights', preset],
    queryFn: ({ signal }) => analyticsApi.getInsights({ preset }, signal),
    staleTime: 60_000,
  });

  const personalizationQuery = useQuery({
    queryKey: ['personalization', 'profile'],
    queryFn: ({ signal }) => analyticsApi.getPersonalizationProfile(signal),
    staleTime: 60_000,
  });

  const explanationsQuery = useQuery({
    queryKey: ['personalization', 'explanations'],
    queryFn: ({ signal }) => analyticsApi.getPersonalizationExplanations(signal),
    staleTime: 60_000,
  });

  const trendBuckets = (() => {
    const data = ordersQuery.data;
    if (!data) return [];
    if (granularity === 'weekly') return data.weeklyTrends;
    if (granularity === 'yearly') return data.yearlyTrends;
    return data.monthlyTrends;
  })();

  const spendingByCuisine = (spendingQuery.data?.byCuisine ?? []).map(
    (b: AnalyticsSpendingBucketDto) => ({
      id: b.id,
      label: b.label,
      value: b.totalPaise,
      sharePercent: b.sharePercent,
    }),
  );

  const spendingByRestaurant = (spendingQuery.data?.byRestaurant ?? []).map(
    (b: AnalyticsSpendingBucketDto) => ({
      id: b.id,
      label: b.label,
      value: b.totalPaise,
      sharePercent: b.sharePercent,
    }),
  );

  return (
    <div className="space-y-8">
      {/* Header & Date Range Filter */}
      <section className="rounded-3xl bg-primary px-6 py-8 text-white shadow-[var(--shadow-card)] sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <Badge variant="lime">Personal food analytics</Badge>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Your food habits & insights
            </h1>
            <p className="max-w-2xl text-sm text-white/80">
              Private, user-scoped insights derived solely from your real completed orders, saved
              favorites, and explicit preferences. Cancelled orders are excluded from spend totals.
            </p>
          </div>

          <div role="group" aria-label="Analytics date range" className="flex flex-wrap gap-1.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={preset === opt.value}
                onClick={() => {
                  setPreset(opt.value);
                }}
                className={`h-9 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-colors ${
                  preset === opt.value
                    ? 'bg-secondary text-primary'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* A. Overview Cards */}
      <section aria-label="Analytics overview" className="space-y-4">
        {overviewQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
        ) : overviewQuery.isError ? (
          <ErrorState
            title="Unable to load overview"
            message={
              overviewQuery.error instanceof ApiClientError
                ? overviewQuery.error.message
                : 'Please try again.'
            }
            onRetry={() => {
              void overviewQuery.refetch();
            }}
          />
        ) : overviewQuery.data ? (
          <>
            {!overviewQuery.data.hasSufficientData ? (
              <EmptyState
                title="No completed orders in this range yet"
                description={
                  overviewQuery.data.emptyStateMessage ??
                  'Place an order to start seeing your personalized ordering and spending analytics.'
                }
              />
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
                <p className="text-xs font-medium text-ink-subtle">Completed orders</p>
                <p className="mt-2 font-display text-3xl font-bold text-ink tabular-nums">
                  {overviewQuery.data.completedOrders}
                </p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  {overviewQuery.data.cancelledOrders} cancelled (excluded)
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
                <p className="text-xs font-medium text-ink-subtle">Total spending</p>
                <p className="mt-2 font-display text-3xl font-bold text-primary tabular-nums">
                  {formatPaise(overviewQuery.data.totalSpendingPaise)}
                </p>
                <p className="mt-1 text-[11px] text-ink-muted tabular-nums">
                  Avg order: {formatPaise(overviewQuery.data.averageOrderValuePaise)}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
                <p className="text-xs font-medium text-ink-subtle">Top cuisine & dish</p>
                <p className="mt-2 truncate font-display text-xl font-bold text-ink">
                  {overviewQuery.data.mostOrderedCuisine?.label ?? '—'}
                </p>
                <p className="mt-1 truncate text-[11px] text-ink-muted">
                  Dish: {overviewQuery.data.mostOrderedDish?.label ?? '—'}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
                <p className="text-xs font-medium text-ink-subtle">Favorite restaurant</p>
                <p className="mt-2 truncate font-display text-xl font-bold text-ink">
                  {overviewQuery.data.favoriteRestaurant?.name ?? '—'}
                </p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  {overviewQuery.data.orderingFrequencyPerWeek !== null
                    ? `${overviewQuery.data.orderingFrequencyPerWeek} orders / week`
                    : 'Frequency needs more orders'}
                </p>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* Insights */}
      <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-accent" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-ink">Personal food insights</h2>
        </div>

        {insightsQuery.isLoading ? (
          <Skeleton className="h-20 rounded-2xl" />
        ) : insightsQuery.isError ? (
          <ErrorState
            title="Unable to load insights"
            message="Please retry to load your factual ordering insights."
            onRetry={() => {
              void insightsQuery.refetch();
            }}
          />
        ) : (insightsQuery.data?.insights.length ?? 0) === 0 ? (
          <p className="text-xs text-ink-muted">
            {insightsQuery.data?.disclaimer ??
              'Insights appear once you have completed orders in this range.'}
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {insightsQuery.data?.insights.map((ins) => (
              <li key={ins.id} className="rounded-2xl border border-border bg-bg p-4 text-xs">
                <Badge variant="neutral">{ins.category}</Badge>
                <p className="mt-2 text-sm font-medium text-ink">{ins.text}</p>
                <p className="mt-1 text-[11px] text-ink-subtle">Basis: {ins.basis}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* B. Ordering Trends */}
      <section className="space-y-5 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Food ordering trends</h2>
          </div>

          <div role="group" aria-label="Trend granularity" className="flex gap-1">
            {(['weekly', 'monthly', 'yearly'] as const).map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={granularity === g}
                onClick={() => {
                  setGranularity(g);
                }}
                className={`h-8 cursor-pointer rounded-lg px-2.5 text-xs font-semibold capitalize ${
                  granularity === g
                    ? 'bg-primary text-white'
                    : 'bg-surface-muted text-ink-muted hover:text-ink'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        {ordersQuery.isLoading ? (
          <Skeleton className="h-44 rounded-2xl" />
        ) : ordersQuery.isError ? (
          <ErrorState
            title="Unable to load ordering trends"
            message="Please retry to load ordering charts."
            onRetry={() => {
              void ordersQuery.refetch();
            }}
          />
        ) : ordersQuery.data ? (
          <div className="space-y-6">
            <BarColumnChart
              title={`${granularity.charAt(0).toUpperCase() + granularity.slice(1)} completed orders`}
              ariaLabel={`${granularity} completed orders chart`}
              buckets={trendBuckets}
              mode="orders"
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <BarColumnChart
                title="Orders by day of week"
                ariaLabel="Orders by day of week chart"
                buckets={ordersQuery.data.byDayOfWeek}
                mode="orders"
              />
              <BarColumnChart
                title="Orders by time of day (Asia/Kolkata)"
                ariaLabel="Orders by time of day chart"
                buckets={ordersQuery.data.byTimeOfDay}
                mode="orders"
              />
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-border bg-bg p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <UtensilsCrossed className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Cuisine distribution
                </h3>
                <HorizontalShareBars
                  items={ordersQuery.data.cuisineDistribution.map((c) => ({
                    id: c.id,
                    label: c.label,
                    value: c.count,
                    sharePercent: c.sharePercent,
                  }))}
                  color="#143d2b"
                  valueFormatter={(v, s) => `${v} (${s}%)`}
                />
              </div>

              <div className="space-y-3 rounded-2xl border border-border bg-bg p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Store className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Restaurant distribution
                </h3>
                <HorizontalShareBars
                  items={ordersQuery.data.restaurantDistribution.map((r) => ({
                    id: r.id,
                    label: r.label,
                    value: r.count,
                    sharePercent: r.sharePercent,
                  }))}
                  color="#84cc16"
                  valueFormatter={(v, s) => `${v} (${s}%)`}
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* C. Spending Analytics */}
      <section className="space-y-5 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Spending analytics</h2>
          </div>
          {spendingQuery.data?.highestSpendingMonth ? (
            <Badge variant="warning">
              Highest month: {spendingQuery.data.highestSpendingMonth.label} (
              {formatPaise(spendingQuery.data.highestSpendingMonth.totalPaise)})
            </Badge>
          ) : null}
        </div>

        {spendingQuery.isLoading ? (
          <Skeleton className="h-44 rounded-2xl" />
        ) : spendingQuery.isError ? (
          <ErrorState
            title="Unable to load spending analytics"
            message="Please retry to load spending totals."
            onRetry={() => {
              void spendingQuery.refetch();
            }}
          />
        ) : spendingQuery.data ? (
          <div className="space-y-6">
            <BarColumnChart
              title="Monthly spending trend (INR)"
              ariaLabel="Monthly completed order spending chart"
              buckets={spendingQuery.data.monthlyTrends}
              mode="spending"
            />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-border bg-bg p-4">
                <h3 className="text-xs font-semibold text-ink">Spending by cuisine</h3>
                <HorizontalShareBars
                  items={spendingByCuisine}
                  color="#ea580c"
                  valueFormatter={(v, s) => `${formatPaise(v)} (${s}%)`}
                />
              </div>
              <div className="space-y-3 rounded-2xl border border-border bg-bg p-4">
                <h3 className="text-xs font-semibold text-ink">Spending by restaurant</h3>
                <HorizontalShareBars
                  items={spendingByRestaurant}
                  color="#143d2b"
                  valueFormatter={(v, s) => `${formatPaise(v)} (${s}%)`}
                />
              </div>
            </div>
            <p className="text-[11px] text-ink-subtle">
              {spendingQuery.data.cancelledOrdersExcludedNotice}
            </p>
          </div>
        ) : null}
      </section>

      {/* D & E. Explicit Favorites vs Behavioral Preferences & Dietary Overview */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2">
            <Heart className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">
              Explicit favorites vs history
            </h2>
          </div>

          {preferencesQuery.isLoading ? (
            <Skeleton className="h-32 rounded-2xl" />
          ) : preferencesQuery.data ? (
            <div className="space-y-4 text-xs">
              <div>
                <p className="font-semibold text-ink">
                  Saved favorite dishes ({preferencesQuery.data.explicit.favoriteDishes.length})
                </p>
                <p className="mt-1 text-ink-muted">
                  {preferencesQuery.data.explicit.favoriteDishes.length > 0
                    ? preferencesQuery.data.explicit.favoriteDishes.map((d) => d.name).join(', ')
                    : 'No saved favorite dishes yet.'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-ink">
                  Saved favorite restaurants (
                  {preferencesQuery.data.explicit.favoriteRestaurants.length})
                </p>
                <p className="mt-1 text-ink-muted">
                  {preferencesQuery.data.explicit.favoriteRestaurants.length > 0
                    ? preferencesQuery.data.explicit.favoriteRestaurants
                        .map((r) => r.name)
                        .join(', ')
                    : 'No saved favorite restaurants yet.'}
                </p>
              </div>
              <div className="border-t border-border pt-3">
                <p className="font-semibold text-ink">Frequently repeated dishes</p>
                <p className="mt-1 text-ink-muted">
                  {preferencesQuery.data.behavioral.repeatedDishes.length > 0
                    ? preferencesQuery.data.behavioral.repeatedDishes
                        .map((d) => `${d.dishName} (${d.orderCount} orders)`)
                        .join(', ')
                    : 'No repeated dish orders yet.'}
                </p>
              </div>
              <p className="text-[11px] text-ink-subtle">{preferencesQuery.data.behavioral.note}</p>
            </div>
          ) : null}
        </div>

        <div className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2">
            <Leaf className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Dietary overview</h2>
          </div>

          {preferencesQuery.isLoading ? (
            <Skeleton className="h-32 rounded-2xl" />
          ) : preferencesQuery.data ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {preferencesQuery.data.explicit.dietaryPreferences.map((d) => (
                  <Badge key={d.code} variant="success">
                    {d.label}
                  </Badge>
                ))}
                {preferencesQuery.data.explicit.allergies.map((a) => (
                  <Badge key={a.code} variant="warning">
                    <ShieldAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                    {a.label}
                  </Badge>
                ))}
              </div>

              <HorizontalShareBars
                items={preferencesQuery.data.dietaryOverview.orderedDishDistribution.map((d) => ({
                  id: d.vegType,
                  label: d.vegType,
                  value: d.units,
                  sharePercent: d.sharePercent,
                }))}
                color="#143d2b"
                valueFormatter={(v, s) => `${v} units (${s}%)`}
              />

              {preferencesQuery.data.dietaryOverview.mismatches.length > 0 ? (
                <div className="rounded-xl border border-warning/35 bg-warning-soft p-3 text-warning">
                  <p className="font-semibold">Informational catalog observations</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {preferencesQuery.data.dietaryOverview.mismatches.map((m) => (
                      <li key={m.dishId}>
                        {m.dishName} ({m.orderCount}x): {m.observation}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <p className="flex items-start gap-1.5 text-[11px] text-ink-subtle">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{preferencesQuery.data.dietaryOverview.disclaimer}</span>
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {/* Personalization Confidence & Explanations */}
      <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">
              Personalization confidence & explanations
            </h2>
          </div>
          {personalizationQuery.data ? (
            <Badge
              variant={
                personalizationQuery.data.confidence.overall === 'HIGH'
                  ? 'success'
                  : personalizationQuery.data.confidence.overall === 'MEDIUM'
                    ? 'lime'
                    : 'neutral'
              }
            >
              <TrendingUp className="mr-1 h-3 w-3" aria-hidden="true" />
              Confidence: {personalizationQuery.data.confidence.overall}
            </Badge>
          ) : null}
        </div>

        {personalizationQuery.data ? (
          <div className="space-y-3 text-xs text-ink-muted">
            <p>{personalizationQuery.data.confidence.explanation}</p>
            <p className="inline-flex items-center gap-1.5 text-ink-subtle">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Recency decay half-scale:{' '}
              {personalizationQuery.data.inferredPreferences.recencyHalfLifeDays} days ·{' '}
              {personalizationQuery.data.safetyGuarantee}
            </p>
          </div>
        ) : null}

        {explanationsQuery.data && explanationsQuery.data.recommendations.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {explanationsQuery.data.recommendations.slice(0, 6).map((rec) => (
              <Link
                key={rec.dishId}
                to={`/dishes/${encodeURIComponent(rec.dishId)}`}
                className="rounded-2xl border border-border bg-bg p-4 text-xs transition-colors hover:border-primary"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-semibold text-ink">{rec.dishName}</p>
                  <Badge variant="lime">{Math.round(rec.score)}</Badge>
                </div>
                <p className="mt-0.5 text-ink-subtle">{rec.restaurantName}</p>
                {rec.explanations[0] ? (
                  <p className="mt-2 text-ink-muted">{rec.explanations[0]}</p>
                ) : null}
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
