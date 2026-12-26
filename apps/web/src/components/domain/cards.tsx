import { Heart, MapPin, Plus, Store, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { DishDto, RestaurantSummaryDto } from '@twiggy/shared';
import { cn } from '../../lib/cn';
import { Badge, Button, SafeImage } from '../ui/primitives';
import {
  AllergenWarning,
  DietaryBadge,
  EtaDisplay,
  PriceDisplay,
  RatingDisplay,
} from './food-display';

export function FoodCard({
  dish,
  explanation,
  matchScore,
  cartQuantity,
  adding = false,
  activeFeedback,
  feedbackBusy = false,
  isFavorite = false,
  favoriteBusy = false,
  onAdd,
  onFeedback,
  onToggleFavorite,
  onOpen,
}: {
  dish: DishDto;
  explanation?: string | undefined;
  matchScore?: number | undefined;
  cartQuantity?: number | undefined;
  adding?: boolean | undefined;
  activeFeedback?: 'LIKE' | 'DISLIKE' | undefined;
  feedbackBusy?: boolean | undefined;
  isFavorite?: boolean | undefined;
  favoriteBusy?: boolean | undefined;
  onAdd?: (dishId: string) => void;
  onFeedback?: (dishId: string, action: 'LIKE' | 'DISLIKE') => void;
  onToggleFavorite?: (dishId: string, currentlyFavorite: boolean) => void;
  onOpen?: (dishId: string) => void;
}) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-card-hover)]">
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            onOpen?.(dish.id);
          }}
          className="w-full cursor-pointer text-left"
        >
          <SafeImage src={dish.imageUrl} alt={dish.name} aspectRatio="aspect-[16/10]" />
          {!dish.isAvailable || !dish.isOrderable ? (
            <span className="absolute top-2 left-2 rounded-lg bg-ink/85 px-2 py-0.5 text-[10px] font-semibold text-white">
              {!dish.isAvailable ? 'Unavailable' : 'Restaurant closed'}
            </span>
          ) : matchScore !== undefined ? (
            <span className="absolute top-2 left-2 rounded-lg bg-primary px-2 py-0.5 text-[10px] font-semibold text-secondary">
              {Math.round(matchScore)}% match
            </span>
          ) : null}
        </button>

        {onToggleFavorite ? (
          <button
            type="button"
            aria-label={
              isFavorite ? `Remove ${dish.name} from favorites` : `Save ${dish.name} to favorites`
            }
            aria-pressed={isFavorite}
            disabled={favoriteBusy}
            onClick={() => {
              onToggleFavorite(dish.id, isFavorite);
            }}
            className={cn(
              'absolute top-2 right-2 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              isFavorite
                ? 'border-accent bg-surface text-accent'
                : 'border-border bg-surface/95 text-ink-muted hover:text-accent',
            )}
          >
            <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="mt-3 flex flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <DietaryBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
          <RatingDisplay rating={dish.rating} />
        </div>

        <button
          type="button"
          onClick={() => {
            onOpen?.(dish.id);
          }}
          className="mt-2 cursor-pointer text-left"
        >
          <h3 className="line-clamp-1 text-sm font-semibold text-ink group-hover:text-primary">
            {dish.name}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">
            {dish.restaurantName} · {dish.restaurantCity}
          </p>
        </button>

        {explanation ? (
          <p className="mt-2 line-clamp-2 rounded-lg bg-primary-light/70 px-2.5 py-1.5 text-[11px] leading-snug text-primary">
            {explanation}
          </p>
        ) : null}

        {dish.allergens.length > 0 ? (
          <AllergenWarning allergens={dish.allergens} className="mt-2 w-fit" />
        ) : null}

        <div className="mt-auto space-y-2.5 pt-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <PriceDisplay rupees={dish.price} />
              <EtaDisplay minutes={dish.prepMinutes} />
            </div>
            {onFeedback ? (
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label={`Feedback for ${dish.name}`}
              >
                <button
                  type="button"
                  aria-label={`Like ${dish.name}`}
                  aria-pressed={activeFeedback === 'LIKE'}
                  disabled={feedbackBusy}
                  onClick={() => {
                    onFeedback(dish.id, 'LIKE');
                  }}
                  className={cn(
                    'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-colors disabled:opacity-50',
                    activeFeedback === 'LIKE'
                      ? 'border-primary bg-primary-light text-primary'
                      : 'border-border bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Dislike ${dish.name}`}
                  aria-pressed={activeFeedback === 'DISLIKE'}
                  disabled={feedbackBusy}
                  onClick={() => {
                    onFeedback(dish.id, 'DISLIKE');
                  }}
                  className={cn(
                    'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-colors disabled:opacity-50',
                    activeFeedback === 'DISLIKE'
                      ? 'border-danger bg-danger-soft text-danger'
                      : 'border-border bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
                >
                  <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2">
            {onAdd ? (
              <Button
                size="sm"
                className="w-full"
                variant={dish.isOrderable ? 'primary' : 'outline'}
                loading={adding}
                disabled={!dish.isOrderable || adding}
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  onAdd(dish.id);
                }}
              >
                {!dish.isAvailable
                  ? 'Unavailable'
                  : !dish.isOrderable
                    ? 'Closed'
                    : cartQuantity && cartQuantity > 0
                      ? `Add (${cartQuantity})`
                      : 'Add'}
              </Button>
            ) : (
              <Badge variant={dish.isOrderable ? 'success' : 'neutral'}>
                {dish.isOrderable ? 'Available' : !dish.isAvailable ? 'Unavailable' : 'Closed'}
              </Badge>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export function RestaurantCard({
  restaurant,
  explanation,
  matchScore,
  isFavorite = false,
  favoriteBusy = false,
  onToggleFavorite,
  onOpen,
}: {
  restaurant: RestaurantSummaryDto;
  explanation?: string | undefined;
  matchScore?: number | undefined;
  isFavorite?: boolean | undefined;
  favoriteBusy?: boolean | undefined;
  onToggleFavorite?: (restaurantId: string, currentlyFavorite: boolean) => void;
  onOpen?: (restaurantId: string) => void;
}) {
  const priceLabel = '₹'.repeat(Math.max(1, Math.min(4, restaurant.priceBand)));

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-card-hover)]">
      {onToggleFavorite ? (
        <button
          type="button"
          aria-label={
            isFavorite
              ? `Remove ${restaurant.name} from favorites`
              : `Save ${restaurant.name} to favorites`
          }
          aria-pressed={isFavorite}
          disabled={favoriteBusy}
          onClick={() => {
            onToggleFavorite(restaurant.id, isFavorite);
          }}
          className={cn(
            'absolute top-2.5 right-2.5 z-10 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            isFavorite
              ? 'border-accent bg-surface text-accent'
              : 'border-white/30 bg-surface/90 text-ink-muted hover:text-accent',
          )}
        >
          <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => {
          onOpen?.(restaurant.id);
        }}
        className="flex h-full cursor-pointer flex-col text-left"
      >
        <div
          className={cn(
            'flex h-24 items-end justify-between bg-primary/95 px-4 pb-3 text-white',
            onToggleFavorite && 'pr-12',
          )}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-secondary">
              <Store className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-[11px] font-medium tracking-wide text-white/85 uppercase">
              {restaurant.cuisine}
            </span>
          </div>
          {matchScore !== undefined ? (
            <span className="rounded-lg bg-secondary px-2 py-0.5 text-[10px] font-bold text-primary">
              {Math.round(matchScore)}% match
            </span>
          ) : (
            <Badge variant={restaurant.isCurrentlyOpen ? 'success' : 'neutral'}>
              {restaurant.isCurrentlyOpen ? 'Open' : 'Closed'}
            </Badge>
          )}
        </div>

        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-ink group-hover:text-primary">
                {restaurant.name}
              </h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                {restaurant.cuisine} · {priceLabel}
              </p>
            </div>
            <RatingDisplay rating={restaurant.rating} />
          </div>

          <p className="mt-2 line-clamp-2 text-xs text-ink-muted">{restaurant.description}</p>

          {explanation ? (
            <p className="mt-2.5 line-clamp-2 rounded-lg bg-primary-light/70 px-2.5 py-1.5 text-[11px] leading-snug text-primary">
              {explanation}
            </p>
          ) : null}

          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {restaurant.city}
              </span>
              {restaurant.deliveryEstimate ? (
                <EtaDisplay minutes={restaurant.deliveryEstimate.estimatedDeliveryMinutes} />
              ) : restaurant.avgPrepMinutes !== null ? (
                <EtaDisplay minutes={restaurant.avgPrepMinutes + 15} />
              ) : null}
            </div>
            <Badge variant={restaurant.isCurrentlyOpen ? 'success' : 'neutral'}>
              {restaurant.isCurrentlyOpen ? 'Open now' : 'Closed'}
            </Badge>
          </div>
        </div>
      </button>
    </article>
  );
}
