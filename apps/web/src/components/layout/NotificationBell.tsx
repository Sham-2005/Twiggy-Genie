import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CheckCheck, Info, PackageCheck, Sparkles, UserCheck, XCircle } from 'lucide-react';
import type { NotificationDto, NotificationTypeDto } from '@twiggy/shared';
import { cn } from '../../lib/cn';
import {
  formatNotificationBadgeCount,
  formatRelativeNotificationTime,
  getNotificationTargetPath,
} from '../../lib/notification-format';
import {
  useNotificationMutations,
  useNotificationsQuery,
  useUnreadNotificationsCount,
} from '../../lib/use-notifications';
import { Button, LoadingSpinner } from '../ui/primitives';

function NotificationIcon({ type }: { type: NotificationTypeDto }) {
  switch (type) {
    case 'ORDER_CANCELLED':
      return <XCircle className="h-4 w-4 text-danger" aria-hidden="true" />;
    case 'ORDER_PLACED':
    case 'ORDER_ACCEPTED':
    case 'ORDER_PREPARING':
    case 'ORDER_OUT_FOR_DELIVERY':
    case 'ORDER_DELIVERED':
      return <PackageCheck className="h-4 w-4 text-primary" aria-hidden="true" />;
    case 'RECOMMENDATION':
      return <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />;
    case 'ACCOUNT':
      return <UserCheck className="h-4 w-4 text-primary" aria-hidden="true" />;
    case 'SYSTEM':
      return <Info className="h-4 w-4 text-ink-muted" aria-hidden="true" />;
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const unreadQuery = useUnreadNotificationsCount();
  const listQuery = useNotificationsQuery({ page: 1, limit: 8, enabled: open });
  const { markRead, markAllRead } = useNotificationMutations();

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleOpenItem = (notification: NotificationDto) => {
    if (notification.readAt === null) {
      markRead.mutate(notification.id);
    }
    const targetPath = getNotificationTargetPath(notification);
    setOpen(false);
    if (targetPath) {
      void navigate(targetPath);
    } else {
      void navigate('/notifications');
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((v) => !v);
        }}
        className="relative inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-border text-ink-muted hover:bg-surface-muted hover:text-ink"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-badge"
            className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white"
          >
            {formatNotificationBadgeCount(unreadCount)}
          </span>
        ) : null}
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="dialog"
            aria-label="Recent notifications"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="fixed top-16 right-4 left-4 z-40 mt-1 overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--shadow-dropdown)] sm:absolute sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-96 sm:max-w-[calc(100vw-2rem)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Notifications</h2>
                <p className="text-[11px] text-ink-subtle">Refreshes every 30s (polling)</p>
              </div>
              {unreadCount > 0 ? (
                <button
                  type="button"
                  disabled={markAllRead.isPending}
                  onClick={() => {
                    markAllRead.mutate();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-surface-muted disabled:opacity-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              ) : null}
            </div>

            <div className="max-h-80 overflow-y-auto">
              {listQuery.isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <LoadingSpinner label="Loading notifications…" />
                </div>
              ) : listQuery.isError ? (
                <div className="space-y-2 p-4 text-center">
                  <p className="text-xs text-danger">Unable to load notifications.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void listQuery.refetch();
                    }}
                  >
                    Try again
                  </Button>
                </div>
              ) : listQuery.data && listQuery.data.items.length > 0 ? (
                <ul className="divide-y divide-border">
                  {listQuery.data.items.map((item) => {
                    const isUnread = item.readAt === null;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            handleOpenItem(item);
                          }}
                          className={cn(
                            'flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted',
                            isUnread && 'bg-secondary-soft/40',
                          )}
                        >
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-muted">
                            <NotificationIcon type={item.type} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span
                                className={cn(
                                  'truncate text-xs text-ink',
                                  isUnread ? 'font-semibold' : 'font-medium',
                                )}
                              >
                                {item.title}
                              </span>
                              <span className="shrink-0 text-[10px] text-ink-subtle">
                                {formatRelativeNotificationTime(item.createdAt)}
                              </span>
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">
                              {item.message}
                            </span>
                          </span>
                          {isUnread ? (
                            <span
                              aria-label="Unread"
                              className="mt-2 h-2 w-2 shrink-0 rounded-full bg-accent"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="px-4 py-8 text-center">
                  <p className="text-sm font-medium text-ink">You are all caught up</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Order updates and account notices will appear here.
                  </p>
                </div>
              )}
            </div>

            <div className="border-t border-border px-4 py-2.5 text-center">
              <Link
                to="/notifications"
                onClick={() => {
                  setOpen(false);
                }}
                className="text-xs font-semibold text-primary hover:underline"
              >
                View all notifications
              </Link>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
