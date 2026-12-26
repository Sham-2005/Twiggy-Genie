import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Lock,
  MapPin,
  Store,
} from 'lucide-react';
import { FoodCard } from '../components/domain/cards';
import { EtaDisplay, RatingDisplay } from '../components/domain/food-display';
import { Badge, Button, EmptyState, ErrorState, LoadingSpinner } from '../components/ui/primitives';
import { SearchBar } from '../components/ui/search-bar';
import { commerceApi } from '../lib/api-client';
import { useCartMutations, useCartQuery } from '../lib/use-cart';
import { useDebouncedValue } from '../lib/use-debounce';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../lib/use-favorites';
import { useUserProfileSummary } from '../lib/use-profile';
import { cn } from '../lib/cn';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function RestaurantDetailPage() {
  const { restaurantId = '' } = useParams();
  const navigate = useNavigate();
  const { savedAllergyCodes, defaultCoords } = useUserProfileSummary();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleDish, toggleRestaurant, isDishBusy, isRestaurantBusy } = useFavoriteMutations();
  const cartQuery = useCartQuery();
  const { addItem } = useCartMutations();
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  const [menuQuery, setMenuQuery] = useState('');
  const [vegFilter, setVegFilter] = useState<'ALL' | 'VEG' | 'EGG' | 'NONVEG'>('ALL');
  const [jainOnly, setJainOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [menuPage, setMenuPage] = useState(1);

  const debouncedMenuQuery = useDebouncedValue(menuQuery.trim(), 250);

  const detailQuery = useQuery({
    queryKey: ['restaurant', restaurantId, defaultCoords],
    enabled: Boolean(restaurantId),
    queryFn: ({ signal }) =>
      commerceApi.getRestaurant(restaurantId, defaultCoords ?? undefined, signal),
  });

  const menuQueryParams = {
    q: debouncedMenuQuery || undefined,
    vegType: vegFilter !== 'ALL' ? vegFilter : undefined,
    jainFriendly: jainOnly ? true : undefined,
    availableOnly: availableOnly ? true : undefined,
    excludeAllergens: savedAllergyCodes.length > 0 ? savedAllergyCodes.join(',') : undefined,
    page: menuPage,
    limit: 24,
    sortBy: 'rating',
    sortOrder: 'desc',
  };

  const menuResQuery = useQuery({
    queryKey: ['restaurant-menu', restaurantId, menuQueryParams],
    enabled: Boolean(restaurantId),
    queryFn: ({ signal }) => commerceApi.getRestaurantMenu(restaurantId, menuQueryParams, signal),
  });

  if (detailQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <LoadingSpinner label="Loading restaurant details…" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        title="Restaurant not found"
        message={
          detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Unable to load this restaurant.'
        }
        onRetry={() => {
          void detailQuery.refetch();
        }}
      />
    );
  }

  const restaurant = detailQuery.data;
  const priceLabel = '₹'.repeat(Math.max(1, Math.min(4, restaurant.priceBand)));
  const isClosed = !restaurant.availability.isOpen || !restaurant.isCurrentlyOpen;
  const menuItems = menuResQuery.data?.items ?? [];
  const menuPagination = menuResQuery.data?.pagination;
  const cartQtyByDishId = new Map(
    (cartQuery.data?.items ?? []).map((item) => [item.dishId, item.quantity]),
  );

  return (
    <div className="space-y-6">
      <Link
        to="/restaurants"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to restaurants
      </Link>

      <section className="overflow-hidden rounded-3xl border border-border bg-surface shadow-[var(--shadow-card)]">
        <div className="flex flex-col justify-between gap-4 bg-primary px-6 py-8 text-white sm:flex-row sm:items-end sm:px-8">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-secondary">
                <Store className="h-5 w-5" aria-hidden="true" />
              </div>
              <Badge variant={isClosed ? 'neutral' : 'lime'}>
                {isClosed ? 'Closed now' : 'Open now'}
              </Badge>
              <Badge variant="primary" className="border border-white/20 bg-white/10 text-white">
                {restaurant.cuisine}
              </Badge>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight">{restaurant.name}</h1>
            <p className="max-w-2xl text-sm text-white/80">{restaurant.description}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={
                  favoritesQuery.restaurantIdSet.has(restaurant.id)
                    ? `Remove ${restaurant.name} from favorites`
                    : `Save ${restaurant.name} to favorites`
                }
                aria-pressed={favoritesQuery.restaurantIdSet.has(restaurant.id)}
                disabled={isRestaurantBusy(restaurant.id)}
                onClick={() => {
                  toggleRestaurant(
                    restaurant.id,
                    favoritesQuery.restaurantIdSet.has(restaurant.id),
                  );
                }}
                className={cn(
                  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-60',
                  favoritesQuery.restaurantIdSet.has(restaurant.id)
                    ? 'border-accent bg-surface text-accent'
                    : 'border-white/30 bg-white/15 text-white hover:bg-white/25',
                )}
              >
                <Heart
                  className={cn(
                    'h-4 w-4',
                    favoritesQuery.restaurantIdSet.has(restaurant.id) && 'fill-current',
                  )}
                  aria-hidden="true"
                />
                {favoritesQuery.restaurantIdSet.has(restaurant.id) ? 'Saved' : 'Save'}
              </button>
              <div className="rounded-xl bg-white px-3 py-1.5">
                <RatingDisplay rating={restaurant.rating} />
              </div>
            </div>
            <p className="text-xs text-white/80">
              {priceLabel} · {restaurant.dishCount} menu items
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-3">
          <div className="space-y-1 rounded-2xl border border-border bg-bg p-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-subtle">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              Location
            </p>
            <p className="text-sm font-semibold text-ink">{restaurant.city}</p>
            <p className="text-xs text-ink-muted">
              {restaurant.lat.toFixed(4)}, {restaurant.lng.toFixed(4)}
            </p>
          </div>

          <div className="space-y-1 rounded-2xl border border-border bg-bg p-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-subtle">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Hours ({restaurant.availability.timezone})
            </p>
            <p className="text-sm font-semibold text-ink">{restaurant.openHoursRaw}</p>
            <p className="text-xs text-ink-muted">
              Status: {restaurant.availability.reason.replaceAll('_', ' ').toLowerCase()}
            </p>
          </div>

          <div className="space-y-1 rounded-2xl border border-border bg-bg p-4">
            <p className="text-xs font-medium text-ink-subtle">Delivery estimate</p>
            {restaurant.deliveryEstimate ? (
              <>
                <EtaDisplay minutes={restaurant.deliveryEstimate.estimatedDeliveryMinutes} />
                <p className="text-[11px] text-ink-muted">
                  ~{restaurant.deliveryEstimate.distanceKm.toFixed(1)} km ·{' '}
                  {restaurant.deliveryEstimate.disclaimer}
                </p>
              </>
            ) : restaurant.avgPrepMinutes !== null ? (
              <>
                <EtaDisplay minutes={restaurant.avgPrepMinutes} />
                <p className="text-[11px] text-ink-muted">
                  Average prep time (add address coordinates for travel estimate).
                </p>
              </>
            ) : (
              <p className="text-xs text-ink-muted">Estimate unavailable</p>
            )}
          </div>
        </div>

        {restaurant.hours.length > 0 ? (
          <div className="border-t border-border px-6 py-4">
            <p className="mb-2 text-xs font-semibold text-ink-muted">Weekly schedule</p>
            <div className="flex flex-wrap gap-2">
              {restaurant.hours.map((h) => (
                <span
                  key={h.dayOfWeek}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-[11px]',
                    h.isClosed
                      ? 'border-border bg-surface-muted text-ink-subtle'
                      : 'border-border bg-surface text-ink',
                  )}
                >
                  <strong>{DAY_NAMES[h.dayOfWeek] ?? `D${h.dayOfWeek}`}</strong>:{' '}
                  {h.isClosed
                    ? 'Closed'
                    : `${h.openTime}–${h.closeTime}${h.closesNextDay ? ' (+1d)' : ''}`}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {isClosed ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>This restaurant is currently closed.</strong> You can browse the menu below, but
            items are not currently orderable.
          </p>
        </div>
      ) : null}

      {savedAllergyCodes.length > 0 ? (
        <div
          role="note"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-2.5 text-xs text-warning"
        >
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Hiding dishes flagged with your saved allergies:</span>
          {savedAllergyCodes.map((c) => (
            <Badge key={c} variant="warning">
              No {c.replace('_', ' ')}
            </Badge>
          ))}
        </div>
      ) : null}

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display text-2xl font-bold text-ink">Menu</h2>
          <div className="w-full sm:w-80">
            <SearchBar
              value={menuQuery}
              onChange={(val) => {
                setMenuQuery(val);
                setMenuPage(1);
              }}
              placeholder="Search dishes in this menu…"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'VEG', 'EGG', 'NONVEG'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={vegFilter === type}
              onClick={() => {
                setVegFilter(type);
                setMenuPage(1);
              }}
              className={cn(
                'cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                vegFilter === type
                  ? 'border-primary bg-primary text-white'
                  : 'border-border-strong bg-surface text-ink-muted hover:bg-surface-muted',
              )}
            >
              {type === 'ALL'
                ? 'All items'
                : type === 'VEG'
                  ? 'Veg'
                  : type === 'EGG'
                    ? 'Egg'
                    : 'Non-veg'}
            </button>
          ))}

          <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={jainOnly}
              onChange={(e) => {
                setJainOnly(e.target.checked);
                setMenuPage(1);
              }}
              className="h-4 w-4 rounded border-border-strong accent-primary"
            />
            Jain-friendly
          </label>

          <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(e) => {
                setAvailableOnly(e.target.checked);
                setMenuPage(1);
              }}
              className="h-4 w-4 rounded border-border-strong accent-primary"
            />
            Available only
          </label>
        </div>

        {menuResQuery.isLoading ? (
          <div className="flex min-h-[200px] items-center justify-center">
            <LoadingSpinner label="Loading menu…" />
          </div>
        ) : menuResQuery.isError ? (
          <ErrorState
            title="Unable to load menu"
            message="Please retry to view this restaurant’s dishes."
            onRetry={() => {
              void menuResQuery.refetch();
            }}
          />
        ) : menuItems.length === 0 ? (
          <EmptyState
            title="No dishes match your filters"
            description="Try clearing the menu search or dietary toggles."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {menuItems.map((dish) => (
                <FoodCard
                  key={dish.id}
                  dish={dish}
                  cartQuantity={cartQtyByDishId.get(dish.id)}
                  adding={addItem.isPending && addingDishId === dish.id}
                  isFavorite={favoritesQuery.dishIdSet.has(dish.id)}
                  favoriteBusy={isDishBusy(dish.id)}
                  onToggleFavorite={toggleDish}
                  onAdd={(dishId) => {
                    setAddingDishId(dishId);
                    addItem.mutate(
                      {
                        dishId,
                        dishName: dish.name,
                        restaurantName: restaurant.name,
                        quantity: 1,
                      },
                      {
                        onSettled: () => {
                          setAddingDishId(null);
                        },
                      },
                    );
                  }}
                  onOpen={(dishId) => {
                    void navigate(`/dishes/${encodeURIComponent(dishId)}`);
                  }}
                />
              ))}
            </div>

            {menuPagination && menuPagination.totalPages > 1 ? (
              <nav
                aria-label="Menu pagination"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3"
              >
                <p className="text-xs text-ink-muted">
                  Page <strong>{menuPagination.page}</strong> of{' '}
                  <strong>{menuPagination.totalPages}</strong> ({menuPagination.total} dishes)
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!menuPagination.hasPrevPage}
                    leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setMenuPage((p) => Math.max(1, p - 1));
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!menuPagination.hasNextPage}
                    rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setMenuPage((p) => p + 1);
                    }}
                  >
                    Next
                  </Button>
                </div>
              </nav>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
