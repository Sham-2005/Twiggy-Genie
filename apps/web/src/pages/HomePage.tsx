import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  CloudRain,
  Compass,
  Flame,
  Leaf,
  MapPin,
  PackageCheck,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import type { UserProfileDto } from '@twiggy/shared';
import { FoodCard, RestaurantCard } from '../components/domain/cards';
import { Badge, EmptyState, ErrorState, Skeleton } from '../components/ui/primitives';
import { SearchBar } from '../components/ui/search-bar';
import { ApiClientError, commerceApi, ordersApi, recommendationsApi } from '../lib/api-client';
import {
  formatOrderDateTime,
  formatOrderStatusLabel,
  getOrderStatusBadgeVariant,
} from '../lib/order-format';
import { formatPaise, useCartMutations, useCartQuery } from '../lib/use-cart';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../lib/use-favorites';
import { useUserProfileSummary } from '../lib/use-profile';
import { useAuthStore } from '../stores/auth-store';
import { useCartStore } from '../stores/cart-store';
import { useUiStore } from '../stores/ui-store';

const SPICE_LABELS = ['No spice', 'Mild', 'Gentle', 'Medium', 'Hot', 'Fiery'] as const;

function SectionHeader({
  title,
  subtitle,
  actionTo,
  actionLabel = 'View all',
  icon,
}: {
  title: string;
  subtitle?: string;
  actionTo?: string;
  actionLabel?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
            {title}
          </h2>
        </div>
        {subtitle ? <p className="mt-1 text-xs text-ink-muted sm:text-sm">{subtitle}</p> : null}
      </div>
      {actionTo ? (
        <Link
          to={actionTo}
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline sm:text-sm"
        >
          {actionLabel}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="space-y-3 rounded-2xl border border-border bg-surface p-3.5">
          <Skeleton className="aspect-[16/10] w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-5 w-1/3" />
        </div>
      ))}
    </div>
  );
}

function computeProfileCompletion(profile: UserProfileDto | undefined): {
  completed: number;
  total: number;
  percent: number;
} {
  if (!profile) return { completed: 0, total: 6, percent: 0 };
  const checks = [
    profile.fullName.trim().length > 0,
    profile.dietaryPreferences.length > 0,
    profile.cuisinePreferences.length > 0,
    profile.spicePreference !== null,
    profile.budgetMax !== null || profile.budgetMin !== null,
    profile.addresses.length > 0,
  ];
  const completed = checks.filter(Boolean).length;
  return {
    completed,
    total: checks.length,
    percent: Math.round((completed / checks.length) * 100),
  };
}

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const cartCount = useCartStore((s) => s.lastKnownItemCount);
  const pushToast = useUiStore((s) => s.pushToast);

  const profileSummary = useUserProfileSummary();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleDish, toggleRestaurant, isDishBusy, isRestaurantBusy } = useFavoriteMutations();
  const cartQuery = useCartQuery();
  const { addItem } = useCartMutations();

  const [searchQuery, setSearchQuery] = useState('');
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [feedbackByDishId, setFeedbackByDishId] = useState<Record<string, 'LIKE' | 'DISLIKE'>>({});
  const [feedbackDishId, setFeedbackDishId] = useState<string | null>(null);
  // Optional browser geolocation strictly requested on user click (never automatic, never displayed as raw coords).
  const [weatherCoords, setWeatherCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  const profile = profileSummary.profile;
  const preferredCity = profile?.preferredCity ?? undefined;
  const firstName = profile?.fullName.split(' ')[0] ?? user?.email.split('@')[0] ?? 'there';
  const completion = computeProfileCompletion(profile);

  const cartQtyByDishId = new Map(
    (cartQuery.data?.items ?? []).map((item) => [item.dishId, item.quantity]),
  );

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => commerceApi.listCategories(signal),
    staleTime: 10 * 60_000,
  });

  const coordsKey = weatherCoords
    ? `${weatherCoords.lat.toFixed(1)},${weatherCoords.lng.toFixed(1)}`
    : 'saved';

  const recsQuery = useQuery({
    queryKey: ['recommendations', 'home', preferredCity ?? 'all', coordsKey],
    queryFn: ({ signal }) =>
      recommendationsApi.getCombined(
        {
          city: preferredCity,
          ...(weatherCoords ? { lat: weatherCoords.lat, lng: weatherCoords.lng } : {}),
          limit: 8,
        },
        signal,
      ),
    staleTime: 5 * 60_000,
  });

  const handleRequestLocationWeather = () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoStatus('Location is not supported in this browser; using your saved address instead.');
      return;
    }
    setGeoLoading(true);
    setGeoStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        setWeatherCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoStatus('Using approximate area for local weather picks.');
      },
      () => {
        setGeoLoading(false);
        setGeoStatus('Location permission skipped; showing picks using saved preferences.');
      },
      { timeout: 6000, maximumAge: 15 * 60_000, enableHighAccuracy: false },
    );
  };

  const quickQuery = useQuery({
    queryKey: ['recommendations', 'quick', preferredCity ?? 'all'],
    queryFn: ({ signal }) =>
      recommendationsApi.getDishes(
        { city: preferredCity, quickDelivery: true, maxDeliveryMinutes: 35, limit: 4 },
        signal,
      ),
    staleTime: 2 * 60_000,
  });

  const trendingQuery = useQuery({
    queryKey: ['recommendations', 'trending', preferredCity ?? 'all'],
    queryFn: ({ signal }) => recommendationsApi.getTrending(preferredCity, 4, signal),
    staleTime: 2 * 60_000,
  });

  const recentOrdersQuery = useQuery({
    queryKey: ['orders', 'recent'],
    queryFn: ({ signal }) => ordersApi.listOrders(1, 3, signal),
    staleTime: 30_000,
  });

  const feedbackMutation = useMutation({
    mutationFn: (vars: { dishId: string; action: 'LIKE' | 'DISLIKE' }) =>
      recommendationsApi.sendFeedback({
        targetType: 'DISH',
        targetId: vars.dishId,
        action: vars.action,
      }),
    onSuccess: (res, vars) => {
      setFeedbackByDishId((prev) => ({
        ...prev,
        [vars.dishId]: res.action === 'DISLIKE' ? 'DISLIKE' : 'LIKE',
      }));
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      pushToast({
        title: res.action === 'LIKE' ? 'Saved as liked' : 'Feedback saved',
        variant: 'success',
      });
    },
    onError: (err) => {
      pushToast({
        title: 'Feedback failed',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
    onSettled: () => {
      setFeedbackDishId(null);
    },
  });

  const handleAddDish = (dish: { id: string; name: string; restaurantName: string }) => {
    setAddingDishId(dish.id);
    addItem.mutate(
      {
        dishId: dish.id,
        dishName: dish.name,
        restaurantName: dish.restaurantName,
        quantity: 1,
      },
      {
        onSettled: () => {
          setAddingDishId(null);
        },
      },
    );
  };

  const handleFeedback = (dishId: string, action: 'LIKE' | 'DISLIKE') => {
    setFeedbackDishId(dishId);
    feedbackMutation.mutate({ dishId, action });
  };

  const submitSearch = (q: string) => {
    const trimmed = q.trim();
    void navigate(trimmed ? `/discover?q=${encodeURIComponent(trimmed)}` : '/discover');
  };

  const budgetLabel = (() => {
    if (!profile) return null;
    if (profile.budgetMin !== null && profile.budgetMax !== null) {
      return `₹${profile.budgetMin}–₹${profile.budgetMax}`;
    }
    if (profile.budgetMax !== null) return `Up to ₹${profile.budgetMax}`;
    if (profile.budgetMin !== null) return `From ₹${profile.budgetMin}`;
    return null;
  })();

  return (
    <div className="space-y-8">
      {/* A. Personalized Welcome */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="rounded-3xl bg-primary px-6 py-8 text-white shadow-[var(--shadow-card)] sm:px-10 sm:py-9"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/85">
          <Badge variant="lime">Personalized dashboard</Badge>
          {preferredCity ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5">
              <MapPin className="h-3 w-3 text-secondary" aria-hidden="true" />
              {preferredCity}
            </span>
          ) : null}
          {profile?.dietaryPreferences.map((pref) => (
            <span
              key={pref.code}
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5"
            >
              <Leaf className="h-3 w-3 text-secondary" aria-hidden="true" />
              {pref.label}
            </span>
          ))}
          {profile && profile.cuisinePreferences.length > 0 ? (
            <span className="rounded-full bg-white/10 px-2.5 py-0.5">
              {profile.cuisinePreferences.slice(0, 2).join(', ')}
              {profile.cuisinePreferences.length > 2
                ? ` +${profile.cuisinePreferences.length - 2}`
                : ''}
            </span>
          ) : null}
        </div>

        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Welcome back, {firstName}.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-white/80 sm:text-base">
          Your personalized hub for diet-safe food discovery, recommendations, and recent orders.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              onSubmit={submitSearch}
              placeholder='Try "vegetarian South Indian under ₹250" or "paneer without nuts"'
            />
          </div>
          <Link
            to="/genie"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-secondary px-5 text-sm font-semibold text-primary transition-opacity hover:opacity-95"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Ask AI Genie
          </Link>
        </div>

        {profile && completion.percent < 100 ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/10 px-4 py-3 text-xs">
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-white">
                  Profile completion: {completion.completed}/{completion.total}
                </span>
                <span className="font-semibold text-secondary">{completion.percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full bg-secondary transition-[width] duration-300"
                  style={{ width: `${completion.percent}%` }}
                />
              </div>
            </div>
            <Link to="/profile" className="shrink-0 font-semibold text-secondary hover:underline">
              Complete profile
            </Link>
          </div>
        ) : null}
      </motion.section>

      {/* B. Quick Actions */}
      <nav
        aria-label="Quick actions"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        <Link
          to="/discover"
          className="flex items-center gap-2.5 rounded-2xl border border-border bg-surface p-3.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] transition-colors hover:border-primary hover:bg-primary-light hover:text-primary"
        >
          <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
          Discover food
        </Link>
        <Link
          to="/restaurants"
          className="flex items-center gap-2.5 rounded-2xl border border-border bg-surface p-3.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] transition-colors hover:border-primary hover:bg-primary-light hover:text-primary"
        >
          <Store className="h-4 w-4 text-primary" aria-hidden="true" />
          Restaurants
        </Link>
        <Link
          to="/cart"
          className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] transition-colors hover:border-primary hover:bg-primary-light hover:text-primary"
        >
          <span className="flex items-center gap-2.5">
            <ShoppingBag className="h-4 w-4 text-accent" aria-hidden="true" />
            Cart
          </span>
          {cartCount > 0 ? <Badge variant="accent">{cartCount}</Badge> : null}
        </Link>
        <Link
          to="/orders"
          className="flex items-center gap-2.5 rounded-2xl border border-border bg-surface p-3.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] transition-colors hover:border-primary hover:bg-primary-light hover:text-primary"
        >
          <PackageCheck className="h-4 w-4 text-primary" aria-hidden="true" />
          Orders
        </Link>
        <Link
          to="/profile"
          className="col-span-2 flex items-center gap-2.5 rounded-2xl border border-border bg-surface p-3.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] transition-colors hover:border-primary hover:bg-primary-light hover:text-primary sm:col-span-1"
        >
          <User className="h-4 w-4 text-primary" aria-hidden="true" />
          Profile
        </Link>
      </nav>

      {/* C. Dietary Preference Summary & Recent Orders */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section
          aria-label="Dietary preference summary"
          className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] lg:col-span-1"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">Your preferences</h2>
            </div>
            <Link to="/profile" className="text-xs font-semibold text-primary hover:underline">
              Edit
            </Link>
          </div>

          {profileSummary.isLoading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ) : profileSummary.isError || !profile ? (
            <ErrorState
              title="Preferences unavailable"
              message="Unable to load your saved preferences right now."
              onRetry={() => {
                void profileSummary.refetch();
              }}
            />
          ) : (
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="font-medium text-ink-subtle">Diet type</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {profile.dietaryPreferences.length > 0 ? (
                    profile.dietaryPreferences.map((d) => (
                      <Badge key={d.code} variant="success">
                        {d.label}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-ink-muted">No preference set</span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="font-medium text-ink-subtle">Allergies excluded</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {profile.allergies.length > 0 ? (
                    profile.allergies.map((a) => (
                      <Badge key={a.code} variant="warning">
                        <ShieldAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                        {a.label} ({a.severity.toLowerCase()})
                      </Badge>
                    ))
                  ) : (
                    <span className="text-ink-muted">None listed</span>
                  )}
                </dd>
              </div>

              <div>
                <dt className="font-medium text-ink-subtle">Cuisine preferences</dt>
                <dd className="mt-1 text-ink">
                  {profile.cuisinePreferences.length > 0
                    ? profile.cuisinePreferences.join(', ')
                    : 'Any cuisine'}
                </dd>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                <div>
                  <dt className="font-medium text-ink-subtle">Spice level</dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {profile.spicePreference !== null
                      ? `${SPICE_LABELS[profile.spicePreference] ?? 'Medium'} (${profile.spicePreference}/5)`
                      : 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-ink-subtle">Budget</dt>
                  <dd className="mt-0.5 font-semibold text-ink">{budgetLabel ?? 'Flexible'}</dd>
                </div>
              </div>
            </dl>
          )}
        </section>

        <section
          aria-label="Recent orders"
          className="space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">Recent orders</h2>
            </div>
            <Link
              to="/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentOrdersQuery.isLoading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          ) : recentOrdersQuery.isError ? (
            <ErrorState
              title="Unable to load recent orders"
              message="Other dashboard sections remain available."
              onRetry={() => {
                void recentOrdersQuery.refetch();
              }}
            />
          ) : (recentOrdersQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="No recent orders yet"
              description="Once you place an order, you can track and revisit it right here."
            />
          ) : (
            <ul className="space-y-2.5">
              {recentOrdersQuery.data?.items.map((order) => (
                <li
                  key={order.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-bg px-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                        {order.orderNumber}
                      </code>
                      <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                        {formatOrderStatusLabel(order.status)}
                      </Badge>
                    </div>
                    <p className="truncate text-sm font-medium text-ink">{order.restaurant.name}</p>
                    <p className="text-[11px] text-ink-subtle">
                      Placed {formatOrderDateTime(order.placedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-display text-lg font-bold text-ink tabular-nums">
                      {formatPaise(order.pricing.totalPaise)}
                    </span>
                    <Link
                      to={`/orders/${encodeURIComponent(order.id)}`}
                      className="inline-flex h-8 items-center rounded-lg border border-border-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                    >
                      View order
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Cuisine Navigation */}
      <section className="space-y-4">
        <SectionHeader
          title="Explore by cuisine"
          subtitle="Jump straight into verified menus filtered by category."
          actionTo="/restaurants"
          actionLabel="All restaurants"
          icon={<UtensilsCrossed className="h-5 w-5 text-primary" aria-hidden="true" />}
        />

        {categoriesQuery.isLoading ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-28 rounded-full" />
            ))}
          </div>
        ) : categoriesQuery.isError ? (
          <ErrorState
            title="Unable to load categories"
            message="Please retry to browse cuisine categories."
            onRetry={() => {
              void categoriesQuery.refetch();
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {(categoriesQuery.data ?? []).map((cat) => (
              <Link
                key={cat.id}
                to={`/discover?cuisine=${encodeURIComponent(cat.name)}`}
                className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-primary hover:bg-primary-light hover:text-primary sm:text-sm"
              >
                <span>{cat.name}</span>
                <span className="text-[11px] text-ink-subtle">{cat.restaurantCount}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* D. Personalized Food Recommendations */}
      {(() => {
        const ctx = recsQuery.data?.context;
        const mealTitle = (() => {
          switch (ctx?.mealSlot) {
            case 'breakfast':
              return 'Recommended for breakfast';
            case 'lunch':
              return 'Recommended for lunch';
            case 'snacks':
              return 'Evening snack picks';
            case 'dinner':
              return 'Recommended for dinner';
            case 'late_night':
              return 'Late-night picks';
            default:
              return 'Recommended dishes for you';
          }
        })();
        const weatherDishes =
          ctx?.weather && ctx.weather !== 'clear'
            ? (recsQuery.data?.dishes.filter((r) =>
                r.explanations.some((e) => e.toLowerCase().includes(ctx.weather ?? '')),
              ) ?? [])
            : [];
        const seasonalDishes = ctx?.season
          ? (recsQuery.data?.dishes.filter((r) =>
              r.explanations.some((e) => e.toLowerCase().includes(`${ctx.season ?? ''} season`)),
            ) ?? [])
          : [];

        return (
          <>
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
                    <h2 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
                      {mealTitle}
                    </h2>
                    {ctx?.season ? (
                      <Badge variant="neutral">
                        <Sun className="mr-1 h-3 w-3" aria-hidden="true" />
                        {ctx.season.charAt(0).toUpperCase() + ctx.season.slice(1)} season
                      </Badge>
                    ) : null}
                    {ctx?.weatherSummary && ctx.weatherSource !== 'none' ? (
                      <Badge variant="lime">
                        <CloudRain className="mr-1 h-3 w-3" aria-hidden="true" />
                        {ctx.weatherSummary}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-ink-muted sm:text-sm">
                    {ctx?.timezone
                      ? `Ranked for ${ctx.mealSlot.replace('_', '-')} (${ctx.timezone}) using your dietary, allergy, and taste preferences.`
                      : 'Ranked using dietary compatibility, taste, ratings, and availability.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={geoLoading}
                    onClick={handleRequestLocationWeather}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 text-xs font-medium text-ink transition-colors hover:border-primary hover:text-primary disabled:opacity-60"
                  >
                    <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    {geoLoading ? 'Checking area…' : 'Use location for weather'}
                  </button>
                  <Link
                    to="/discover"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline sm:text-sm"
                  >
                    Explore more
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {geoStatus ? (
                <p className="text-xs text-ink-subtle" role="status">
                  {geoStatus}
                </p>
              ) : null}

              {recsQuery.isLoading ? (
                <CardGridSkeleton count={4} />
              ) : recsQuery.isError ? (
                <ErrorState
                  title="Unable to load recommendations"
                  message={
                    recsQuery.error instanceof Error ? recsQuery.error.message : 'Please try again.'
                  }
                  onRetry={() => {
                    void recsQuery.refetch();
                  }}
                />
              ) : (recsQuery.data?.dishes.length ?? 0) === 0 ? (
                <EmptyState
                  title="No matching dishes right now"
                  description="Try adjusting your city or dietary filters on Discover to broaden your results."
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {recsQuery.data?.dishes.slice(0, 4).map((rec) => (
                    <FoodCard
                      key={rec.dish.id}
                      dish={rec.dish}
                      matchScore={rec.score}
                      explanation={rec.explanations[0]}
                      cartQuantity={cartQtyByDishId.get(rec.dish.id)}
                      adding={addItem.isPending && addingDishId === rec.dish.id}
                      activeFeedback={feedbackByDishId[rec.dish.id]}
                      feedbackBusy={feedbackMutation.isPending && feedbackDishId === rec.dish.id}
                      isFavorite={favoritesQuery.dishIdSet.has(rec.dish.id)}
                      favoriteBusy={isDishBusy(rec.dish.id)}
                      onToggleFavorite={toggleDish}
                      onAdd={() => {
                        handleAddDish(rec.dish);
                      }}
                      onFeedback={handleFeedback}
                      onOpen={(dishId) => {
                        void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                      }}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Perfect for current weather (only shown when real weather context & matches exist) */}
            {weatherDishes.length > 0 && ctx?.weather ? (
              <section className="space-y-4">
                <SectionHeader
                  title="Perfect for the current weather"
                  subtitle={
                    ctx.weatherSummary
                      ? `${ctx.weatherSummary} — strictly filtered by your saved dietary and allergy settings.`
                      : 'Filtered by your saved dietary, allergy, and availability settings.'
                  }
                  actionTo="/discover"
                  icon={<CloudRain className="h-5 w-5 text-primary" aria-hidden="true" />}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {weatherDishes.slice(0, 4).map((rec) => (
                    <FoodCard
                      key={`weather-${rec.dish.id}`}
                      dish={rec.dish}
                      matchScore={rec.score}
                      explanation={
                        rec.explanations.find((e) => e.toLowerCase().includes(ctx.weather ?? '')) ??
                        rec.explanations[0]
                      }
                      cartQuantity={cartQtyByDishId.get(rec.dish.id)}
                      adding={addItem.isPending && addingDishId === rec.dish.id}
                      isFavorite={favoritesQuery.dishIdSet.has(rec.dish.id)}
                      favoriteBusy={isDishBusy(rec.dish.id)}
                      onToggleFavorite={toggleDish}
                      onAdd={() => {
                        handleAddDish(rec.dish);
                      }}
                      onOpen={(dishId) => {
                        void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                      }}
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Seasonal picks (food-oriented only, shown only when matches exist) */}
            {seasonalDishes.length > 0 && ctx?.season ? (
              <section className="space-y-4">
                <SectionHeader
                  title="Seasonal picks"
                  subtitle={`Available dishes suited for ${ctx.season} season in India — food preferences only, not medical advice.`}
                  actionTo="/discover"
                  icon={<Sun className="h-5 w-5 text-accent" aria-hidden="true" />}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {seasonalDishes.slice(0, 4).map((rec) => (
                    <FoodCard
                      key={`season-${rec.dish.id}`}
                      dish={rec.dish}
                      matchScore={rec.score}
                      explanation={
                        rec.explanations.find((e) =>
                          e.toLowerCase().includes(`${ctx.season ?? ''} season`),
                        ) ?? rec.explanations[0]
                      }
                      cartQuantity={cartQtyByDishId.get(rec.dish.id)}
                      adding={addItem.isPending && addingDishId === rec.dish.id}
                      isFavorite={favoritesQuery.dishIdSet.has(rec.dish.id)}
                      favoriteBusy={isDishBusy(rec.dish.id)}
                      onToggleFavorite={toggleDish}
                      onAdd={() => {
                        handleAddDish(rec.dish);
                      }}
                      onOpen={(dishId) => {
                        void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                      }}
                    />
                  ))}
                </div>
              </section>
            ) : null}
          </>
        );
      })()}

      {/* Recommended Restaurants */}
      <section className="space-y-4">
        <SectionHeader
          title="Recommended restaurants"
          subtitle="Open kitchens ranked for your saved diet, cuisines, and location."
          actionTo="/restaurants"
          actionLabel="Browse directory"
          icon={<Store className="h-5 w-5 text-primary" aria-hidden="true" />}
        />

        {recsQuery.isLoading ? (
          <CardGridSkeleton count={3} />
        ) : recsQuery.isError ? (
          <ErrorState
            title="Unable to load restaurant picks"
            message="Please retry to load personalized restaurants."
            onRetry={() => {
              void recsQuery.refetch();
            }}
          />
        ) : (recsQuery.data?.restaurants.length ?? 0) === 0 ? (
          <EmptyState
            title="No open restaurants match your preferences"
            description="Browse the full restaurant directory to check opening hours and availability."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {recsQuery.data?.restaurants.slice(0, 3).map((rec) => (
              <RestaurantCard
                key={rec.restaurant.id}
                restaurant={rec.restaurant}
                matchScore={rec.score}
                explanation={rec.explanations[0]}
                isFavorite={favoritesQuery.restaurantIdSet.has(rec.restaurant.id)}
                favoriteBusy={isRestaurantBusy(rec.restaurant.id)}
                onToggleFavorite={toggleRestaurant}
                onOpen={(id) => {
                  void navigate(`/restaurants/${encodeURIComponent(id)}`);
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* Quick Delivery Picks */}
      <section className="space-y-4">
        <SectionHeader
          title="Quick delivery picks"
          subtitle="Estimated under 35 minutes from available kitchens."
          actionTo="/discover?availableOnly=true"
          icon={<Clock className="h-5 w-5 text-accent" aria-hidden="true" />}
        />

        {quickQuery.isLoading ? (
          <CardGridSkeleton count={4} />
        ) : quickQuery.isError ? (
          <ErrorState
            title="Unable to load quick delivery picks"
            message="Please retry to load fast options."
            onRetry={() => {
              void quickQuery.refetch();
            }}
          />
        ) : (quickQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            title="No quick-delivery dishes available"
            description="Try exploring all open restaurants in your area."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {quickQuery.data?.items.map((rec) => (
              <FoodCard
                key={rec.dish.id}
                dish={rec.dish}
                explanation={rec.explanations[0]}
                cartQuantity={cartQtyByDishId.get(rec.dish.id)}
                adding={addItem.isPending && addingDishId === rec.dish.id}
                isFavorite={favoritesQuery.dishIdSet.has(rec.dish.id)}
                favoriteBusy={isDishBusy(rec.dish.id)}
                onToggleFavorite={toggleDish}
                onAdd={() => {
                  handleAddDish(rec.dish);
                }}
                onOpen={(dishId) => {
                  void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* E. Trending Foods */}
      <section className="space-y-4">
        <SectionHeader
          title="Trending now"
          subtitle={
            trendingQuery.data?.basis ??
            'Top-rated available dishes filtered by your dietary and allergy profile.'
          }
          actionTo="/discover"
          icon={<Flame className="h-5 w-5 text-accent" aria-hidden="true" />}
        />

        {trendingQuery.isLoading ? (
          <CardGridSkeleton count={4} />
        ) : trendingQuery.isError ? (
          <ErrorState
            title="Unable to load trending dishes"
            message="Please try again in a moment."
            onRetry={() => {
              void trendingQuery.refetch();
            }}
          />
        ) : (trendingQuery.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            title="No trending dishes available"
            description="Check back later or explore Discover for more options."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {trendingQuery.data?.items.map((dish) => (
              <FoodCard
                key={dish.id}
                dish={dish}
                cartQuantity={cartQtyByDishId.get(dish.id)}
                adding={addItem.isPending && addingDishId === dish.id}
                activeFeedback={feedbackByDishId[dish.id]}
                feedbackBusy={feedbackMutation.isPending && feedbackDishId === dish.id}
                isFavorite={favoritesQuery.dishIdSet.has(dish.id)}
                favoriteBusy={isDishBusy(dish.id)}
                onToggleFavorite={toggleDish}
                onAdd={() => {
                  handleAddDish(dish);
                }}
                onFeedback={handleFeedback}
                onOpen={(dishId) => {
                  void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                }}
              />
            ))}
          </div>
        )}
      </section>

      {recsQuery.data?.safetyDisclaimer ? (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{recsQuery.data.safetyDisclaimer}</p>
        </div>
      ) : null}
    </div>
  );
}
