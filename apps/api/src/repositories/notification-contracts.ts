import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@twiggy/database';
import type { NotificationTypeDto } from '@twiggy/shared';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationTypeDto;
  title: string;
  message: string;
  dedupeKey: string | null;
  readAt: Date | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export interface CreateNotificationInput {
  userId: string;
  type: NotificationTypeDto;
  title: string;
  message: string;
  dedupeKey?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ListNotificationsOptions {
  page: number;
  limit: number;
  unreadOnly: boolean;
}

export interface NotificationRepository {
  listForUser(
    userId: string,
    options: ListNotificationsOptions,
  ): Promise<{ items: NotificationRecord[]; total: number }>;
  countUnreadForUser(userId: string): Promise<number>;
  markReadForUser(
    userId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<NotificationRecord | null>;
  markAllReadForUser(userId: string, readAt: Date): Promise<number>;
  deleteForUser(userId: string, notificationId: string): Promise<boolean>;
  createIdempotent(input: CreateNotificationInput): Promise<NotificationRecord | null>;
}

function asMetadata(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function mapNotificationRow(row: {
  id: string;
  userId: string;
  type: NotificationTypeDto;
  title: string;
  message: string;
  dedupeKey: string | null;
  readAt: Date | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}): NotificationRecord {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    title: row.title,
    message: row.message,
    dedupeKey: row.dedupeKey,
    readAt: row.readAt,
    metadata: asMetadata(row.metadata),
    createdAt: row.createdAt,
  };
}

export function createPrismaNotificationRepository(prisma: PrismaClient): NotificationRepository {
  return {
    async listForUser(userId, options) {
      const where: Prisma.NotificationWhereInput = {
        userId,
        ...(options.unreadOnly ? { readAt: null } : {}),
      };

      const [rows, total] = await Promise.all([
        prisma.notification.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (options.page - 1) * options.limit,
          take: options.limit,
        }),
        prisma.notification.count({ where }),
      ]);

      return { items: rows.map(mapNotificationRow), total };
    },

    async countUnreadForUser(userId) {
      return prisma.notification.count({
        where: { userId, readAt: null },
      });
    },

    async markReadForUser(userId, notificationId, readAt) {
      const existing = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
      });
      if (!existing) return null;
      if (existing.readAt !== null) {
        return mapNotificationRow(existing);
      }

      const updated = await prisma.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt },
      });
      if (updated.count === 0) {
        const refreshed = await prisma.notification.findFirst({
          where: { id: notificationId, userId },
        });
        return refreshed ? mapNotificationRow(refreshed) : null;
      }

      return mapNotificationRow({ ...existing, readAt });
    },

    async markAllReadForUser(userId, readAt) {
      const result = await prisma.notification.updateMany({
        where: { userId, readAt: null },
        data: { readAt },
      });
      return result.count;
    },

    async deleteForUser(userId, notificationId) {
      const result = await prisma.notification.deleteMany({
        where: { id: notificationId, userId },
      });
      return result.count > 0;
    },

    async createIdempotent(input) {
      const id = crypto.randomUUID();
      await prisma.notification.createMany({
        data: [
          {
            id,
            userId: input.userId,
            type: input.type,
            title: input.title,
            message: input.message,
            dedupeKey: input.dedupeKey ?? null,
            ...(input.metadata !== undefined && input.metadata !== null
              ? { metadata: input.metadata as Prisma.InputJsonValue }
              : {}),
          },
        ],
        skipDuplicates: true,
      });

      const row = await prisma.notification.findFirst({
        where: input.dedupeKey ? { dedupeKey: input.dedupeKey } : { id },
      });
      return row ? mapNotificationRow(row) : null;
    },
  };
}
