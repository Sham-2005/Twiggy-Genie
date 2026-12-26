import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Info,
  PackageCheck,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { NotificationTypeDto } from '@twiggy/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Skeleton,
  type BadgeVariant,
} from '../components/ui/primitives';
import { cn } from '../lib/cn';
import {
  NOTIFICATION_TYPE_LABELS,
  getNotificationOrderId,
  getNotificationTargetPath,
} from '../lib/notification-format';
import { formatOrderDateTime } from '../lib/order-format';
import {
  useNotificationMutations,
  useNotificationsQuery,
  useUnreadNotificationsCount,
} from '../lib/use-notifications';

const PAGE_SIZE = 15;

function getTypeBadgeVariant(type: NotificationTypeDto): BadgeVariant {
  switch (type) {
    case 'ORDER_DELIVERED':
      return 'success';
    case 'ORDER_CANCELLED':
      return 'danger';
    case 'ORDER_OUT_FOR_DELIVERY':
      return 'accent';
    case 'ORDER_PREPARING':
    case 'ORDER_ACCEPTED':
      return 'lime';
    case 'ORDER_PLACED':
      return 'primary';
    case 'RECOMMENDATION':
      return 'lime';
    case 'ACCOUNT':
    case 'SYSTEM':
      return 'neutral';
  }
}

function TypeIcon({ type }: { type: NotificationTypeDto }) {
  switch (type) {
    case 'ORDER_CANCELLED':
      return <XCircle className="h-5 w-5 text-danger" aria-hidden="true" />;
    case 'ORDER_PLACED':
    case 'ORDER_ACCEPTED':
    case 'ORDER_PREPARING':
    case 'ORDER_OUT_FOR_DELIVERY':
    case 'ORDER_DELIVERED':
      return <PackageCheck className="h-5 w-5 text-primary" aria-hidden="true" />;
    case 'RECOMMENDATION':
      return <Sparkles className="h-5 w-5 text-accent" aria-hidden="true" />;
    case 'ACCOUNT':
      return <UserCheck className="h-5 w-5 text-primary" aria-hidden="true" />;
    case 'SYSTEM':
      return <Info className="h-5 w-5 text-ink-muted" aria-hidden="true" />;
  }
}

export function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const unreadQuery = useUnreadNotificationsCount();
  const notificationsQuery = useNotificationsQuery({ page, limit: PAGE_SIZE, unreadOnly });
  const { markRead, markAllRead, deleteNotification } = useNotificationMutations();

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
              Notifications
            </h1>
            {unreadCount > 0 ? <Badge variant="accent">{unreadCount} unread</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Order updates, recommendations, and account notices. Updates automatically refresh every
            30 seconds via polling (no push or SMS).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={notificationsQuery.isFetching}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              void notificationsQuery.refetch();
              void unreadQuery.refetch();
            }}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={unreadCount === 0 || markAllRead.isPending}
            loading={markAllRead.isPending}
            leftIcon={<CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              markAllRead.mutate();
            }}
          >
            Mark all read
          </Button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Filter notifications"
        className="inline-flex rounded-xl border border-border bg-surface p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!unreadOnly}
          onClick={() => {
            setUnreadOnly(false);
            setPage(1);
          }}
          className={cn(
            'cursor-pointer rounded-lg px-4 py-1.5 text-sm font-medium transition-colors',
            !unreadOnly ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
          )}
        >
          All
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={unreadOnly}
          onClick={() => {
            setUnreadOnly(true);
            setPage(1);
          }}
          className={cn(
            'cursor-pointer rounded-lg px-4 py-1.5 text-sm font-medium transition-colors',
            unreadOnly ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
          )}
        >
          Unread
        </button>
      </div>

      {notificationsQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : notificationsQuery.isError || !notificationsQuery.data ? (
        <ErrorState
          title="Unable to load notifications"
          message={
            notificationsQuery.error instanceof Error
              ? notificationsQuery.error.message
              : 'Please try again shortly.'
          }
          onRetry={() => {
            void notificationsQuery.refetch();
          }}
        />
      ) : notificationsQuery.data.items.length === 0 ? (
        <EmptyState
          title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          description={
            unreadOnly
              ? 'You have read all of your notifications.'
              : 'When you place orders or receive account updates, they will appear here.'
          }
          action={
            unreadOnly ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setUnreadOnly(false);
                  setPage(1);
                }}
              >
                Show all notifications
              </Button>
            ) : (
              <Link
                to="/discover"
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-white hover:bg-primary-hover"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                Explore food
              </Link>
            )
          }
        />
      ) : (
        <>
          <ul className="space-y-3">
            {notificationsQuery.data.items.map((item) => {
              const isUnread = item.readAt === null;
              const targetPath = getNotificationTargetPath(item);
              const orderId = getNotificationOrderId(item);

              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex flex-col gap-4 rounded-2xl border bg-surface p-5 shadow-[var(--shadow-card)] sm:flex-row sm:items-start sm:justify-between',
                    isUnread ? 'border-primary/35 bg-secondary-soft/30' : 'border-border',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted">
                      <TypeIcon type={item.type} />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getTypeBadgeVariant(item.type)}>
                          {NOTIFICATION_TYPE_LABELS[item.type]}
                        </Badge>
                        {isUnread ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent">
                            <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
                            Unread
                          </span>
                        ) : null}
                        <span className="text-xs text-ink-subtle">
                          {formatOrderDateTime(item.createdAt)}
                        </span>
                      </div>
                      <h2 className="text-sm font-semibold text-ink">{item.title}</h2>
                      <p className="text-sm text-ink-muted">{item.message}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    {targetPath ? (
                      <Link
                        to={targetPath}
                        onClick={() => {
                          if (isUnread) markRead.mutate(item.id);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-white hover:bg-primary-hover"
                      >
                        {orderId ? 'View order' : 'Open'}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    ) : null}

                    <div className="flex items-center gap-1.5">
                      {isUnread ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={markRead.isPending}
                          leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() => {
                            markRead.mutate(item.id);
                          }}
                        >
                          Mark read
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete notification: ${item.title}`}
                        disabled={deleteNotification.isPending}
                        onClick={() => {
                          deleteNotification.mutate(item.id);
                        }}
                      >
                        <Trash2
                          className="h-4 w-4 text-ink-subtle hover:text-danger"
                          aria-hidden="true"
                        />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {notificationsQuery.data.pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border pt-4">
              <p className="text-xs text-ink-muted">
                Page {notificationsQuery.data.pagination.page} of{' '}
                {notificationsQuery.data.pagination.totalPages} (
                {notificationsQuery.data.pagination.total} total)
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!notificationsQuery.data.pagination.hasPrevPage}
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
                  disabled={!notificationsQuery.data.pagination.hasNextPage}
                  onClick={() => {
                    setPage((p) => p + 1);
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
    </div>
  );
}
