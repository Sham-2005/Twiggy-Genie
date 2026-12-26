import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError, notificationsApi } from './api-client';
import { useAuthStore } from '../stores/auth-store';
import { useUiStore } from '../stores/ui-store';

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;
export const NOTIFICATIONS_UNREAD_QUERY_KEY = ['notifications-unread'] as const;
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000;

export function useUnreadNotificationsCount() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  return useQuery({
    queryKey: NOTIFICATIONS_UNREAD_QUERY_KEY,
    enabled: isAuthenticated,
    queryFn: ({ signal }) => notificationsApi.getUnreadCount(signal),
    staleTime: 10_000,
    // Periodic polling + window-focus refresh (not push/WebSocket real-time).
    refetchInterval: isAuthenticated ? NOTIFICATION_POLL_INTERVAL_MS : false,
    refetchOnWindowFocus: true,
  });
}

export function useNotificationsQuery(options: {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
  enabled?: boolean;
}) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;
  const unreadOnly = options.unreadOnly ?? false;
  const enabled = isAuthenticated && (options.enabled ?? true);

  return useQuery({
    queryKey: [...NOTIFICATIONS_QUERY_KEY, { page, limit, unreadOnly }] as const,
    enabled,
    queryFn: ({ signal }) => notificationsApi.list({ page, limit, unreadOnly }, signal),
    staleTime: 10_000,
    refetchInterval: enabled ? NOTIFICATION_POLL_INTERVAL_MS : false,
    refetchOnWindowFocus: true,
  });
}

export function useNotificationMutations() {
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_UNREAD_QUERY_KEY });
  };

  const markRead = useMutation({
    mutationFn: (notificationId: string) => notificationsApi.markRead(notificationId),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (err) => {
      pushToast({
        title: 'Could not mark notification as read',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: (result) => {
      invalidateAll();
      if (result.updatedCount > 0) {
        pushToast({
          title: 'All notifications marked as read',
          variant: 'success',
        });
      }
    },
    onError: (err) => {
      pushToast({
        title: 'Could not update notifications',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const deleteNotification = useMutation({
    mutationFn: (notificationId: string) => notificationsApi.delete(notificationId),
    onSuccess: () => {
      invalidateAll();
      pushToast({ title: 'Notification removed', variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not remove notification',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  return { markRead, markAllRead, deleteNotification };
}
