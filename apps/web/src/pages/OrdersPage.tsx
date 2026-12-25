import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  RefreshCw,
  Store,
} from 'lucide-react';
import {
  formatOrderDateTime,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  getOrderStatusBadgeVariant,
} from '../lib/order-format';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../components/ui/primitives';
import { ordersApi } from '../lib/api-client';
import { formatPaise } from '../lib/use-cart';

const ORDERS_PAGE_SIZE = 10;

export function OrdersPage() {
  const [page, setPage] = useState(1);

  const ordersQuery = useQuery({
    queryKey: ['orders', page],
    queryFn: ({ signal }) => ordersApi.listOrders(page, ORDERS_PAGE_SIZE, signal),
    staleTime: 15_000,
  });

  if (ordersQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (ordersQuery.isError || !ordersQuery.data) {
    return (
      <div className="space-y-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink">My Orders</h1>
        <ErrorState
          title="Unable to load orders"
          message={
            ordersQuery.error instanceof Error
              ? ordersQuery.error.message
              : 'Please try again shortly.'
          }
          onRetry={() => {
            void ordersQuery.refetch();
          }}
        />
      </div>
    );
  }

  const { items, pagination } = ordersQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">My Orders</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {pagination.total > 0
              ? `Showing ${items.length} of ${pagination.total} order${pagination.total === 1 ? '' : 's'}.`
              : 'Your past and active food orders appear here.'}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={ordersQuery.isFetching}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => {
            void ordersQuery.refetch();
          }}
        >
          Refresh
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No orders yet"
          description="Explore restaurants and place your first order to track it here."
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
          <div className="space-y-3">
            {items.map((order) => {
              const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
              return (
                <article
                  key={order.id}
                  className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-card-hover)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <PackageCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                      <code className="rounded bg-surface-muted px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                        {order.orderNumber}
                      </code>
                      <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                        {formatOrderStatusLabel(order.status)}
                      </Badge>
                    </div>

                    <div>
                      <h2 className="truncate text-base font-semibold text-ink">
                        {order.restaurant.name}
                      </h2>
                      <p className="text-xs text-ink-muted">
                        {order.restaurant.city} · Placed {formatOrderDateTime(order.placedAt)}
                      </p>
                    </div>

                    <p className="text-xs text-ink-subtle">
                      {itemCount} item{itemCount === 1 ? '' : 's'} ·{' '}
                      {formatPaymentMethodLabel(order.paymentMethod)} (
                      {formatOrderStatusLabel(order.paymentStatus)})
                    </p>
                  </div>

                  <div className="flex flex-row items-center justify-between gap-4 sm:flex-col sm:items-end">
                    <p className="font-display text-xl font-bold text-ink tabular-nums">
                      {formatPaise(order.pricing.totalPaise)}
                    </p>
                    <Link
                      to={`/orders/${encodeURIComponent(order.id)}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-white hover:bg-primary-hover"
                    >
                      View details
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {pagination.totalPages > 1 ? (
            <nav
              aria-label="Orders pagination"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3"
            >
              <p className="text-xs text-ink-muted">
                Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>{' '}
                ({pagination.total} total)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasPrevPage}
                  leftIcon={<ChevronLeft className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                  }}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasNextPage}
                  rightIcon={<ChevronRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setPage((p) => p + 1);
                  }}
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
