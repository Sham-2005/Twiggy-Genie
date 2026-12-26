import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { Prisma } from '@twiggy/database';
import type {
  ApiResponse,
  NotificationDto,
  OrderLifecycleStatus,
  PaginatedResponse,
  UnreadNotificationsCountDto,
} from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import type { ApiRepositories, StoredUser } from '../../apps/api/src/repositories/contracts.js';
import type {
  NotificationRecord,
  NotificationRepository,
} from '../../apps/api/src/repositories/notification-contracts.js';
import { signAccessToken, type JwtConfig } from '../../apps/api/src/security/jwt.js';
import {
  NotificationService,
  buildOrderLifecycleNotification,
  createOrderLifecycleNotificationTx,
} from '../../apps/api/src/services/notification.service.js';

function createInMemoryNotificationRepository() {
  const rows = new Map<string, NotificationRecord>();
  const dedupeKeys = new Set<string>();

  const repo: NotificationRepository = {
    async listForUser(userId, options) {
      const filtered = [...rows.values()]
        .filter((r) => r.userId === userId && (!options.unreadOnly || r.readAt === null))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      const start = (options.page - 1) * options.limit;
      return Promise.resolve({
        items: filtered.slice(start, start + options.limit),
        total: filtered.length,
      });
    },
    async countUnreadForUser(userId) {
      return Promise.resolve(
        [...rows.values()].filter((r) => r.userId === userId && r.readAt === null).length,
      );
    },
    async markReadForUser(userId, notificationId, readAt) {
      const row = rows.get(notificationId);
      if (row?.userId !== userId) return Promise.resolve(null);
      if (row.readAt !== null) return Promise.resolve(row);
      const updated: NotificationRecord = { ...row, readAt };
      rows.set(notificationId, updated);
      return Promise.resolve(updated);
    },
    async markAllReadForUser(userId, readAt) {
      let count = 0;
      for (const [id, row] of rows.entries()) {
        if (row.userId === userId && row.readAt === null) {
          rows.set(id, { ...row, readAt });
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
    async deleteForUser(userId, notificationId) {
      const row = rows.get(notificationId);
      if (row?.userId !== userId) return Promise.resolve(false);
      rows.delete(notificationId);
      if (row.dedupeKey) dedupeKeys.delete(row.dedupeKey);
      return Promise.resolve(true);
    },
    async createIdempotent(input) {
      if (input.dedupeKey && dedupeKeys.has(input.dedupeKey)) {
        const existing = [...rows.values()].find((r) => r.dedupeKey === input.dedupeKey);
        return Promise.resolve(existing ?? null);
      }
      const record: NotificationRecord = {
        id: crypto.randomUUID(),
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        dedupeKey: input.dedupeKey ?? null,
        readAt: null,
        metadata: input.metadata ?? null,
        createdAt: new Date(Date.now() + rows.size),
      };
      rows.set(record.id, record);
      if (record.dedupeKey) dedupeKeys.add(record.dedupeKey);
      return Promise.resolve(record);
    },
  };

  // Minimal Prisma.TransactionClient stub exercising createMany({ skipDuplicates: true })
  const txStub = {
    notification: {
      createMany: async (args: {
        data: {
          id: string;
          userId: string;
          type: NotificationRecord['type'];
          title: string;
          message: string;
          dedupeKey: string | null;
          metadata: Record<string, unknown> | null;
        }[];
        skipDuplicates?: boolean;
      }) => {
        let count = 0;
        for (const item of args.data) {
          if (args.skipDuplicates && item.dedupeKey && dedupeKeys.has(item.dedupeKey)) {
            continue;
          }
          const rec: NotificationRecord = {
            id: item.id,
            userId: item.userId,
            type: item.type,
            title: item.title,
            message: item.message,
            dedupeKey: item.dedupeKey,
            readAt: null,
            metadata: item.metadata,
            createdAt: new Date(Date.now() + rows.size),
          };
          rows.set(rec.id, rec);
          if (rec.dedupeKey) dedupeKeys.add(rec.dedupeKey);
          count += 1;
        }
        return Promise.resolve({ count });
      },
    },
  } as unknown as Prisma.TransactionClient;

  return { repo, rows, txStub };
}

function createMinimalAuthRepos(): ApiRepositories {
  const users = new Map<string, StoredUser>([
    [
      'user-a',
      {
        id: 'user-a',
        email: 'a@twiggy.local',
        passwordHash: 'unused',
        role: 'CUSTOMER',
        isActive: true,
        createdAt: new Date(),
        lastLoginAt: null,
      },
    ],
    [
      'user-b',
      {
        id: 'user-b',
        email: 'b@twiggy.local',
        passwordHash: 'unused',
        role: 'CUSTOMER',
        isActive: true,
        createdAt: new Date(),
        lastLoginAt: null,
      },
    ],
  ]);
  return {
    auth: {
      findUserByEmail: () => Promise.resolve(null),
      findUserById: (id) => Promise.resolve(users.get(id) ?? null),
      createUserWithProfile: () => Promise.reject(new Error('not used')),
      updateLastLogin: () => Promise.resolve(),
      updatePasswordHash: () => Promise.resolve(),
      anonymizeAndDeactivateUser: () => Promise.resolve(),
      createRefreshToken: () => Promise.reject(new Error('not used')),
      findRefreshTokenByHash: () => Promise.resolve(null),
      revokeRefreshToken: () => Promise.resolve(),
      revokeAllUserRefreshTokens: () => Promise.resolve(),
    },
    users: {
      getProfileByUserId: () => Promise.resolve(null),
      updateProfileByUserId: () => Promise.resolve(null),
      replaceDietaryPreferences: () => Promise.resolve(null),
      replaceAllergies: () => Promise.resolve(null),
      listAddressesByUserId: () => Promise.resolve([]),
      findAddressByIdForUser: () => Promise.resolve(null),
      createAddressForUser: () => Promise.reject(new Error('not used')),
      updateAddressForUser: () => Promise.resolve(null),
      deleteAddressForUser: () => Promise.resolve(false),
    },
    preferences: {
      listDietaryPreferences: () => Promise.resolve([]),
      listAllergies: () => Promise.resolve([]),
      findDietaryPreferencesByCodes: () => Promise.resolve([]),
      findAllergiesByCodes: () => Promise.resolve([]),
    },
    audit: {
      record: () => Promise.resolve(),
      listRecent: () => Promise.resolve([]),
    },
  };
}

const JWT_CONFIG: JwtConfig = {
  accessSecret: 'test-access-secret-value-at-least-32-chars',
  refreshSecret: 'test-refresh-secret-value-at-least-32-chars',
  issuer: 'twiggy-test',
  audience: 'twiggy-test-api',
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
};

describe('Phase 8.9 — Notifications & Activity Center API', () => {
  let server: Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server?.close(() => {
          resolve();
        });
      });
      server = null;
    }
  });

  async function startServer() {
    const { repo, rows, txStub } = createInMemoryNotificationRepository();
    const service = new NotificationService(repo);
    const app = createApp(loadEnv(), {
      repositories: createMinimalAuthRepos(),
      jwtConfig: JWT_CONFIG,
      notificationService: service,
    });

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}/api/v1/notifications`;

    const tokenA = await signAccessToken(
      { id: 'user-a', email: 'a@twiggy.local', role: 'CUSTOMER' },
      JWT_CONFIG,
    );
    const tokenB = await signAccessToken(
      { id: 'user-b', email: 'b@twiggy.local', role: 'CUSTOMER' },
      JWT_CONFIG,
    );

    return { baseUrl, service, rows, txStub, tokenA, tokenB };
  }

  it('rejects unauthenticated requests with 401 and forbids client POST creation', async () => {
    const { baseUrl, tokenA } = await startServer();

    const unauthList = await fetch(baseUrl);
    expect(unauthList.status).toBe(401);

    const unauthCount = await fetch(`${baseUrl}/unread-count`);
    expect(unauthCount.status).toBe(401);

    const unauthReadAll = await fetch(`${baseUrl}/read-all`, { method: 'POST' });
    expect(unauthReadAll.status).toBe(401);

    // Clients must NOT be able to forge trusted order notifications.
    const forgeAttempt = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'ORDER_DELIVERED',
        title: 'Fake',
        message: 'Forged notification',
      }),
    });
    expect(forgeAttempt.status).toBe(404);
  });

  it('generates non-sensitive deduplicated notifications for every order lifecycle state', async () => {
    const { txStub, rows } = await startServer();
    const statuses: OrderLifecycleStatus[] = [
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED',
    ];
    const orderId = '11111111-1111-4111-8111-111111111111';

    for (const status of statuses) {
      const built = buildOrderLifecycleNotification({
        userId: 'user-a',
        orderId,
        orderNumber: 'TGX-20261226-000001',
        toStatus: status,
        restaurantName: 'Spice Garden',
      });
      expect(built).not.toBeNull();
      expect(built?.dedupeKey).toBe(`order:${orderId}:${status}`);
      expect(built?.metadata).toEqual({
        orderId,
        orderNumber: 'TGX-20261226-000001',
        status,
        restaurantName: 'Spice Garden',
      });

      // Invoke twice to verify duplicate prevention (skipDuplicates: true)
      await createOrderLifecycleNotificationTx(txStub, {
        userId: 'user-a',
        orderId,
        orderNumber: 'TGX-20261226-000001',
        toStatus: status,
        restaurantName: 'Spice Garden',
      });
      await createOrderLifecycleNotificationTx(txStub, {
        userId: 'user-a',
        orderId,
        orderNumber: 'TGX-20261226-000001',
        toStatus: status,
        restaurantName: 'Spice Garden',
      });
    }

    expect(rows.size).toBe(6);
    const types = [...rows.values()].map((r) => r.type);
    expect(types).toContain('ORDER_PLACED');
    expect(types).toContain('ORDER_CANCELLED');
    expect(types).toContain('ORDER_DELIVERED');
  });

  it('enforces user isolation, pagination, unread filtering, mark-read, mark-all-read, and delete', async () => {
    const { baseUrl, txStub, tokenA, tokenB } = await startServer();

    // Seed 3 notifications for user-a and 1 for user-b
    await createOrderLifecycleNotificationTx(txStub, {
      userId: 'user-a',
      orderId: '11111111-1111-4111-8111-111111111111',
      orderNumber: 'TGX-1',
      toStatus: 'PLACED',
      restaurantName: 'Curry House',
    });
    await createOrderLifecycleNotificationTx(txStub, {
      userId: 'user-a',
      orderId: '11111111-1111-4111-8111-111111111111',
      orderNumber: 'TGX-1',
      toStatus: 'ACCEPTED',
      restaurantName: 'Curry House',
    });
    await createOrderLifecycleNotificationTx(txStub, {
      userId: 'user-a',
      orderId: '11111111-1111-4111-8111-111111111111',
      orderNumber: 'TGX-1',
      toStatus: 'PREPARING',
      restaurantName: 'Curry House',
    });
    await createOrderLifecycleNotificationTx(txStub, {
      userId: 'user-b',
      orderId: '22222222-2222-4222-8222-222222222222',
      orderNumber: 'TGX-2',
      toStatus: 'PLACED',
      restaurantName: 'Dosa Corner',
    });

    // Unread counts are strictly user-scoped
    const countARes = await fetch(`${baseUrl}/unread-count`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const countA = (await countARes.json()) as ApiResponse<UnreadNotificationsCountDto>;
    expect(countARes.status).toBe(200);
    expect(countA.data?.unreadCount).toBe(3);

    const countBRes = await fetch(`${baseUrl}/unread-count`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const countB = (await countBRes.json()) as ApiResponse<UnreadNotificationsCountDto>;
    expect(countB.data?.unreadCount).toBe(1);

    // Pagination for user-a
    const page1Res = await fetch(`${baseUrl}?page=1&limit=2`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const page1 = (await page1Res.json()) as ApiResponse<PaginatedResponse<NotificationDto>>;
    expect(page1Res.status).toBe(200);
    expect(page1.data?.items).toHaveLength(2);
    expect(page1.data?.pagination).toMatchObject({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
      hasNextPage: true,
      hasPrevPage: false,
    });

    const firstId = page1.data?.items[0]?.id ?? '';
    expect(firstId).not.toBe('');

    // User B cannot mark read or delete User A's notification
    const crossRead = await fetch(`${baseUrl}/${firstId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(crossRead.status).toBe(404);

    const crossDelete = await fetch(`${baseUrl}/${firstId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(crossDelete.status).toBe(404);

    // Invalid UUID returns 400
    const badId = await fetch(`${baseUrl}/not-a-uuid/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(badId.status).toBe(400);

    // Mark one read for user-a (and repeat idempotently)
    const read1Res = await fetch(`${baseUrl}/${firstId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const read1 = (await read1Res.json()) as ApiResponse<NotificationDto>;
    expect(read1Res.status).toBe(200);
    expect(read1.data?.readAt).not.toBeNull();

    const readAgainRes = await fetch(`${baseUrl}/${firstId}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const readAgain = (await readAgainRes.json()) as ApiResponse<NotificationDto>;
    expect(readAgain.data?.readAt).toBe(read1.data?.readAt);

    // Unread filter now returns 2 items
    const unreadRes = await fetch(`${baseUrl}?unreadOnly=true`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const unreadList = (await unreadRes.json()) as ApiResponse<PaginatedResponse<NotificationDto>>;
    expect(unreadList.data?.items).toHaveLength(2);

    // Mark all read clears only user-a's notifications
    const readAllRes = await fetch(`${baseUrl}/read-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const readAll = (await readAllRes.json()) as ApiResponse<{ updatedCount: number }>;
    expect(readAllRes.status).toBe(200);
    expect(readAll.data?.updatedCount).toBe(2);

    // User B still has 1 unread
    const countBAfter = (await (
      await fetch(`${baseUrl}/unread-count`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    ).json()) as ApiResponse<UnreadNotificationsCountDto>;
    expect(countBAfter.data?.unreadCount).toBe(1);

    // Delete removes user-a's notification
    const deleteRes = await fetch(`${baseUrl}/${firstId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    expect(deleteRes.status).toBe(200);

    const remainingRes = await fetch(`${baseUrl}?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const remaining = (await remainingRes.json()) as ApiResponse<
      PaginatedResponse<NotificationDto>
    >;
    expect(remaining.data?.pagination.total).toBe(2);
  });
});
