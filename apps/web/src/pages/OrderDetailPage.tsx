import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  CreditCard,
  MapPin,
  RefreshCw,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { DeliveryMap } from '../components/domain/DeliveryMap';
import { OrderProgressTracker } from '../components/domain/OrderProgressTracker';
import {
  TERMINAL_ORDER_STATUSES,
  formatOrderDateTime,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  getOrderStatusBadgeVariant,
} from '../lib/order-format';
import { Modal } from '../components/ui/overlays';
import { Badge, Button, ErrorState, Input, LoadingSpinner } from '../components/ui/primitives';
import { ApiClientError, ordersApi } from '../lib/api-client';
import { formatPaise } from '../lib/use-cart';
import { useUiStore } from '../stores/ui-store';

const TRACK_POLL_INTERVAL_MS = 15_000;

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelInFlightRef = useRef(false);

  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    enabled: Boolean(orderId),
    queryFn: ({ signal }) => ordersApi.getOrder(orderId, signal),
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const status = query.state.data?.status;
      if (status && TERMINAL_ORDER_STATUSES.has(status)) return false;
      return TRACK_POLL_INTERVAL_MS;
    },
  });

  const trackQuery = useQuery({
    queryKey: ['order-track', orderId],
    enabled: Boolean(orderId) && !orderQuery.isError,
    queryFn: ({ signal }) => ordersApi.trackOrder(orderId, signal),
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const status = query.state.data?.status ?? orderQuery.data?.status;
      if (status && TERMINAL_ORDER_STATUSES.has(status)) return false;
      return TRACK_POLL_INTERVAL_MS;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason: string) => ordersApi.cancelOrder(orderId, reason),
    onSuccess: (updatedOrder) => {
      cancelInFlightRef.current = false;
      queryClient.setQueryData(['order', orderId], updatedOrder);
      void queryClient.invalidateQueries({ queryKey: ['order-track', orderId] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      setCancelModalOpen(false);
      setCancelReason('');
      setCancelError(null);
      pushToast({
        title: 'Order cancelled',
        description: `Order ${updatedOrder.orderNumber} is now ${updatedOrder.status}.`,
        variant: 'info',
      });
    },
    onError: (err) => {
      cancelInFlightRef.current = false;
      const message = err instanceof ApiClientError ? err.message : 'Unable to cancel this order.';
      setCancelError(message);
      // Refetch so UI stays synchronized with backend status if it changed concurrently.
      void queryClient.invalidateQueries({ queryKey: ['order', orderId] });
      void queryClient.invalidateQueries({ queryKey: ['order-track', orderId] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      pushToast({ title: 'Cancellation failed', description: message, variant: 'error' });
    },
  });

  const handleRefresh = () => {
    void orderQuery.refetch();
    void trackQuery.refetch();
  };

  const handleConfirmCancel = () => {
    if (cancelInFlightRef.current || cancelMutation.isPending) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Please enter a brief cancellation reason (at least 3 characters).');
      return;
    }
    cancelInFlightRef.current = true;
    setCancelError(null);
    cancelMutation.mutate(trimmed);
  };

  if (orderQuery.isLoading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center">
        <LoadingSpinner label="Loading order details…" />
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    return (
      <div className="space-y-6">
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to orders
        </Link>
        <ErrorState
          title="Order unavailable"
          message={
            orderQuery.error instanceof ApiClientError
              ? orderQuery.error.message
              : 'This order could not be found or you do not have access to view it.'
          }
          onRetry={handleRefresh}
        />
      </div>
    );
  }

  const order = orderQuery.data;
  const tracking = trackQuery.data;
  const currentStatus = tracking?.status ?? order.status;
  const timeline = tracking?.timeline ?? order.statusHistory;
  const isTerminal = TERMINAL_ORDER_STATUSES.has(currentStatus);
  const canCancel = Boolean(tracking?.canCancel);

  const addr = order.deliveryAddress as {
    label?: string;
    line1?: string;
    line2?: string | null;
    landmark?: string | null;
    city?: string;
    state?: string | null;
    postalCode?: string | null;
  } | null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to orders
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={orderQuery.isFetching || trackQuery.isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={handleRefresh}
          >
            Refresh status
          </Button>
          {canCancel ? (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                setCancelError(null);
                setCancelModalOpen(true);
              }}
            >
              Cancel order
            </Button>
          ) : null}
        </div>
      </div>

      {/* Header & Progress */}
      <section className="space-y-5 rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getOrderStatusBadgeVariant(currentStatus)}>
                {formatOrderStatusLabel(currentStatus)}
              </Badge>
              <Badge variant="lime">Payment: {formatOrderStatusLabel(order.paymentStatus)}</Badge>
              {!isTerminal ? <Badge variant="neutral">Auto-refreshing</Badge> : null}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Order {order.orderNumber}
            </h1>
            <p className="text-xs text-ink-subtle">
              Order ID:{' '}
              <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-ink">
                {order.id}
              </code>{' '}
              · Placed {formatOrderDateTime(order.placedAt)}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs text-ink-muted">Total payable</p>
            <p className="font-display text-3xl font-bold text-ink tabular-nums">
              {formatPaise(order.pricing.totalPaise)}
            </p>
          </div>
        </div>

        <OrderProgressTracker
          status={currentStatus}
          history={timeline}
          cancellationReason={order.cancellationReason}
          cancelledAt={order.cancelledAt}
        />

        {tracking?.trackingDisclaimer ? (
          <div
            role="note"
            className="flex items-start gap-2 rounded-2xl bg-surface-muted px-4 py-3 text-xs text-ink-muted"
          >
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
              aria-hidden="true"
            />
            <p>{tracking.trackingDisclaimer}</p>
          </div>
        ) : null}

        {!canCancel && !isTerminal ? (
          <p className="text-xs text-ink-muted">
            Cancellation is no longer available once an order moves past acceptance.
          </p>
        ) : null}
      </section>

      {tracking?.deliverySimulation ? (
        <DeliveryMap
          simulation={tracking.deliverySimulation}
          restaurantName={order.restaurant.name}
          {...(addr?.city ? { destinationCity: addr.city } : {})}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Ordered Items */}
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Store className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-ink">{order.restaurant.name}</h2>
              </div>
              <Link
                to={`/restaurants/${encodeURIComponent(order.restaurant.id)}`}
                className="text-xs font-semibold text-primary hover:underline"
              >
                View restaurant
              </Link>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              {order.restaurant.cuisine} · {order.restaurant.city}
            </p>

            <ul className="mt-4 divide-y divide-border">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">
                      {item.quantity} × {item.dishName}
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {formatPaise(item.unitPricePaise)} each
                    </p>
                    {item.notes ? (
                      <p className="mt-0.5 text-xs text-ink-subtle italic">Note: {item.notes}</p>
                    ) : null}
                  </div>
                  <span className="shrink-0 font-semibold text-ink tabular-nums">
                    {formatPaise(item.lineTotalPaise)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Status History Timeline */}
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold text-ink">Status history</h2>
            </div>

            {timeline.length === 0 ? (
              <p className="mt-3 text-xs text-ink-muted">No status transitions recorded yet.</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {timeline.map((entry, idx) => (
                  <li
                    key={`${entry.toStatus}-${entry.createdAt}-${idx}`}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-border bg-bg px-4 py-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-ink">
                        {entry.fromStatus
                          ? `${formatOrderStatusLabel(entry.fromStatus)} → ${formatOrderStatusLabel(entry.toStatus)}`
                          : formatOrderStatusLabel(entry.toStatus)}
                      </p>
                      {entry.reason ? <p className="text-ink-muted">{entry.reason}</p> : null}
                    </div>
                    <time className="text-ink-subtle">{formatOrderDateTime(entry.createdAt)}</time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {/* Side Column: Pricing, Delivery & Payment */}
        <aside className="space-y-6 lg:col-span-1">
          <section className="rounded-3xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <h2 className="font-display text-lg font-bold text-ink">Price summary</h2>
            <dl className="mt-4 space-y-2.5 border-y border-border py-4 text-sm">
              <div className="flex justify-between text-ink-muted">
                <dt>Subtotal</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatPaise(order.pricing.subtotalPaise)}
                </dd>
              </div>
              {order.pricing.discountPaise > 0 ? (
                <div className="flex justify-between text-success">
                  <dt>
                    Discount{order.pricing.couponCode ? ` (${order.pricing.couponCode})` : ''}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    -{formatPaise(order.pricing.discountPaise)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between text-ink-muted">
                <dt>Tax</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatPaise(order.pricing.taxPaise)}
                </dd>
              </div>
              <div className="flex justify-between text-ink-muted">
                <dt>Delivery fee</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {order.pricing.deliveryFeePaise === 0
                    ? 'Free'
                    : formatPaise(order.pricing.deliveryFeePaise)}
                </dd>
              </div>
              <div className="flex justify-between text-ink-muted">
                <dt>Platform fee</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatPaise(order.pricing.platformFeePaise)}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Total</span>
              <span className="font-display text-2xl font-bold text-ink tabular-nums">
                {formatPaise(order.pricing.totalPaise)}
              </span>
            </div>
          </section>

          <section className="space-y-4 rounded-3xl border border-border bg-surface p-6 text-xs shadow-[var(--shadow-card)]">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Delivery address{addr?.label ? ` · ${addr.label}` : ''}
              </p>
              <p className="text-ink-muted">
                {addr?.line1 ?? 'Address snapshot unavailable'}
                {addr?.line2 ? `, ${addr.line2}` : ''}
                {addr?.landmark ? ` (${addr.landmark})` : ''}
              </p>
              {addr ? (
                <p className="text-ink-subtle">
                  {[addr.city, addr.state, addr.postalCode].filter(Boolean).join(', ')}
                </p>
              ) : null}
            </div>

            <div className="space-y-1 border-t border-border pt-3">
              <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Timing estimates
              </p>
              <p className="text-ink-muted">
                Prep:{' '}
                {order.estimatedPrepMinutes !== null ? `${order.estimatedPrepMinutes} min` : '—'}
                {' · '}
                Delivery:{' '}
                {order.estimatedDeliveryMinutes !== null
                  ? `~${order.estimatedDeliveryMinutes} min`
                  : '—'}
              </p>
            </div>

            <div className="space-y-1 border-t border-border pt-3">
              <p className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <CreditCard className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                Payment
              </p>
              <p className="text-ink-muted">
                {formatPaymentMethodLabel(order.paymentMethod)} ·{' '}
                {formatOrderStatusLabel(order.paymentStatus)}
              </p>
            </div>

            {order.notes ? (
              <div className="space-y-1 border-t border-border pt-3">
                <p className="font-semibold text-ink">Delivery instructions</p>
                <p className="text-ink-muted italic">{order.notes}</p>
              </div>
            ) : null}
          </section>
        </aside>
      </div>

      <Modal
        open={cancelModalOpen}
        onClose={() => {
          if (!cancelMutation.isPending) {
            setCancelModalOpen(false);
            setCancelError(null);
          }
        }}
        title="Cancel this order?"
      >
        <div className="space-y-4">
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-xs text-warning"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Cancellation is subject to backend validation and is only permitted before the
              restaurant begins preparing your order.
            </p>
          </div>

          <Input
            id="cancel-reason"
            name="cancelReason"
            label="Reason for cancellation"
            maxLength={300}
            placeholder="e.g. Ordered by mistake, changed plans"
            value={cancelReason}
            onChange={(e) => {
              setCancelReason(e.target.value);
              if (cancelError) setCancelError(null);
            }}
            error={cancelError ?? undefined}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={cancelMutation.isPending}
              onClick={() => {
                setCancelModalOpen(false);
                setCancelError(null);
              }}
            >
              Keep order
            </Button>
            <Button
              variant="danger"
              loading={cancelMutation.isPending}
              onClick={handleConfirmCancel}
            >
              Confirm cancellation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
