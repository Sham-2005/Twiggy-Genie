export type NotificationTypeDto =
  | 'ORDER_PLACED'
  | 'ORDER_ACCEPTED'
  | 'ORDER_PREPARING'
  | 'ORDER_OUT_FOR_DELIVERY'
  | 'ORDER_DELIVERED'
  | 'ORDER_CANCELLED'
  | 'RECOMMENDATION'
  | 'ACCOUNT'
  | 'SYSTEM';

export interface NotificationDto {
  id: string;
  type: NotificationTypeDto;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}

export interface UnreadNotificationsCountDto {
  unreadCount: number;
}
