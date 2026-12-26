import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Minus, Plus, ShoppingBag, Store, Trash2 } from 'lucide-react';
import { AllergenWarning, DietaryBadge } from '../components/domain/food-display';
import { Modal } from '../components/ui/overlays';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  SafeImage,
  Skeleton,
} from '../components/ui/primitives';
import { formatPaise, useCartMutations, useCartQuery } from '../lib/use-cart';

export function CartPage() {
  const cartQuery = useCartQuery();
  const { updateItem, removeItem, clearCart } = useCartMutations();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  if (cartQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (cartQuery.isError || !cartQuery.data) {
    return (
      <ErrorState
        title="Unable to load your cart"
        message={
          cartQuery.error instanceof Error ? cartQuery.error.message : 'Please try again shortly.'
        }
        onRetry={() => {
          void cartQuery.refetch();
        }}
      />
    );
  }

  const cart = cartQuery.data;
  const hasUnavailableItems = cart.items.some((item) => !item.isAvailable);
  const restaurantClosed = cart.restaurantIsOpen === false;

  if (cart.items.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Your cart</h1>
        <EmptyState
          title="Your cart is empty"
          description="Browse restaurants and add dishes to build your order."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/restaurants"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white hover:bg-primary-hover"
              >
                <Store className="h-4 w-4" aria-hidden="true" />
                Browse restaurants
              </Link>
              <Link
                to="/discover"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface px-5 text-sm font-medium text-ink hover:bg-surface-muted"
              >
                Discover dishes
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Your cart</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} from{' '}
            <strong>{cart.restaurantName ?? 'your selected restaurant'}</strong>
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger" aria-hidden="true" />}
          onClick={() => {
            setConfirmClearOpen(true);
          }}
        >
          Clear cart
        </Button>
      </div>

      {restaurantClosed ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>{cart.restaurantName} is currently closed.</strong> Items remain saved in your
            cart, but you cannot add more until the restaurant reopens.
          </p>
        </div>
      ) : null}

      {hasUnavailableItems ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            One or more items in your cart are currently unavailable. Remove them to keep your cart
            up to date.
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {cart.restaurantId ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-light text-primary">
                  <Store className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ink">{cart.restaurantName}</p>
                  <p className="text-xs text-ink-muted">{cart.restaurantCity}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant={restaurantClosed ? 'neutral' : 'success'}>
                  {restaurantClosed ? 'Closed' : 'Open now'}
                </Badge>
                <Link
                  to={`/restaurants/${encodeURIComponent(cart.restaurantId)}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  View menu
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            {cart.items.map((item) => {
              const busy =
                (updateItem.isPending || removeItem.isPending) && activeItemId === item.id;
              return (
                <article
                  key={item.id}
                  className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center"
                >
                  <Link
                    to={`/dishes/${encodeURIComponent(item.dishId)}`}
                    className="w-full shrink-0 sm:w-28"
                  >
                    <SafeImage
                      src={null}
                      alt={item.dishName}
                      aspectRatio="aspect-[4/3]"
                      className="rounded-xl"
                    />
                  </Link>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <DietaryBadge vegType={item.vegType} jainFriendly={item.jainFriendly} />
                      {!item.isAvailable ? (
                        <Badge variant="danger">Unavailable</Badge>
                      ) : !item.isOrderable ? (
                        <Badge variant="neutral">Restaurant closed</Badge>
                      ) : null}
                    </div>

                    <Link
                      to={`/dishes/${encodeURIComponent(item.dishId)}`}
                      className="block truncate text-base font-semibold text-ink hover:text-primary"
                    >
                      {item.dishName}
                    </Link>

                    <p className="text-xs text-ink-muted tabular-nums">
                      Unit price: {formatPaise(item.unitPricePaise)}
                    </p>

                    {item.notes ? (
                      <p className="text-xs text-ink-subtle italic">Note: {item.notes}</p>
                    ) : null}

                    {item.allergens.length > 0 ? (
                      <AllergenWarning allergens={item.allergens} className="mt-1 w-fit" />
                    ) : null}
                  </div>

                  <div className="flex flex-row items-center justify-between gap-4 sm:flex-col sm:items-end sm:justify-center">
                    <p className="text-base font-bold text-ink tabular-nums">
                      {formatPaise(item.lineTotalPaise)}
                    </p>

                    <div className="flex items-center gap-2">
                      <div
                        className="inline-flex items-center rounded-xl border border-border-strong bg-bg"
                        role="group"
                        aria-label={`Quantity for ${item.dishName}`}
                      >
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.dishName}`}
                          disabled={busy}
                          onClick={() => {
                            setActiveItemId(item.id);
                            updateItem.mutate(
                              { itemId: item.id, quantity: item.quantity - 1 },
                              {
                                onSettled: () => {
                                  setActiveItemId(null);
                                },
                              },
                            );
                          }}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-l-xl text-ink hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span
                          aria-live="polite"
                          className="min-w-8 text-center text-xs font-semibold text-ink tabular-nums"
                        >
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.dishName}`}
                          disabled={busy || !item.isAvailable || item.quantity >= 50}
                          onClick={() => {
                            setActiveItemId(item.id);
                            updateItem.mutate(
                              { itemId: item.id, quantity: item.quantity + 1 },
                              {
                                onSettled: () => {
                                  setActiveItemId(null);
                                },
                              },
                            );
                          }}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-r-xl text-ink hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${item.dishName}`}
                        disabled={busy}
                        onClick={() => {
                          setActiveItemId(item.id);
                          removeItem.mutate(item.id, {
                            onSettled: () => {
                              setActiveItemId(null);
                            },
                          });
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        <aside className="lg:col-span-1">
          <div className="sticky top-24 space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">Cart summary</h2>
            </div>

            <dl className="space-y-2.5 border-y border-border py-4 text-sm">
              <div className="flex items-center justify-between text-ink-muted">
                <dt>Items ({cart.itemCount})</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatPaise(cart.subtotalPaise)}
                </dd>
              </div>
              <div className="flex items-center justify-between text-xs text-ink-subtle">
                <dt>Taxes, delivery & platform fees</dt>
                <dd>Calculated at checkout</dd>
              </div>
            </dl>

            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Cart subtotal</span>
              <span className="font-display text-2xl font-bold text-ink tabular-nums">
                {formatPaise(cart.subtotalPaise)}
              </span>
            </div>

            <Link
              to="/checkout"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
            >
              Proceed to checkout preview
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <p className="rounded-xl bg-surface-muted px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted">
              All amounts are calculated directly by the server from live catalog prices (exact{' '}
              {cart.currency} integer paise).
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={confirmClearOpen}
        onClose={() => {
          if (!clearCart.isPending) setConfirmClearOpen(false);
        }}
        title="Clear your cart?"
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">
            This will remove all {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} from your
            cart. This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={clearCart.isPending}
              onClick={() => {
                setConfirmClearOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={clearCart.isPending}
              onClick={() => {
                clearCart.mutate(undefined, {
                  onSuccess: () => {
                    setConfirmClearOpen(false);
                  },
                });
              }}
            >
              Clear cart
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
