import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Heart, MapPin, PackageCheck, Plus, Store, Truck } from 'lucide-react';
import type { DishDto } from '@twiggy/shared';
import type { GenieStructuredDataDto } from '../../lib/api-client';
import { cn } from '../../lib/cn';
import { formatOrderStatusLabel, getOrderStatusBadgeVariant } from '../../lib/order-format';
import { formatPaise, useCartMutations } from '../../lib/use-cart';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../../lib/use-favorites';
import { Badge, Button } from '../ui/primitives';
import {
  AllergenWarning,
  DietaryBadge,
  EtaDisplay,
  PriceDisplay,
  RatingDisplay,
} from './food-display';

export function GenieCommerceCards({ data }: { data: GenieStructuredDataDto }) {
  const { addItem } = useCartMutations();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleDish, toggleRestaurant, isDishBusy, isRestaurantBusy } = useFavoriteMutations();
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const inFlightRef = useRef<string | null>(null);

  const handleAddDish = (dish: DishDto) => {
    if (!dish.isOrderable || inFlightRef.current || addItem.isPending) return;
    inFlightRef.current = dish.id;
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
          inFlightRef.current = null;
          setAddingDishId(null);
        },
      },
    );
  };

  return (
    <div className="mt-3 space-y-3">
      {/* Restaurant cards */}
      {data.restaurants && data.restaurants.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Restaurant results">
          {data.restaurants.map((r) => {
            const priceLabel = '₹'.repeat(Math.max(1, Math.min(4, r.priceBand)));
            return (
              <article
                key={r.id}
                className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Store className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <h3 className="truncate text-xs font-bold text-ink">{r.name}</h3>
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-muted">
                      {r.cuisine} · {priceLabel}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <RatingDisplay rating={r.rating} />
                    <button
                      type="button"
                      aria-label={
                        favoritesQuery.restaurantIdSet.has(r.id)
                          ? `Remove ${r.name} from favorites`
                          : `Save ${r.name} to favorites`
                      }
                      aria-pressed={favoritesQuery.restaurantIdSet.has(r.id)}
                      disabled={isRestaurantBusy(r.id)}
                      onClick={() => {
                        toggleRestaurant(r.id, favoritesQuery.restaurantIdSet.has(r.id));
                      }}
                      className={cn(
                        'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors disabled:opacity-50',
                        favoritesQuery.restaurantIdSet.has(r.id)
                          ? 'border-accent bg-surface text-accent'
                          : 'border-border bg-surface text-ink-muted hover:text-accent',
                      )}
                    >
                      <Heart
                        className={cn(
                          'h-3.5 w-3.5',
                          favoritesQuery.restaurantIdSet.has(r.id) && 'fill-current',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" aria-hidden="true" />
                    {r.city}
                  </span>
                  {r.deliveryEstimate ? (
                    <>
                      <EtaDisplay minutes={r.deliveryEstimate.estimatedDeliveryMinutes} />
                      <span>· {r.deliveryEstimate.distanceKm.toFixed(1)} km</span>
                    </>
                  ) : r.avgPrepMinutes !== null ? (
                    <EtaDisplay minutes={r.avgPrepMinutes + 15} />
                  ) : null}
                  <Badge variant={r.isCurrentlyOpen ? 'success' : 'neutral'}>
                    {r.isCurrentlyOpen ? 'Open' : 'Closed'}
                  </Badge>
                </div>

                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Link
                    to={`/restaurants/${encodeURIComponent(r.id)}`}
                    className="inline-flex h-7 items-center rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-white hover:bg-primary-hover"
                  >
                    View restaurant
                  </Link>
                  <Link
                    to={`/restaurants/${encodeURIComponent(r.id)}`}
                    className="inline-flex h-7 items-center rounded-lg border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-surface-muted"
                  >
                    View menu
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}

      {/* Dish cards (menu items) */}
      {data.dishes && data.dishes.length > 0 ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label="Dish results">
          {data.dishes.map((dish) => (
            <ChatDishCard
              key={dish.id}
              dish={dish}
              adding={addingDishId === dish.id}
              isFavorite={favoritesQuery.dishIdSet.has(dish.id)}
              favoriteBusy={isDishBusy(dish.id)}
              onToggleFavorite={() => {
                toggleDish(dish.id, favoritesQuery.dishIdSet.has(dish.id));
              }}
              onAdd={() => {
                handleAddDish(dish);
              }}
            />
          ))}
        </div>
      ) : null}

      {/* Recommendation cards */}
      {data.recommendations && data.recommendations.length > 0 ? (
        <div className="space-y-2" aria-label="Recommended dishes">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {data.recommendations.map((rec) => (
              <ChatDishCard
                key={rec.dish.id}
                dish={rec.dish}
                explanation={rec.explanation}
                disclaimer={rec.disclaimer}
                adding={addingDishId === rec.dish.id}
                isFavorite={favoritesQuery.dishIdSet.has(rec.dish.id)}
                favoriteBusy={isDishBusy(rec.dish.id)}
                onToggleFavorite={() => {
                  toggleDish(rec.dish.id, favoritesQuery.dishIdSet.has(rec.dish.id));
                }}
                onAdd={() => {
                  handleAddDish(rec.dish);
                }}
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Order cards */}
      {data.orders && data.orders.length > 0 ? (
        <div className="space-y-2" aria-label="Order results">
          {data.orders.map((order) => (
            <article
              key={order.id}
              className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <PackageCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                    {order.orderNumber}
                  </code>
                </div>
                <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                  {formatOrderStatusLabel(order.status)}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-ink">{order.restaurantName}</p>
                  <p className="text-[11px] text-ink-muted">{order.restaurantCity}</p>
                </div>
                {order.totalPaise !== undefined ? (
                  <span className="font-display text-base font-bold text-ink tabular-nums">
                    {formatPaise(order.totalPaise)}
                  </span>
                ) : null}
              </div>

              {order.estimatedDeliveryMinutes !== null ? (
                <p className="inline-flex items-center gap-1 text-[11px] text-primary">
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />~
                  {order.estimatedDeliveryMinutes} mins estimated delivery
                </p>
              ) : null}

              {order.trackingDisclaimer ? (
                <p className="text-[10px] leading-snug text-ink-subtle">
                  {order.trackingDisclaimer}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  to={`/orders/${encodeURIComponent(order.id)}`}
                  className="inline-flex h-7 items-center rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-white hover:bg-primary-hover"
                >
                  View order
                </Link>
                <Link
                  to={`/orders/${encodeURIComponent(order.id)}`}
                  className="inline-flex h-7 items-center rounded-lg border border-border-strong bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-surface-muted"
                >
                  Track order
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ChatDishCard({
  dish,
  explanation,
  disclaimer,
  adding,
  isFavorite,
  favoriteBusy,
  onToggleFavorite,
  onAdd,
}: {
  dish: DishDto;
  explanation?: string | undefined;
  disclaimer?: string | undefined;
  adding: boolean;
  isFavorite: boolean;
  favoriteBusy: boolean;
  onToggleFavorite: () => void;
  onAdd: () => void;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-start justify-between gap-2">
        <DietaryBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
        <div className="flex items-center gap-1.5">
          <RatingDisplay rating={dish.rating} />
          <button
            type="button"
            aria-label={
              isFavorite ? `Remove ${dish.name} from favorites` : `Save ${dish.name} to favorites`
            }
            aria-pressed={isFavorite}
            disabled={favoriteBusy}
            onClick={onToggleFavorite}
            className={cn(
              'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors disabled:opacity-50',
              isFavorite
                ? 'border-accent bg-surface text-accent'
                : 'border-border bg-surface text-ink-muted hover:text-accent',
            )}
          >
            <Heart className={cn('h-3.5 w-3.5', isFavorite && 'fill-current')} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="min-w-0">
        <h3 className="truncate text-xs font-bold text-ink">{dish.name}</h3>
        <p className="truncate text-[11px] text-ink-muted">{dish.restaurantName}</p>
      </div>

      {explanation ? (
        <p className="rounded-lg bg-primary-light/70 px-2 py-1 text-[10px] leading-snug text-primary">
          {explanation}
        </p>
      ) : null}

      {Array.isArray(dish.allergens) && dish.allergens.length > 0 ? (
        <AllergenWarning allergens={dish.allergens} className="w-fit text-[10px]" />
      ) : null}

      {disclaimer ? (
        <p className="flex items-start gap-1 text-[10px] text-warning">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{disclaimer}</span>
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <PriceDisplay rupees={dish.price} />
          <Badge variant={dish.isOrderable ? 'success' : 'neutral'}>
            {dish.isOrderable ? 'Available' : !dish.isAvailable ? 'Unavailable' : 'Closed'}
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            to={`/dishes/${encodeURIComponent(dish.id)}`}
            className="inline-flex h-7 items-center rounded-lg border border-border-strong bg-surface px-2 text-[11px] font-medium text-ink hover:bg-surface-muted"
          >
            View dish
          </Link>
          <Button
            size="sm"
            loading={adding}
            disabled={!dish.isOrderable || adding}
            leftIcon={<Plus className="h-3 w-3" aria-hidden="true" />}
            onClick={onAdd}
            className="h-7 rounded-lg px-2 text-[11px]"
          >
            Add to cart
          </Button>
        </div>
      </div>
    </article>
  );
}
