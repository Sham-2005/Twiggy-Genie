import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Tag,
  Truck,
} from 'lucide-react';
import type { CheckoutPreviewDto, OrderDto, PaymentMethodDto } from '@twiggy/shared';
import { AddressForm } from '../components/domain/AddressForm';
import { Modal } from '../components/ui/overlays';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
} from '../components/ui/primitives';
import { ApiClientError, ordersApi, usersApi, type CreateAddressPayload } from '../lib/api-client';
import { CART_QUERY_KEY, formatPaise, useCartQuery } from '../lib/use-cart';
import { useUserProfileSummary } from '../lib/use-profile';
import { cn } from '../lib/cn';
import { useCartStore } from '../stores/cart-store';
import { useUiStore } from '../stores/ui-store';

function buildCartSignature(
  items: { id: string; dishId: string; quantity: number; unitPricePaise: number }[],
  restaurantId: string | null,
): string {
  const parts = items
    .map((i) => `${i.id}:${i.dishId}:${i.quantity}:${i.unitPricePaise}`)
    .sort()
    .join('|');
  return `${restaurantId ?? 'none'}::${parts}`;
}

function formatCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, remainingSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tgx-order-${crypto.randomUUID()}`;
  }
  return `tgx-order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function CheckoutPage() {
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);
  const setCartItemCount = useCartStore((s) => s.setItemCount);

  const cartQuery = useCartQuery();
  const profileQuery = useUserProfileSummary();

  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | undefined>(undefined);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodDto>('COD');
  const [addressModalOpen, setAddressModalOpen] = useState(false);

  const [preview, setPreview] = useState<CheckoutPreviewDto | null>(null);
  const [previewSignature, setPreviewSignature] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [invalidatedMessage, setInvalidatedMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Phase 8.4.3 confirmation & placement state
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [explicitConsent, setExplicitConsent] = useState(false);
  const [highValueAckCheckbox, setHighValueAckCheckbox] = useState(false);
  const [highValueConfirmed, setHighValueConfirmed] = useState(false);
  const [orderNotes, setOrderNotes] = useState('');
  const [placementError, setPlacementError] = useState<string | null>(null);
  const [uncertainOutcome, setUncertainOutcome] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<OrderDto | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const placeInFlightRef = useRef(false);

  const cart = cartQuery.data;
  const addresses = useMemo(() => profileQuery.profile?.addresses ?? [], [profileQuery.profile]);

  // Default to profile's default address (or first saved address) when loaded.
  useEffect(() => {
    if (selectedAddressId || addresses.length === 0) return;
    const preferred =
      addresses.find((a) => a.id === profileQuery.profile?.defaultAddressId) ??
      addresses.find((a) => a.isDefault) ??
      addresses[0];
    if (preferred) setSelectedAddressId(preferred.id);
  }, [addresses, profileQuery.profile?.defaultAddressId, selectedAddressId]);

  const currentSignature = useMemo(() => {
    if (!cart) return '';
    return [
      buildCartSignature(cart.items, cart.restaurantId),
      selectedAddressId,
      appliedCouponCode ?? '',
      paymentMethod,
    ].join('##');
  }, [cart, selectedAddressId, appliedCouponCode, paymentMethod]);

  const resetConfirmationState = () => {
    setExplicitConsent(false);
    setHighValueAckCheckbox(false);
    setHighValueConfirmed(false);
    setPlacementError(null);
    setUncertainOutcome(false);
  };

  // Invalidate any displayed preview whenever cart contents, address, coupon, or payment method change.
  useEffect(() => {
    if (!preview || !previewSignature || placedOrder) return;
    if (currentSignature !== previewSignature) {
      setPreview(null);
      setPreviewSignature(null);
      setIdempotencyKey('');
      resetConfirmationState();
      setInvalidatedMessage(
        'Your cart or checkout selections changed. Please click Review Order to generate a fresh preview.',
      );
    }
  }, [currentSignature, preview, previewSignature, placedOrder]);

  // Live expiry countdown for the active preview confirmation snapshot.
  useEffect(() => {
    if (!preview || placedOrder) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [preview, placedOrder]);

  const remainingSeconds = preview
    ? Math.floor((new Date(preview.expiresAt).getTime() - nowMs) / 1000)
    : 0;
  const isPreviewExpired = preview !== null && remainingSeconds <= 0;

  const previewMutation = useMutation({
    mutationFn: (vars: {
      addressId: string;
      couponCode?: string;
      paymentMethod: PaymentMethodDto;
    }) =>
      ordersApi.previewCheckout({
        addressId: vars.addressId,
        paymentMethod: vars.paymentMethod,
        ...(vars.couponCode ? { couponCode: vars.couponCode } : {}),
      }),
    onSuccess: (data, vars) => {
      setPreview(data);
      setPreviewSignature(currentSignature);
      setIdempotencyKey(generateIdempotencyKey());
      setHighValueConfirmed(data.highValueConfirmed);
      setExplicitConsent(false);
      setHighValueAckCheckbox(false);
      setPlacementError(null);
      setUncertainOutcome(false);
      setPreviewError(null);
      setCouponError(null);
      setInvalidatedMessage(null);
      setNowMs(Date.now());
      if (vars.couponCode) {
        pushToast({ title: `Coupon ${vars.couponCode} applied`, variant: 'success' });
      } else {
        pushToast({ title: 'Order preview ready', variant: 'success' });
      }
    },
    onError: (err, vars) => {
      setPreview(null);
      setPreviewSignature(null);
      setIdempotencyKey('');
      resetConfirmationState();
      const message =
        err instanceof ApiClientError ? err.message : 'Unable to generate checkout preview.';
      if (
        err instanceof ApiClientError &&
        vars.couponCode &&
        err.code.toUpperCase().includes('COUPON')
      ) {
        setCouponError(message);
        setAppliedCouponCode(undefined);
      } else {
        setPreviewError(message);
      }
      pushToast({ title: 'Checkout preview failed', description: message, variant: 'error' });
    },
  });

  const highValueMutation = useMutation({
    mutationFn: (confirmationId: string) => ordersApi.confirmHighValue(confirmationId),
    onSuccess: (data) => {
      setHighValueConfirmed(data.highValueConfirmed);
      setPreview((prev) =>
        prev
          ? { ...prev, highValueConfirmed: data.highValueConfirmed, expiresAt: data.expiresAt }
          : prev,
      );
      setPlacementError(null);
      pushToast({ title: 'High-value order acknowledged', variant: 'success' });
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError ? err.message : 'Unable to confirm high-value order.';
      if (
        err instanceof ApiClientError &&
        (err.code === 'CONFIRMATION_EXPIRED' || err.code === 'CONFIRMATION_ALREADY_USED')
      ) {
        setPreview(null);
        setPreviewSignature(null);
        setIdempotencyKey('');
        resetConfirmationState();
        setPreviewError(`${message} Please click Review Order to generate a fresh preview.`);
      } else {
        setPlacementError(message);
      }
      pushToast({
        title: 'High-value confirmation failed',
        description: message,
        variant: 'error',
      });
    },
  });

  const placeOrderMutation = useMutation({
    mutationFn: (vars: {
      confirmationId: string;
      explicitConfirm: true;
      highValueConfirmed?: boolean;
      idempotencyKey: string;
      notes?: string;
    }) => ordersApi.placeOrder(vars),
    onSuccess: (order) => {
      placeInFlightRef.current = false;
      setPlacedOrder(order);
      setPreview(null);
      setPreviewSignature(null);
      setIdempotencyKey('');
      resetConfirmationState();
      // Clear stale cart state ONLY after confirmed backend success.
      setCartItemCount(0);
      void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      pushToast({
        title: 'Order placed successfully',
        description: `Order ${order.orderNumber}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      placeInFlightRef.current = false;
      const isUncertainNetwork =
        err instanceof ApiClientError &&
        (err.code === 'NETWORK_ERROR' || err.code === 'REQUEST_TIMEOUT');

      if (isUncertainNetwork) {
        setUncertainOutcome(true);
        setPlacementError(
          'We lost connection while placing your order. Do not resubmit yet — use "Check order status" to confirm whether your order was received.',
        );
        return;
      }

      const message = err instanceof ApiClientError ? err.message : 'Unable to place your order.';
      const shouldInvalidatePreview =
        err instanceof ApiClientError &&
        [
          'CONFIRMATION_EXPIRED',
          'CONFIRMATION_INVALIDATED',
          'CONFIRMATION_ALREADY_USED',
          'CONFIRMATION_NOT_FOUND',
          'PRICE_CHANGED',
          'CART_CHANGED',
        ].includes(err.code);

      if (shouldInvalidatePreview) {
        setPreview(null);
        setPreviewSignature(null);
        setIdempotencyKey('');
        resetConfirmationState();
        setPreviewError(`${message} Please click Review Order to generate a fresh preview.`);
      } else {
        setPlacementError(message);
      }

      pushToast({ title: 'Order placement failed', description: message, variant: 'error' });
    },
  });

  const handleReviewOrder = () => {
    if (!selectedAddressId) {
      setPreviewError('Please select or add a delivery address before reviewing your order.');
      return;
    }
    setPreviewError(null);
    setInvalidatedMessage(null);
    previewMutation.mutate({
      addressId: selectedAddressId,
      paymentMethod,
      ...(appliedCouponCode ? { couponCode: appliedCouponCode } : {}),
    });
  };

  const handleApplyCoupon = () => {
    const trimmed = couponInput.trim().toUpperCase();
    setCouponError(null);
    if (!trimmed) {
      setAppliedCouponCode(undefined);
      return;
    }
    setAppliedCouponCode(trimmed);
    if (selectedAddressId) {
      previewMutation.mutate({
        addressId: selectedAddressId,
        couponCode: trimmed,
        paymentMethod,
      });
    }
  };

  const handleRemoveCoupon = () => {
    setCouponInput('');
    setAppliedCouponCode(undefined);
    setCouponError(null);
  };

  const handleAddAddress = async (payload: CreateAddressPayload) => {
    try {
      const created = await usersApi.createAddress(payload);
      await queryClient.invalidateQueries({ queryKey: ['profile'] });
      setSelectedAddressId(created.id);
      setAddressModalOpen(false);
      pushToast({ title: 'Delivery address added', variant: 'success' });
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Unable to save address.';
      pushToast({ title: 'Address save failed', description: message, variant: 'error' });
    }
  };

  const handleConfirmAndPlaceOrder = () => {
    if (!preview || isPreviewExpired || placeInFlightRef.current || placeOrderMutation.isPending) {
      return;
    }
    if (!explicitConsent) {
      setPlacementError('Please check the confirmation box before placing your order.');
      return;
    }
    if (preview.requiresHighValueConfirmation && !highValueConfirmed) {
      setPlacementError(
        'Please complete the separate high-value order acknowledgment before placing your order.',
      );
      return;
    }

    placeInFlightRef.current = true;
    setPlacementError(null);
    setUncertainOutcome(false);

    const trimmedNotes = orderNotes.trim();
    const effectiveKey = idempotencyKey || generateIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(effectiveKey);

    placeOrderMutation.mutate({
      confirmationId: preview.confirmationId,
      explicitConfirm: true,
      ...(highValueConfirmed ? { highValueConfirmed: true } : {}),
      idempotencyKey: effectiveKey,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    });
  };

  const handleReconcileOrders = async () => {
    setReconciling(true);
    try {
      const list = await ordersApi.listOrders(1, 10);
      // Match strictly by exact client-generated idempotencyKey — never claim success
      // from an ambiguous restaurant + total amount match.
      const match = idempotencyKey
        ? list.items.find((o) => o.idempotencyKey === idempotencyKey)
        : undefined;
      if (match) {
        setPlacedOrder(match);
        setUncertainOutcome(false);
        setPlacementError(null);
        setCartItemCount(0);
        void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ['orders'] });
        pushToast({
          title: 'Order found',
          description: `Order ${match.orderNumber}`,
          variant: 'success',
        });
      } else {
        setPlacementError(
          'Could not confirm this exact order by idempotency key. Please check your Order History before placing another order.',
        );
        setUncertainOutcome(false);
      }
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Unable to check orders.';
      setPlacementError(message);
    } finally {
      setReconciling(false);
    }
  };

  // Success screen (ONLY rendered after confirmed backend order placement/reconciliation)
  if (placedOrder) {
    const addr = placedOrder.deliveryAddress as {
      label?: string;
      line1?: string;
      city?: string;
    } | null;

    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <section className="space-y-5 rounded-3xl border border-success/30 bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-success-soft text-success">
            <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Badge variant="success">Status: {placedOrder.status}</Badge>
              <Badge variant="lime">Payment: {placedOrder.paymentStatus}</Badge>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
              Order placed!
            </h1>
            <p className="text-sm text-ink-muted">
              Reference:{' '}
              <code className="rounded bg-surface-muted px-2 py-0.5 font-mono text-ink">
                {placedOrder.orderNumber}
              </code>
            </p>
            <p className="text-xs text-ink-subtle">
              Order ID:{' '}
              <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-ink">
                {placedOrder.id}
              </code>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 text-left sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-bg p-4 text-xs">
              <p className="font-semibold text-ink">{placedOrder.restaurant.name}</p>
              <p className="mt-0.5 text-ink-muted">
                {placedOrder.restaurant.cuisine} · {placedOrder.restaurant.city}
              </p>
              {placedOrder.estimatedDeliveryMinutes !== null ? (
                <p className="mt-1 inline-flex items-center gap-1 text-primary">
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />~
                  {placedOrder.estimatedDeliveryMinutes} mins estimated
                </p>
              ) : null}
            </div>

            <div className="rounded-2xl border border-border bg-bg p-4 text-xs">
              <p className="font-semibold text-ink">
                Delivery{addr?.label ? ` · ${addr.label}` : ''}
              </p>
              <p className="mt-0.5 text-ink-muted">
                {addr?.line1
                  ? `${addr.line1}${addr.city ? `, ${addr.city}` : ''}`
                  : 'Address saved'}
              </p>
              <p className="mt-1 text-ink-subtle">
                {placedOrder.paymentMethod === 'ONLINE_PLACEHOLDER'
                  ? 'Method: Online payment (placeholder — no real charge)'
                  : 'Method: Cash on delivery (COD)'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-bg p-4 text-left text-sm">
            <ul className="divide-y divide-border">
              {placedOrder.items.map((item) => (
                <li key={item.id} className="flex justify-between py-2 text-xs">
                  <span className="text-ink">
                    {item.quantity} × {item.dishName}
                  </span>
                  <span className="font-medium text-ink tabular-nums">
                    {formatPaise(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-border pt-2.5 font-semibold text-ink">
              <span>Total payable</span>
              <span className="font-display text-xl tabular-nums">
                {formatPaise(placedOrder.pricing.totalPaise)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to={`/orders/${encodeURIComponent(placedOrder.id)}`}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              View order
            </Link>
            <Link
              to="/"
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-border-strong bg-surface px-6 text-sm font-medium text-ink hover:bg-surface-muted"
            >
              Back to discovery
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (cartQuery.isLoading || profileQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-56" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-36 w-full rounded-2xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (cartQuery.isError || !cart) {
    return (
      <ErrorState
        title="Unable to load checkout"
        message={
          cartQuery.error instanceof Error ? cartQuery.error.message : 'Please try again shortly.'
        }
        onRetry={() => {
          void cartQuery.refetch();
        }}
      />
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Checkout</h1>
        <EmptyState
          title="Your cart is empty"
          description="Add dishes from a restaurant menu before proceeding to checkout."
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
      </div>
    );
  }

  const restaurantClosed = cart.restaurantIsOpen === false;
  const hasUnavailableItems = cart.items.some((i) => !i.isAvailable);
  const needsHighValueStep =
    preview !== null && preview.requiresHighValueConfirmation && !highValueConfirmed;
  const canPlaceOrder =
    preview !== null &&
    !isPreviewExpired &&
    explicitConsent &&
    !needsHighValueStep &&
    !placeOrderMutation.isPending &&
    !uncertainOutcome;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            to="/cart"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to cart
          </Link>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
            Checkout & confirmation
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Review your server-verified preview, confirm explicitly, and place your order.
          </p>
        </div>
      </div>

      {restaurantClosed ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>{cart.restaurantName} is currently closed.</strong> Checkout requires an open
            restaurant.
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
            One or more items in your cart are unavailable. Return to your cart to remove them
            before generating a preview.
          </p>
        </div>
      ) : null}

      {invalidatedMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{invalidatedMessage}</p>
        </div>
      ) : null}

      {previewError ? <ErrorState title="Unable to create preview" message={previewError} /> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {/* Section A: Cart Summary */}
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Store className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-ink">
                  {cart.restaurantName ?? 'Selected restaurant'}
                </h2>
              </div>
              <Badge variant={restaurantClosed ? 'neutral' : 'success'}>
                {restaurantClosed ? 'Closed' : 'Open now'}
              </Badge>
            </div>

            <ul className="mt-4 divide-y divide-border">
              {cart.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {item.quantity} × {item.dishName}
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {formatPaise(item.unitPricePaise)} each
                      {!item.isAvailable ? ' · Unavailable' : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold text-ink tabular-nums">
                    {formatPaise(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="text-ink-muted">Cart subtotal</span>
              <span className="font-bold text-ink tabular-nums">
                {formatPaise(cart.subtotalPaise)}
              </span>
            </div>
          </section>

          {/* Section B: Delivery Address */}
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-ink">Delivery address</h2>
              </div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  setAddressModalOpen(true);
                }}
              >
                Add address
              </Button>
            </div>

            {addresses.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No saved delivery addresses"
                  description="Add an address to calculate delivery distance, ETA, and preview your order."
                />
              </div>
            ) : (
              <div
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Select delivery address"
              >
                {addresses.map((addr) => {
                  const selected = selectedAddressId === addr.id;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setSelectedAddressId(addr.id);
                      }}
                      className={cn(
                        'cursor-pointer rounded-2xl border p-4 text-left transition-colors',
                        selected
                          ? 'border-primary bg-primary-light'
                          : 'border-border bg-bg hover:bg-surface-muted',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">{addr.label}</span>
                        {selected ? (
                          <Badge variant="primary">Selected</Badge>
                        ) : addr.isDefault ? (
                          <Badge variant="lime">Default</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {[addr.city, addr.state, addr.postalCode].filter(Boolean).join(', ')}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section C: Coupon & Payment Method */}
          <section className="grid grid-cols-1 gap-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-ink">Coupon code</h2>
              </div>
              <div className="flex gap-2">
                <Input
                  aria-label="Coupon code"
                  placeholder="Enter code (e.g. WELCOME20)"
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponError) setCouponError(null);
                  }}
                />
                <Button
                  variant="secondary"
                  loading={previewMutation.isPending && Boolean(couponInput.trim())}
                  onClick={handleApplyCoupon}
                >
                  Apply
                </Button>
              </div>
              {appliedCouponCode ? (
                <div className="flex items-center justify-between rounded-xl bg-success-soft px-3 py-1.5 text-xs text-success">
                  <span>Applied: {appliedCouponCode}</span>
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    className="cursor-pointer font-semibold underline"
                  >
                    Remove
                  </button>
                </div>
              ) : null}
              {couponError ? (
                <p role="alert" className="text-xs font-medium text-danger">
                  {couponError}
                </p>
              ) : null}
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-bold text-ink">Payment method</h2>
              </div>
              <div className="flex flex-col gap-2" role="radiogroup" aria-label="Payment method">
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentMethod === 'COD'}
                  onClick={() => {
                    setPaymentMethod('COD');
                  }}
                  className={cn(
                    'cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors',
                    paymentMethod === 'COD'
                      ? 'border-primary bg-primary-light text-primary'
                      : 'border-border bg-bg text-ink-muted hover:bg-surface-muted',
                  )}
                >
                  Cash on delivery (COD)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={paymentMethod === 'ONLINE_PLACEHOLDER'}
                  onClick={() => {
                    setPaymentMethod('ONLINE_PLACEHOLDER');
                  }}
                  className={cn(
                    'cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors',
                    paymentMethod === 'ONLINE_PLACEHOLDER'
                      ? 'border-primary bg-primary-light text-primary'
                      : 'border-border bg-bg text-ink-muted hover:bg-surface-muted',
                  )}
                >
                  Online payment (placeholder — no live charge)
                </button>
              </div>
              {paymentMethod === 'ONLINE_PLACEHOLDER' ? (
                <p className="rounded-xl bg-surface-muted px-3 py-2 text-[11px] leading-relaxed text-ink-muted">
                  Online payment is currently a placeholder. No card numbers, CVV, banking
                  credentials, or UPI PINs are collected, and no real payment is processed.
                </p>
              ) : null}
            </div>
          </section>

          {/* Section D: Authoritative Preview & Final Confirmation */}
          {preview ? (
            <section
              aria-label="Checkout confirmation preview"
              className="space-y-5 rounded-3xl border-2 border-primary/25 bg-surface p-6 shadow-[var(--shadow-card)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
                    <h2 className="font-display text-xl font-bold text-ink">
                      Authoritative order preview
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Confirmation reference:{' '}
                    <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-ink">
                      {preview.confirmationId}
                    </code>
                  </p>
                </div>

                <Badge variant={isPreviewExpired ? 'danger' : 'lime'}>
                  <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
                  {isPreviewExpired
                    ? 'Preview expired'
                    : `Expires in ${formatCountdown(remainingSeconds)}`}
                </Badge>
              </div>

              {isPreviewExpired ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-xs text-danger"
                >
                  <p>
                    This checkout preview has expired. Generate a fresh preview to lock in updated
                    availability and pricing.
                  </p>
                  <Button size="sm" onClick={handleReviewOrder}>
                    Refresh preview
                  </Button>
                </div>
              ) : null}

              {preview.requiresHighValueConfirmation ? (
                <div
                  role="alert"
                  className={cn(
                    'space-y-3 rounded-2xl border p-4 text-xs leading-relaxed',
                    highValueConfirmed
                      ? 'border-success/30 bg-success-soft text-success'
                      : 'border-warning/40 bg-warning-soft text-warning',
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {highValueConfirmed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <p>
                      <strong>
                        {highValueConfirmed
                          ? 'High-value order acknowledged.'
                          : 'High-value order notice:'}
                      </strong>{' '}
                      Orders above {formatPaise(preview.highValueThresholdPaise)} require a separate
                      explicit confirmation step before placement.
                    </p>
                  </div>

                  {!highValueConfirmed && !isPreviewExpired ? (
                    <div className="space-y-2.5 pl-6">
                      <label className="flex cursor-pointer items-start gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={highValueAckCheckbox}
                          onChange={(e) => {
                            setHighValueAckCheckbox(e.target.checked);
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-warning accent-warning"
                        />
                        <span>
                          I explicitly acknowledge this high-value order total of{' '}
                          {formatPaise(preview.pricing.totalPaise)}.
                        </span>
                      </label>
                      <Button
                        size="sm"
                        variant="accent"
                        disabled={!highValueAckCheckbox}
                        loading={highValueMutation.isPending}
                        onClick={() => {
                          highValueMutation.mutate(preview.confirmationId);
                        }}
                      >
                        Acknowledge high-value order
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {preview.safetyWarnings.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-warning">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    Dietary & allergen warnings
                  </div>
                  <ul className="space-y-2">
                    {preview.safetyWarnings.map((w, idx) => (
                      <li
                        key={`${w.dishId}-${w.code}-${idx}`}
                        className={cn(
                          'rounded-xl border px-3.5 py-2.5 text-xs',
                          w.severity === 'ALLERGEN_CONFLICT'
                            ? 'border-danger/30 bg-danger-soft text-danger'
                            : 'border-warning/30 bg-warning-soft text-warning',
                        )}
                      >
                        <strong>{w.dishName}:</strong> {w.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-border bg-bg p-4 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    Delivery estimate
                  </p>
                  <p className="mt-1 text-ink-muted">
                    {preview.estimatedDeliveryMinutes !== null
                      ? `~${preview.estimatedDeliveryMinutes} mins`
                      : 'Unavailable without coordinates'}
                    {preview.estimatedDistanceKm !== null
                      ? ` · ${preview.estimatedDistanceKm.toFixed(1)} km`
                      : ''}
                  </p>
                </div>
                <div className="rounded-2xl border border-border bg-bg p-4 text-xs">
                  <p className="font-semibold text-ink">
                    Delivering to {preview.deliveryAddress.label}
                  </p>
                  <p className="mt-1 text-ink-muted">
                    {preview.deliveryAddress.line1}, {preview.deliveryAddress.city}
                  </p>
                </div>
              </div>

              {!isPreviewExpired ? (
                <div className="space-y-3 border-t border-border pt-4">
                  <Input
                    label="Delivery instructions (optional)"
                    maxLength={400}
                    placeholder="Gate code, ring bell, leave at reception…"
                    value={orderNotes}
                    onChange={(e) => {
                      setOrderNotes(e.target.value);
                    }}
                  />

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-bg p-3 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={explicitConsent}
                      onChange={(e) => {
                        setExplicitConsent(e.target.checked);
                        if (placementError) setPlacementError(null);
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-border-strong accent-primary"
                    />
                    <span>
                      I have reviewed the items, delivery address, warnings, payment method (
                      <strong>
                        {preview.paymentMethod === 'ONLINE_PLACEHOLDER'
                          ? 'Online payment (placeholder)'
                          : 'Cash on delivery (COD)'}
                      </strong>
                      ), and total payable amount of{' '}
                      <strong>{formatPaise(preview.pricing.totalPaise)}</strong>, and I authorize
                      placing this order.
                    </span>
                  </label>

                  {placementError ? (
                    <div
                      role="alert"
                      className="space-y-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-xs text-danger"
                    >
                      <p>{placementError}</p>
                      {uncertainOutcome ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={reconciling}
                          onClick={() => {
                            void handleReconcileOrders();
                          }}
                        >
                          Check order status
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        {/* Sticky Price Breakdown / Action Card */}
        <aside className="lg:col-span-1">
          <div className="sticky top-24 space-y-4 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <h2 className="font-display text-lg font-bold text-ink">Price breakdown</h2>

            {preview && !isPreviewExpired ? (
              <dl className="space-y-2.5 border-y border-border py-4 text-sm">
                <div className="flex justify-between text-ink-muted">
                  <dt>Subtotal</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {formatPaise(preview.pricing.subtotalPaise)}
                  </dd>
                </div>
                {preview.pricing.discountPaise > 0 ? (
                  <div className="flex justify-between text-success">
                    <dt>
                      Discount
                      {preview.pricing.couponCode ? ` (${preview.pricing.couponCode})` : ''}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      -{formatPaise(preview.pricing.discountPaise)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between text-ink-muted">
                  <dt>{preview.pricing.disclosure.taxLabel}</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {formatPaise(preview.pricing.taxPaise)}
                  </dd>
                </div>
                <div className="flex justify-between text-ink-muted">
                  <dt>Delivery fee</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {preview.pricing.deliveryFeePaise === 0
                      ? 'Free'
                      : formatPaise(preview.pricing.deliveryFeePaise)}
                  </dd>
                </div>
                <div className="flex justify-between text-ink-muted">
                  <dt>Platform fee</dt>
                  <dd className="font-medium text-ink tabular-nums">
                    {formatPaise(preview.pricing.platformFeePaise)}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <dt className="font-semibold text-ink">Total payable</dt>
                  <dd className="font-display text-2xl font-bold text-ink tabular-nums">
                    {formatPaise(preview.pricing.totalPaise)}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="space-y-2 border-y border-border py-4 text-sm">
                <div className="flex justify-between text-ink-muted">
                  <span>Cart subtotal</span>
                  <span className="font-medium text-ink tabular-nums">
                    {formatPaise(cart.subtotalPaise)}
                  </span>
                </div>
                <p className="text-xs text-ink-subtle">
                  Click <strong>Review Order</strong> to compute taxes, delivery charges, platform
                  fees, and coupon discounts on the server.
                </p>
              </div>
            )}

            <Button
              size="lg"
              variant={preview && !isPreviewExpired ? 'outline' : 'primary'}
              className="w-full"
              loading={previewMutation.isPending}
              disabled={!selectedAddressId || restaurantClosed || hasUnavailableItems}
              onClick={handleReviewOrder}
            >
              {preview && !isPreviewExpired ? 'Refresh preview' : 'Review Order'}
            </Button>

            {preview && !isPreviewExpired ? (
              <Button
                size="lg"
                variant="primary"
                className="w-full"
                loading={placeOrderMutation.isPending}
                disabled={!canPlaceOrder}
                onClick={handleConfirmAndPlaceOrder}
              >
                Confirm and Place Order
              </Button>
            ) : null}

            <p className="rounded-xl bg-surface-muted px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted">
              Orders are placed only after explicit confirmation using a single-use server
              confirmation ID and idempotency key.
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={addressModalOpen}
        onClose={() => {
          setAddressModalOpen(false);
        }}
        title="Add delivery address"
      >
        <AddressForm
          defaultIsDefault={addresses.length === 0}
          defaultCity={profileQuery.profile?.preferredCity ?? undefined}
          onSubmit={handleAddAddress}
          secondaryAction={
            <Button
              variant="ghost"
              onClick={() => {
                setAddressModalOpen(false);
              }}
            >
              Cancel
            </Button>
          }
        />
      </Modal>
    </div>
  );
}
