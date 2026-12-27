import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AddressDto,
  AllergySeverity,
  AuditLogDto,
  PreferenceOptionDto,
  UserProfileDto,
} from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createEvalTokenRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import type { CommerceRepository } from '../../apps/api/src/repositories/commerce-contracts.js';
import type {
  ApiRepositories,
  AuditLogInput,
  StoredRefreshToken,
  StoredUser,
} from '../../apps/api/src/repositories/contracts.js';
import type { CartService } from '../../apps/api/src/services/cart.service.js';
import type { CheckoutOrderService } from '../../apps/api/src/services/checkout-order.service.js';

const DIET_CATALOG: PreferenceOptionDto[] = [
  { id: 'diet-veg', code: 'veg', label: 'Vegetarian', description: null },
  { id: 'diet-jain', code: 'jain', label: 'Jain', description: null },
  { id: 'diet-egg', code: 'egg', label: 'Eggetarian', description: null },
  { id: 'diet-nonveg', code: 'nonveg', label: 'Non-Vegetarian', description: null },
  { id: 'diet-vegan', code: 'vegan', label: 'Vegan', description: null },
];

const ALLERGY_CATALOG: PreferenceOptionDto[] = [
  { id: 'alg-peanut', code: 'peanut', label: 'Peanut', description: null },
  { id: 'alg-dairy', code: 'dairy', label: 'Dairy', description: null },
  { id: 'alg-shellfish', code: 'shellfish', label: 'Shellfish', description: null },
  { id: 'alg-gluten', code: 'gluten', label: 'Gluten', description: null },
  { id: 'alg-soy', code: 'soy', label: 'Soy', description: null },
  { id: 'alg-egg', code: 'egg', label: 'Egg', description: null },
  { id: 'alg-tree-nut', code: 'tree_nut', label: 'Tree Nut', description: null },
];

function createInMemoryRepos() {
  const users = new Map<string, StoredUser>();
  const profiles = new Map<string, UserProfileDto>();
  const refreshTokens = new Map<string, StoredRefreshToken>();
  const audits: AuditLogInput[] = [];

  const repositories: ApiRepositories = {
    auth: {
      findUserByEmail: (email) =>
        Promise.resolve([...users.values()].find((u) => u.email === email) ?? null),
      findUserById: (id) => Promise.resolve(users.get(id) ?? null),
      createUserWithProfile: (input) => {
        const id = crypto.randomUUID();
        const now = new Date();
        const user: StoredUser = {
          id,
          email: input.email,
          passwordHash: input.passwordHash,
          role: input.role,
          isActive: true,
          createdAt: now,
          lastLoginAt: null,
        };
        users.set(id, user);
        profiles.set(id, {
          id: crypto.randomUUID(),
          userId: id,
          fullName: input.fullName,
          phone: null,
          preferredCity: null,
          cuisinePreferences: [],
          spicePreference: null,
          budgetMin: null,
          budgetMax: null,
          defaultAddressId: null,
          dietaryPreferences: [],
          allergies: [],
          addresses: [],
          updatedAt: now.toISOString(),
        });
        return Promise.resolve(user);
      },
      updateLastLogin: () => Promise.resolve(),
      updatePasswordHash: () => Promise.resolve(),
      anonymizeAndDeactivateUser: () => Promise.resolve(),
      createRefreshToken: (input) => {
        const rec: StoredRefreshToken = {
          id: crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          revokedAt: null,
          replacedById: null,
        };
        refreshTokens.set(rec.id, rec);
        return Promise.resolve(rec);
      },
      findRefreshTokenByHash: (hash) =>
        Promise.resolve([...refreshTokens.values()].find((r) => r.tokenHash === hash) ?? null),
      revokeRefreshToken: () => Promise.resolve(),
      revokeAllUserRefreshTokens: () => Promise.resolve(),
    },
    preferences: {
      listDietaryPreferences: () => Promise.resolve(DIET_CATALOG),
      listAllergies: () => Promise.resolve(ALLERGY_CATALOG),
      findDietaryPreferencesByCodes: (codes) =>
        Promise.resolve(DIET_CATALOG.filter((d) => codes.includes(d.code))),
      findAllergiesByCodes: (codes) =>
        Promise.resolve(ALLERGY_CATALOG.filter((a) => codes.includes(a.code))),
    },
    users: {
      getProfileByUserId: (userId) => Promise.resolve(profiles.get(userId) ?? null),
      updateProfileByUserId: (userId, input) => {
        const p = profiles.get(userId);
        if (!p) return Promise.resolve(null);
        const next: UserProfileDto = {
          ...p,
          ...(input.preferredCity !== undefined ? { preferredCity: input.preferredCity } : {}),
          ...(input.budgetMax !== undefined ? { budgetMax: input.budgetMax } : {}),
          updatedAt: new Date().toISOString(),
        };
        profiles.set(userId, next);
        return Promise.resolve(next);
      },
      replaceDietaryPreferences: (userId, prefIds) => {
        const p = profiles.get(userId);
        if (!p) return Promise.resolve(null);
        const next: UserProfileDto = {
          ...p,
          dietaryPreferences: DIET_CATALOG.filter((d) => prefIds.includes(d.id)),
          updatedAt: new Date().toISOString(),
        };
        profiles.set(userId, next);
        return Promise.resolve(next);
      },
      replaceAllergies: (userId, items: { allergyId: string; severity: AllergySeverity }[]) => {
        const p = profiles.get(userId);
        if (!p) return Promise.resolve(null);
        const next: UserProfileDto = {
          ...p,
          allergies: items.map((item) => {
            const alg = ALLERGY_CATALOG.find((a) => a.id === item.allergyId);
            return {
              code: alg?.code ?? item.allergyId,
              label: alg?.label ?? item.allergyId,
              severity: item.severity,
            };
          }),
          updatedAt: new Date().toISOString(),
        };
        profiles.set(userId, next);
        return Promise.resolve(next);
      },
      listAddressesByUserId: () => Promise.resolve([]),
      findAddressByIdForUser: () => Promise.resolve(null),
      createAddressForUser: (): Promise<AddressDto> => Promise.reject(new Error('unused')),
      updateAddressForUser: () => Promise.resolve(null),
      deleteAddressForUser: () => Promise.resolve(false),
    },
    audit: {
      record: (entry) => {
        audits.push(entry);
        return Promise.resolve();
      },
      listRecent: (): Promise<AuditLogDto[]> => Promise.resolve([]),
    },
  };

  return { repositories, users, profiles, refreshTokens, audits };
}

describe('POST /api/eval/token contract & security', () => {
  const store = createInMemoryRepos();
  let server: Server;
  let baseUrl = '';

  const testEnv = loadEnv({
    NODE_ENV: 'test',
    API_HOST: '127.0.0.1',
    API_PORT: '4000',
    CORS_ORIGIN: 'http://localhost:5173',
  });

  const jwtConfig = {
    accessSecret: crypto.randomBytes(32).toString('hex'),
    refreshSecret: crypto.randomBytes(32).toString('hex'),
    issuer: 'twiggy-genie-x',
    audience: 'twiggy-genie-x-api',
    accessExpiresIn: '15m',
    refreshExpiresIn: '7d',
  };

  const emptyCommerceRepo: CommerceRepository = {
    listRestaurants: () =>
      Promise.resolve({
        items: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      }),
    getRestaurantById: () => Promise.resolve(null),
    getRestaurantHours: () => Promise.resolve(null),
    listDishes: () =>
      Promise.resolve({
        items: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      }),
    getDishById: () => Promise.resolve(null),
    getDishAvailabilityContext: () => Promise.resolve(null),
    listCategories: () => Promise.resolve([]),
  };

  let mcpCleanup: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    const app = createApp(testEnv, {
      repositories: store.repositories,
      commerceRepository: emptyCommerceRepo,
      cartService: {} as unknown as CartService,
      checkoutOrderService: {} as unknown as CheckoutOrderService,
      jwtConfig,
      evalRateLimiter: createEvalTokenRateLimiter(30, 60_000),
      onRegisterMcpCleanup: (fn) => {
        mcpCleanup = fn;
      },
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await mcpCleanup?.();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  });

  it('creates isolated CUSTOMER eval accounts for all 4 diets without minting refresh tokens', async () => {
    const cases = [
      {
        diet: 'veg',
        expectedCatalog: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
        budget: 500,
      },
      { diet: 'jain', expectedCatalog: 'jain', allergens: ['dairy'], city: 'Mumbai', budget: 400 },
      {
        diet: 'eggetarian',
        expectedCatalog: 'egg',
        allergens: ['shellfish'],
        city: 'Chennai',
        budget: 650,
      },
      { diet: 'nonveg', expectedCatalog: 'nonveg', allergens: [], city: 'Delhi', budget: 800 },
    ];

    const seenUserIds = new Set<string>();
    for (const c of cases) {
      const res = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          diet: c.diet,
          allergens: c.allergens,
          city: c.city,
          budget: c.budget,
        }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toBeNull();
      const body = (await res.json()) as Record<string, unknown>;
      expect(Object.keys(body)).toEqual(['token']);
      expect(typeof body.token).toBe('string');

      const token = body.token as string;
      const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(meRes.status).toBe(200);
      const me = (await meRes.json()) as { data: { id: string; email: string; role: string } };
      expect(me.data.role).toBe('CUSTOMER');
      expect(me.data.email).toMatch(/^eval\+[0-9a-f-]+@eval\.twiggy\.local$/);
      expect(seenUserIds.has(me.data.id)).toBe(false);
      seenUserIds.add(me.data.id);

      const profRes = await fetch(`${baseUrl}/api/v1/users/me/profile`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(profRes.status).toBe(200);
      const prof = (await profRes.json()) as { data: UserProfileDto };
      expect(prof.data.preferredCity).toBe(c.city);
      expect(prof.data.budgetMax).toBe(c.budget);
      expect(prof.data.dietaryPreferences.map((d) => d.code)).toEqual([c.expectedCatalog]);
      expect(prof.data.allergies.map((a) => a.code)).toEqual(c.allergens);
      if (c.allergens.length > 0) {
        expect(prof.data.allergies[0]?.severity).toBe('SEVERE');
      }

      // Blocked from ADMIN-only endpoints
      const adminRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(adminRes.status).toBe(403);

      // Token accepted directly by POST /mcp and reflects submitted profile
      const initRes = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'eval-token-test', version: '1.0' },
          },
        }),
      });
      expect(initRes.status).toBe(200);
      const sessionId = initRes.headers.get('mcp-session-id') ?? '';
      expect(sessionId.length).toBeGreaterThan(0);

      const mcpProfRes = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'mcp-session-id': sessionId,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_profile', arguments: {} },
        }),
      });
      expect(mcpProfRes.status).toBe(200);
      const mcpText = await mcpProfRes.text();
      const mcpDataLine = mcpText.split(/\r?\n/).find((l) => l.startsWith('data: '));
      const mcpJson = (mcpDataLine ? JSON.parse(mcpDataLine.slice(6)) : JSON.parse(mcpText)) as {
        result?: { isError?: boolean; structuredContent?: { profile?: UserProfileDto } };
      };
      expect(mcpJson.result?.isError).toBeFalsy();
      expect(mcpJson.result?.structuredContent?.profile?.preferredCity).toBe(c.city);
      expect(mcpJson.result?.structuredContent?.profile?.budgetMax).toBe(c.budget);
      expect(
        mcpJson.result?.structuredContent?.profile?.dietaryPreferences.map((d) => d.code),
      ).toEqual([c.expectedCatalog]);
      await fetch(`${baseUrl}/mcp`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'mcp-session-id': sessionId },
      });
    }

    // Zero refresh tokens minted across all eval requests
    expect(store.refreshTokens.size).toBe(0);
    expect(store.audits.filter((a) => a.action === 'EVAL_TOKEN_ISSUED')).toHaveLength(4);
  });

  it('rejects invalid diets, malformed allergens, invalid cities, invalid budgets, and extra fields without creating users', async () => {
    const beforeCount = store.users.size;
    const badPayloads = [
      { diet: 'vegan', allergens: [], city: 'Bengaluru', budget: 500 },
      { diet: 'keto', allergens: [], city: 'Bengaluru', budget: 500 },
      { diet: 'veg', allergens: 'peanut', city: 'Bengaluru', budget: 500 },
      { diet: 'veg', allergens: ['unknown_allergy'], city: 'Bengaluru', budget: 500 },
      { diet: 'veg', allergens: ['bad!code'], city: 'Bengaluru', budget: 500 },
      { diet: 'veg', allergens: [], city: '', budget: 500 },
      { diet: 'veg', allergens: [], city: '12345', budget: 500 },
      { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 0 },
      { diet: 'veg', allergens: [], city: 'Bengaluru', budget: -100 },
      { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 250.5 },
      { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500, role: 'ADMIN' },
    ];

    for (const payload of badPayloads) {
      const res = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }

    expect(store.users.size).toBe(beforeCount);
  });

  it('enforces a dedicated rate limit on POST /api/eval/token', async () => {
    const rlApp = createApp(testEnv, {
      repositories: store.repositories,
      jwtConfig,
      evalRateLimiter: createEvalTokenRateLimiter(2, 60_000),
    });
    const rlServer = await new Promise<Server>((resolve) => {
      const s = rlApp.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    try {
      const addr = rlServer.address() as AddressInfo;
      const url = `http://127.0.0.1:${addr.port}/api/eval/token`;
      const payload = JSON.stringify({
        diet: 'veg',
        allergens: ['peanut'],
        city: 'Bengaluru',
        budget: 450,
      });
      const r1 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      const r2 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      const r3 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
    } finally {
      await new Promise<void>((resolve) => {
        rlServer.close(() => {
          resolve();
        });
      });
    }
  });
});
