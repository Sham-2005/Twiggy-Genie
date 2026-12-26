import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  MapPin,
  Plus,
  Store,
  Trash2,
} from 'lucide-react';
import {
  AllergenWarning,
  DietaryBadge,
  EtaDisplay,
  PriceDisplay,
  RatingDisplay,
} from '../components/domain/food-display';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  SafeImage,
  Skeleton,
} from '../components/ui/primitives';
import { useCartMutations, useCartQuery } from '../lib/use-cart';
import {
  useFavoriteDishesQuery,
  useFavoriteMutations,
  useFavoriteRestaurantsQuery,
} from '../lib/use-favorites';

const PAGE_SIZE = 12;

export function FavouritesPage() {
  const [dishPage, setDishPage] = useState(1);
  const [restaurantPage, setRestaurantPage] = useState(1);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  const dishesQuery = useFavoriteDishesQuery(dishPage, PAGE_SIZE);
  const restaurantsQuery = useFavoriteRestaurantsQuery(restaurantPage, PAGE_SIZE);
  const cartQuery = useCartQuery();
  const { addItem } = useCartMutations();
  const { toggleDish, toggleRestaurant, isDishBusy, isRestaurantBusy } = useFavoriteMutations();

  const cartQtyByDishId = new Map(
    (cartQuery.data?.items ?? []).map((item) => [item.dishId, item.quantity]),
  );

  const handleAddDish = (dish: {
    id: string;
    name: string;
    restaurantName: string;
    isOrderable: boolean;
  }) => {
    if (!dish.isOrderable || addingDishId !== null || addItem.isPending) return;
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

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Heart className="h-6 w-6 fill-accent text-accent" aria-hidden="true" />
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Favorites</h1>
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Your saved dishes and restaurants with live availability and backend-verified pricing.
          </p>
        </div>
        <Link
          to="/discover"
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted"
        >
          <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
          Discover more
        </Link>
      </div>

      {/* Section 1: Saved Dishes */}
      <section aria-labelledby="saved-dishes-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="saved-dishes-heading" className="font-display text-2xl font-bold text-ink">
            Saved Dishes
            {dishesQuery.data ? (
              <span className="ml-2 text-base font-medium text-ink-subtle">
                ({dishesQuery.data.pagination.total})
              </span>
            ) : null}
          </h2>
        </div>

        {dishesQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-72 w-full rounded-2xl" />
            ))}
          </div>
        ) : dishesQuery.isError || !dishesQuery.data ? (
          <ErrorState
            title="Unable to load saved dishes"
            message={
              dishesQuery.error instanceof Error
                ? dishesQuery.error.message
                : 'Please try again shortly.'
            }
            onRetry={() => {
              void dishesQuery.refetch();
            }}
          />
        ) : dishesQuery.data.items.length === 0 ? (
          <EmptyState
            title="No saved dishes yet"
            description="Tap the heart icon on any dish to keep it handy for quick reordering."
            action={
              <Link
                to="/discover"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white hover:bg-primary-hover"
              >
                Explore dishes
              </Link>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {dishesQuery.data.items.map(({ id, dish }) => {
                const qtyInCart = cartQtyByDishId.get(dish.id) ?? 0;
                const unavailableLabel = !dish.isAvailable
                  ? 'Unavailable'
                  : !dish.isOrderable
                    ? 'Restaurant closed'
                    : null;

                return (
                  <article
                    key={id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]"
                  >
                    <div className="relative">
                      <Link to={`/dishes/${encodeURIComponent(dish.id)}`} className="block">
                        <SafeImage
                          src={dish.imageUrl}
                          alt={dish.name}
                          aspectRatio="aspect-[16/10]"
                        />
                      </Link>
                      {unavailableLabel ? (
                        <span className="absolute top-2 left-2 rounded-lg bg-ink/85 px-2 py-0.5 text-[10px] font-semibold text-white">
                          {unavailableLabel}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        aria-label={`Remove ${dish.name} from favorites`}
                        aria-pressed={true}
                        disabled={isDishBusy(dish.id)}
                        onClick={() => {
                          toggleDish(dish.id, true);
                        }}
                        className="absolute top-2 right-2 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-accent bg-surface text-accent shadow-sm hover:bg-accent-soft disabled:opacity-50"
                      >
                        <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="mt-3 flex flex-1 flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <DietaryBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
                        <RatingDisplay rating={dish.rating} />
                      </div>

                      <div>
                        <Link
                          to={`/dishes/${encodeURIComponent(dish.id)}`}
                          className="line-clamp-1 text-sm font-semibold text-ink hover:text-primary"
                        >
                          {dish.name}
                        </Link>
                        <Link
                          to={`/restaurants/${encodeURIComponent(dish.restaurantId)}`}
                          className="mt-0.5 line-clamp-1 text-xs text-ink-muted hover:text-primary hover:underline"
                        >
                          {dish.restaurantName} · {dish.restaurantCity}
                        </Link>
                      </div>

                      {dish.allergens.length > 0 ? (
                        <AllergenWarning allergens={dish.allergens} className="w-fit" />
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <PriceDisplay rupees={dish.price} />
                        <Badge variant={dish.isOrderable ? 'success' : 'neutral'}>
                          {unavailableLabel ?? 'Available'}
                        </Badge>
                      </div>

                      <div className="mt-auto space-y-2 pt-2">
                        <Button
                          size="sm"
                          className="w-full"
                          variant={dish.isOrderable ? 'primary' : 'outline'}
                          loading={addItem.isPending && addingDishId === dish.id}
                          disabled={
                            !dish.isOrderable || (addItem.isPending && addingDishId === dish.id)
                          }
                          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() => {
                            handleAddDish(dish);
                          }}
                        >
                          {unavailableLabel ??
                            (qtyInCart > 0 ? `Add (${qtyInCart})` : 'Add to cart')}
                        </Button>
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            to={`/dishes/${encodeURIComponent(dish.id)}`}
                            className="inline-flex h-8 flex-1 items-center justify-center rounded-lg border border-border-strong bg-surface px-2.5 text-xs font-medium text-ink hover:bg-surface-muted"
                          >
                            View dish
                          </Link>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isDishBusy(dish.id)}
                            aria-label={`Remove ${dish.name}`}
                            onClick={() => {
                              toggleDish(dish.id, true);
                            }}
                          >
                            <Trash2
                              className="h-3.5 w-3.5 text-ink-subtle hover:text-danger"
                              aria-hidden="true"
                            />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {dishesQuery.data.pagination.totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-border pt-4">
                <p className="text-xs text-ink-muted">
                  Page {dishesQuery.data.pagination.page} of{' '}
                  {dishesQuery.data.pagination.totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!dishesQuery.data.pagination.hasPrevPage}
                    leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setDishPage((p) => Math.max(1, p - 1));
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!dishesQuery.data.pagination.hasNextPage}
                    onClick={() => {
                      setDishPage((p) => p + 1);
                    }}
                  >
                    Next
                    <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* Section 2: Saved Restaurants */}
      <section aria-labelledby="saved-restaurants-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="saved-restaurants-heading" className="font-display text-2xl font-bold text-ink">
            Saved Restaurants
            {restaurantsQuery.data ? (
              <span className="ml-2 text-base font-medium text-ink-subtle">
                ({restaurantsQuery.data.pagination.total})
              </span>
            ) : null}
          </h2>
        </div>

        {restaurantsQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-48 w-full rounded-2xl" />
            ))}
          </div>
        ) : restaurantsQuery.isError || !restaurantsQuery.data ? (
          <ErrorState
            title="Unable to load saved restaurants"
            message={
              restaurantsQuery.error instanceof Error
                ? restaurantsQuery.error.message
                : 'Please try again shortly.'
            }
            onRetry={() => {
              void restaurantsQuery.refetch();
            }}
          />
        ) : restaurantsQuery.data.items.length === 0 ? (
          <EmptyState
            title="No saved restaurants yet"
            description="Bookmark kitchens you love to jump straight back to their live menus."
            action={
              <Link
                to="/restaurants"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white hover:bg-primary-hover"
              >
                <Store className="h-4 w-4" aria-hidden="true" />
                Browse restaurants
              </Link>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {restaurantsQuery.data.items.map(({ id, restaurant }) => (
                <article
                  key={id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Store className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <h3 className="truncate text-base font-semibold text-ink">
                          {restaurant.name}
                        </h3>
                      </div>
                      <p className="mt-0.5 text-xs text-ink-muted">{restaurant.cuisine}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${restaurant.name} from favorites`}
                      aria-pressed={true}
                      disabled={isRestaurantBusy(restaurant.id)}
                      onClick={() => {
                        toggleRestaurant(restaurant.id, true);
                      }}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-accent bg-surface text-accent hover:bg-accent-soft disabled:opacity-50"
                    >
                      <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                    <RatingDisplay rating={restaurant.rating} />
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {restaurant.city}
                    </span>
                    {restaurant.avgPrepMinutes !== null ? (
                      <EtaDisplay minutes={restaurant.avgPrepMinutes + 15} />
                    ) : null}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge variant={restaurant.isCurrentlyOpen ? 'success' : 'neutral'}>
                      {restaurant.isCurrentlyOpen ? 'Open now' : 'Closed'}
                    </Badge>
                    <Badge variant={restaurant.isOpen ? 'lime' : 'neutral'}>
                      {restaurant.isOpen ? 'Accepting orders' : 'Temporarily unavailable'}
                    </Badge>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                    <Link
                      to={`/restaurants/${encodeURIComponent(restaurant.id)}`}
                      className="inline-flex h-9 flex-1 items-center justify-center rounded-xl bg-primary px-3 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      View restaurant
                    </Link>
                    <Link
                      to={`/restaurants/${encodeURIComponent(restaurant.id)}`}
                      className="inline-flex h-9 flex-1 items-center justify-center rounded-xl border border-border-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted"
                    >
                      View menu
                    </Link>
                  </div>
                </article>
              ))}
            </div>

            {restaurantsQuery.data.pagination.totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-border pt-4">
                <p className="text-xs text-ink-muted">
                  Page {restaurantsQuery.data.pagination.page} of{' '}
                  {restaurantsQuery.data.pagination.totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!restaurantsQuery.data.pagination.hasPrevPage}
                    leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => {
                      setRestaurantPage((p) => Math.max(1, p - 1));
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!restaurantsQuery.data.pagination.hasNextPage}
                    onClick={() => {
                      setRestaurantPage((p) => p + 1);
                    }}
                  >
                    Next
                    <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
