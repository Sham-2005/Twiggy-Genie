import type { NotificationDto, NotificationTypeDto } from '@twiggy/shared';

export const NOTIFICATION_TYPE_LABELS: Record<NotificationTypeDto, string> = {
  ORDER_PLACED: 'Order placed',
  ORDER_ACCEPTED: 'Order accepted',
  ORDER_PREPARING: 'Preparing',
  ORDER_OUT_FOR_DELIVERY: 'Out for delivery',
  ORDER_DELIVERED: 'Delivered',
  ORDER_CANCELLED: 'Cancelled',
  RECOMMENDATION: 'Recommendation',
  ACCOUNT: 'Account',
  SYSTEM: 'System',
};

export function getNotificationOrderId(notification: NotificationDto): string | null {
  const meta = notification.metadata;
  if (!meta) return null;
  const orderId = meta.orderId;
  return typeof orderId === 'string' && orderId.trim().length > 0 ? orderId.trim() : null;
}

export function getNotificationTargetPath(notification: NotificationDto): string | null {
  const orderId = getNotificationOrderId(notification);
  if (orderId) {
    return `/orders/${encodeURIComponent(orderId)}`;
  }
  if (notification.type === 'RECOMMENDATION') {
    return '/discover';
  }
  if (notification.type === 'ACCOUNT') {
    return '/profile';
  }
  return null;
}

export function formatNotificationBadgeCount(count: number): string {
  if (count > 99) return '99+';
  return String(Math.max(0, count));
}

export function formatRelativeNotificationTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSeconds < 60) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
