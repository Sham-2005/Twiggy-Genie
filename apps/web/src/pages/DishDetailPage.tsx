import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Flame,
  Heart,
  HeartOff,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import {
  AllergenWarning,
  DietaryBadge,
  EtaDisplay,
  PriceDisplay,
  RatingDisplay,
} from '../components/domain/food-display';
import { Badge, Button, ErrorState, LoadingSpinner, SafeImage } from '../components/ui/primitives';
import {
  ApiClientError,
  commerceApi,
  recommendationsApi,
  type RecommendationFeedbackActionDto,
} from '../lib/api-client';
import { useCartMutations, useCartQuery } from '../lib/use-cart';
import { useFavoriteIdsQuery, useFavoriteMutations } from '../lib/use-favorites';
import { useUiStore } from '../stores/ui-store';

export function DishDetailPage() {
  const { dishId = '' } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const cartQuery = useCartQuery();
  const { addItem } = useCartMutations();
  const favoritesQuery = useFavoriteIdsQuery();
  const { toggleDish, isDishBusy } = useFavoriteMutations();
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [lastFeedback, setLastFeedback] = useState<RecommendationFeedbackActionDto | null>(null);

  const dishQuery = useQuery({
    queryKey: ['dish', dishId],
    enabled: Boolean(dishId),
    queryFn: ({ signal }) => commerceApi.getDish(dishId, signal),
  });

  const recsQuery = useQuery({
    queryKey: ['recommendations', 'dish-explanation', dishId],
    enabled: Boolean(dishId),
    queryFn: ({ signal }) => recommendationsApi.getDishes({ limit: 50 }, signal),
    staleTime: 2 * 60_000,
  });

  const feedbackMutation = useMutation({
    mutationFn: (action: RecommendationFeedbackActionDto) =>
      recommendationsApi.sendFeedback({
        targetType: 'DISH',
        targetId: dishId,
        action,
      }),
    onSuccess: (res) => {
      setLastFeedback(res.action);
      void queryClient.invalidateQueries({ queryKey: ['recommendations'] });
      const labels: Record<RecommendationFeedbackActionDto, string> = {
        LIKE: 'Saved as liked',
        DISLIKE: 'Noted — we will rank this lower',
        FAVOURITE: 'Added to favourites',
        UNFAVOURITE: 'Removed from favourites',
        DISMISS: 'Dismissed',
        RESET: 'Preferences reset',
      };
      pushToast({ title: labels[res.action], variant: 'success' });
    },
    onError: (err) => {
      pushToast({
        title: 'Feedback failed',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  if (dishQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <LoadingSpinner label="Loading dish details…" />
      </div>
    );
  }

  if (dishQuery.isError || !dishQuery.data) {
    return (
      <ErrorState
        title="Dish not found"
        message={
          dishQuery.error instanceof Error ? dishQuery.error.message : 'Unable to load this dish.'
        }
        onRetry={() => {
          void dishQuery.refetch();
        }}
      />
    );
  }

  const dish = dishQuery.data;
  const matchedRec = recsQuery.data?.items.find((item) => item.dish.id === dish.id);
  const existingCartItem = cartQuery.data?.items.find((item) => item.dishId === dish.id);

  return (
    <div className="space-y-6">
      <Link
        to={`/restaurants/${encodeURIComponent(dish.restaurantId)}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {dish.restaurantName}
      </Link>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <SafeImage
            src={dish.imageUrl}
            alt={dish.name}
            aspectRatio="aspect-[4/3]"
            className="rounded-3xl border border-border"
          />
        </div>

        <section className="space-y-5 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] lg:col-span-3 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DietaryBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
            <div className="flex items-center gap-2">
              <RatingDisplay rating={dish.rating} />
              <Badge variant={dish.isOrderable ? 'success' : 'neutral'}>
                {dish.isOrderable
                  ? 'Available'
                  : !dish.isAvailable
                    ? 'Unavailable'
                    : 'Restaurant closed'}
              </Badge>
            </div>
          </div>

          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{dish.name}</h1>
            <Link
              to={`/restaurants/${encodeURIComponent(dish.restaurantId)}`}
              className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              {dish.restaurantName} · {dish.restaurantCity} ({dish.restaurantCuisine})
            </Link>
            {dish.description ? (
              <p className="mt-3 text-sm leading-relaxed text-ink-muted">{dish.description}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-5 border-y border-border py-4">
            <PriceDisplay rupees={dish.price} className="text-2xl font-bold" />
            <EtaDisplay minutes={dish.prepMinutes} />
            <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
              <Flame className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              Spice level: {dish.spiceLevel}/5
            </span>
          </div>

          {matchedRec && matchedRec.explanations.length > 0 ? (
            <div className="space-y-1.5 rounded-2xl border border-primary/20 bg-primary-light p-4">
              <p className="text-xs font-semibold text-primary">
                Why we recommend this ({Math.round(matchedRec.score)}% match)
              </p>
              <ul className="list-inside list-disc space-y-0.5 text-xs text-primary/90">
                {matchedRec.explanations.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-ink">Allergen information</h2>
            {dish.allergens.length > 0 ? (
              <AllergenWarning allergens={dish.allergens} />
            ) : (
              <p className="text-xs text-ink-muted">
                No allergens listed in catalog record (source: {dish.allergenDataSource}).
              </p>
            )}
            <div
              role="note"
              className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs leading-relaxed text-warning"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <p>
                {dish.allergenDisclaimer} Do not rely solely on catalog records if you have a severe
                allergy.
              </p>
            </div>
          </div>

          {dish.ingredients.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-ink">Ingredients</h2>
              <div className="flex flex-wrap gap-2">
                {dish.ingredients.map((ing) => (
                  <Badge key={ing.name} variant={ing.isAllergenSource ? 'warning' : 'neutral'}>
                    {ing.name}
                    {ing.isOptional ? ' (optional)' : ''}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-3 rounded-2xl border border-border bg-bg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">Add to cart</p>
              {existingCartItem ? (
                <Link
                  to="/cart"
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary-light px-2.5 py-0.5 text-xs font-semibold text-primary hover:underline"
                >
                  <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                  {existingCartItem.quantity} in cart
                </Link>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className="inline-flex items-center rounded-xl border border-border-strong bg-surface"
                role="group"
                aria-label="Quantity selector"
              >
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={!dish.isOrderable || quantity <= 1}
                  onClick={() => {
                    setQuantity((q) => Math.max(1, q - 1));
                  }}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-l-xl text-ink hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span
                  aria-live="polite"
                  className="min-w-10 text-center text-sm font-semibold text-ink tabular-nums"
                >
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={!dish.isOrderable || quantity >= 50}
                  onClick={() => {
                    setQuantity((q) => Math.min(50, q + 1));
                  }}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-r-xl text-ink hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <Button
                size="lg"
                disabled={!dish.isOrderable}
                loading={addItem.isPending}
                leftIcon={<ShoppingBag className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  const trimmedNotes = notes.trim();
                  addItem.mutate({
                    dishId: dish.id,
                    dishName: dish.name,
                    restaurantName: dish.restaurantName,
                    quantity,
                    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
                  });
                }}
              >
                {!dish.isAvailable
                  ? 'Currently unavailable'
                  : !dish.isOrderable
                    ? 'Restaurant closed'
                    : existingCartItem
                      ? `Add ${quantity} more`
                      : 'Add to cart'}
              </Button>
            </div>

            <input
              type="text"
              maxLength={300}
              disabled={!dish.isOrderable}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
              }}
              placeholder="Optional cooking note (e.g. less oil, extra chutney)"
              aria-label="Special instructions"
              className="h-10 w-full rounded-xl border border-border-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-subtle focus:border-primary focus:outline-none disabled:opacity-60"
            />
            <p className="text-[11px] text-ink-subtle">
              Final price is calculated and verified by the server from live catalog rates.
            </p>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-ink-muted">Personalize recommendations</p>
              {lastFeedback ? <Badge variant="lime">Recorded: {lastFeedback}</Badge> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={lastFeedback === 'LIKE' ? 'primary' : 'outline'}
                disabled={feedbackMutation.isPending}
                leftIcon={<ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  feedbackMutation.mutate('LIKE');
                }}
              >
                Like
              </Button>
              <Button
                size="sm"
                variant={lastFeedback === 'DISLIKE' ? 'danger' : 'outline'}
                disabled={feedbackMutation.isPending}
                leftIcon={<ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  feedbackMutation.mutate('DISLIKE');
                }}
              >
                Dislike
              </Button>
              <Button
                size="sm"
                variant={favoritesQuery.dishIdSet.has(dish.id) ? 'secondary' : 'outline'}
                aria-pressed={favoritesQuery.dishIdSet.has(dish.id)}
                disabled={isDishBusy(dish.id)}
                leftIcon={
                  <Heart
                    className={`h-3.5 w-3.5 ${favoritesQuery.dishIdSet.has(dish.id) ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                }
                onClick={() => {
                  if (!favoritesQuery.dishIdSet.has(dish.id)) {
                    toggleDish(dish.id, false);
                  }
                }}
              >
                Favourite
              </Button>
              <Button
                size="sm"
                variant={!favoritesQuery.dishIdSet.has(dish.id) ? 'ghost' : 'outline'}
                disabled={isDishBusy(dish.id) || !favoritesQuery.dishIdSet.has(dish.id)}
                leftIcon={<HeartOff className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  if (favoritesQuery.dishIdSet.has(dish.id)) {
                    toggleDish(dish.id, true);
                  }
                }}
              >
                Unfavourite
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
