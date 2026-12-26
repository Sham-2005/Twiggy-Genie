import crypto from 'node:crypto';
import type { Prisma } from '@twiggy/database';
import {
  HTTP_STATUS,
  type NotificationDto,
  type NotificationTypeDto,
  type OrderLifecycleStatus,
  type PaginatedResponse,
  type UnreadNotificationsCountDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  CreateNotificationInput,
  ListNotificationsOptions,
  NotificationRecord,
  NotificationRepository,
} from '../repositories/notification-contracts.js';

export type NotifiableOrderStatus =
  'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';

export const ORDER_STATUS_TO_NOTIFICATION_TYPE: Record<NotifiableOrderStatus, NotificationTypeDto> =
  {
    PLACED: 'ORDER_PLACED',
    ACCEPTED: 'ORDER_ACCEPTED',
    PREPARING: 'ORDER_PREPARING',
    OUT_FOR_DELIVERY: 'ORDER_OUT_FOR_DELIVERY',
    DELIVERED: 'ORDER_DELIVERED',
    CANCELLED: 'ORDER_CANCELLED',
  };

export function isNotifiableOrderStatus(
  status: OrderLifecycleStatus,
): status is NotifiableOrderStatus {
  return (
    status === 'PLACED' ||
    status === 'ACCEPTED' ||
    status === 'PREPARING' ||
    status === 'OUT_FOR_DELIVERY' ||
    status === 'DELIVERED' ||
    status === 'CANCELLED'
  );
}

export interface OrderLifecycleNotificationInput {
  userId: string;
  orderId: string;
  orderNumber: string;
  toStatus: OrderLifecycleStatus;
  restaurantName: string;
}

export function buildOrderLifecycleNotification(
  input: OrderLifecycleNotificationInput,
): CreateNotificationInput | null {
  if (!isNotifiableOrderStatus(input.toStatus)) {
    return null;
  }

  const safeRestaurant = input.restaurantName.trim() || 'the restaurant';
  const orderRef = input.orderNumber.trim();
  const type = ORDER_STATUS_TO_NOTIFICATION_TYPE[input.toStatus];

  let title: string;
  let message: string;

  switch (input.toStatus) {
    case 'PLACED':
      title = 'Order placed';
      message = `Your order ${orderRef} with ${safeRestaurant} has been placed.`;
      break;
    case 'ACCEPTED':
      title = 'Order accepted';
      message = `${safeRestaurant} has accepted your order ${orderRef}.`;
      break;
    case 'PREPARING':
      title = 'Preparing your order';
      message = `${safeRestaurant} has started preparing your order ${orderRef}.`;
      break;
    case 'OUT_FOR_DELIVERY':
      title = 'Order out for delivery';
      message = `Your order ${orderRef} from ${safeRestaurant} is out for delivery.`;
      break;
    case 'DELIVERED':
      title = 'Order delivered';
      message = `Your order ${orderRef} from ${safeRestaurant} has been delivered.`;
      break;
    case 'CANCELLED':
      title = 'Order cancelled';
      message = `Your order ${orderRef} with ${safeRestaurant} has been cancelled.`;
      break;
  }

  return {
    userId: input.userId,
    type,
    title,
    message,
    dedupeKey: `order:${input.orderId}:${input.toStatus}`,
    // Keep metadata strictly non-sensitive: no address, phone, tokens, or payment secrets.
    metadata: {
      orderId: input.orderId,
      orderNumber: orderRef,
      status: input.toStatus,
      restaurantName: safeRestaurant,
    },
  };
}

/**
 * Inserts an authoritative order lifecycle notification inside an active Prisma
 * transaction. Uses `createMany` with `skipDuplicates: true` (ON CONFLICT DO NOTHING)
 * so repeated events never abort the surrounding PostgreSQL transaction or create
 * duplicate rows.
 */
export async function createOrderLifecycleNotificationTx(
  tx: Prisma.TransactionClient,
  input: OrderLifecycleNotificationInput,
): Promise<void> {
  const payload = buildOrderLifecycleNotification(input);
  if (!payload) return;
  await tx.notification.createMany({
    data: [
      {
        id: crypto.randomUUID(),
        userId: payload.userId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        dedupeKey: payload.dedupeKey ?? null,
        metadata: payload.metadata as Prisma.InputJsonValue,
      },
    ],
    skipDuplicates: true,
  });
}

function mapNotificationDto(record: NotificationRecord): NotificationDto {
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    message: record.message,
    readAt: record.readAt ? record.readAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    metadata: record.metadata,
  };
}

export class NotificationService {
  constructor(private readonly repository: NotificationRepository) {}

  async listNotifications(
    userId: string,
    options: ListNotificationsOptions,
  ): Promise<PaginatedResponse<NotificationDto>> {
    const { items, total } = await this.repository.listForUser(userId, options);
    const totalPages = Math.max(1, Math.ceil(total / options.limit));
    return {
      items: items.map(mapNotificationDto),
      pagination: {
        page: options.page,
        limit: options.limit,
        total,
        totalPages,
        hasNextPage: options.page < totalPages,
        hasPrevPage: options.page > 1,
      },
    };
  }

  async getUnreadCount(userId: string): Promise<UnreadNotificationsCountDto> {
    const unreadCount = await this.repository.countUnreadForUser(userId);
    return { unreadCount };
  }

  async markRead(userId: string, notificationId: string): Promise<NotificationDto> {
    const updated = await this.repository.markReadForUser(userId, notificationId, new Date());
    if (!updated) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'NOTIFICATION_NOT_FOUND',
        'Notification not found.',
      );
    }
    return mapNotificationDto(updated);
  }

  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    const updatedCount = await this.repository.markAllReadForUser(userId, new Date());
    return { updatedCount };
  }

  async deleteNotification(userId: string, notificationId: string): Promise<{ deleted: true }> {
    const deleted = await this.repository.deleteForUser(userId, notificationId);
    if (!deleted) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'NOTIFICATION_NOT_FOUND',
        'Notification not found.',
      );
    }
    return { deleted: true };
  }

  /**
   * Internal backend-only notification creator (never exposed as a client POST route).
   */
  async createSystemNotification(input: CreateNotificationInput): Promise<NotificationDto | null> {
    const record = await this.repository.createIdempotent(input);
    return record ? mapNotificationDto(record) : null;
  }
}
