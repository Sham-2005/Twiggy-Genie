import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { describe, expect, it } from 'vitest';
import { PrismaClient } from '@twiggy/database';
import type { AddressDto, ApiResponse, AuthResponse, PreferenceOptionDto } from '@twiggy/shared';
import { buildJwtConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { signAccessToken } from '../../apps/api/src/security/jwt.js';

const hasLiveDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDatabase)('Live Supabase PostgreSQL integration', () => {
  it('verifies connectivity, seeded counts, restaurant-dish relationships, and duplicate prevention', async () => {
    const prisma = new PrismaClient();
    try {
      await prisma.$queryRaw`SELECT 1`;

      const [
        foodCategories,
        dietaryPreferences,
        allergies,
        restaurants,
        restaurantHours,
        dishes,
        dishAllergens,
      ] = await Promise.all([
        prisma.foodCategory.count(),
        prisma.dietaryPreference.count(),
        prisma.allergy.count(),
        prisma.restaurant.count(),
        prisma.restaurantHour.count(),
        prisma.dish.count(),
        prisma.dishAllergen.count(),
      ]);

      expect({
        foodCategories,
        dietaryPreferences,
        allergies,
        restaurants,
        restaurantHours,
        dishes,
        dishAllergens,
      }).toEqual({
        foodCategories: 8,
        dietaryPreferences: 5,
        allergies: 7,
        restaurants: 120,
        restaurantHours: 840,
        dishes: 3000,
        dishAllergens: 3133,
      });

      const [r001, r120, d0001, d3000, r001DishCount] = await Promise.all([
        prisma.restaurant.findUnique({ where: { id: 'R001' } }),
        prisma.restaurant.findUnique({ where: { id: 'R120' } }),
        prisma.dish.findUnique({ where: { id: 'D0001' } }),
        prisma.dish.findUnique({ where: { id: 'D3000' } }),
        prisma.dish.count({ where: { restaurantId: 'R001' } }),
      ]);
      expect(r001?.id).toBe('R001');
      expect(r120?.id).toBe('R120');
      expect(d0001?.id).toBe('D0001');
      expect(d0001?.restaurantId).toBe('R001');
      expect(d3000?.id).toBe('D3000');
      expect(r001DishCount).toBe(25);

      // Re-inserting an existing dish with skipDuplicates must insert 0 rows.
      if (d0001) {
        const dup = await prisma.dish.createMany({
          data: [
            {
              id: d0001.id,
              restaurantId: d0001.restaurantId,
              categoryId: d0001.categoryId,
              name: d0001.name,
              vegType: d0001.vegType,
              jainFriendly: d0001.jainFriendly,
              spiceLevel: d0001.spiceLevel,
              price: d0001.price,
              prepMinutes: d0001.prepMinutes,
              rating: d0001.rating,
              isAvailable: d0001.isAvailable,
            },
          ],
          skipDuplicates: true,
        });
        expect(dup.count).toBe(0);
      }

      // Every dish must reference a valid restaurant (referential integrity check).
      const orphanRows = await prisma.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*)::bigint AS count
        FROM dishes d
        LEFT JOIN restaurants r ON r.id = d.restaurant_id
        WHERE r.id IS NULL
      `;
      expect(Number(orphanRows[0]?.count ?? -1)).toBe(0);
    } finally {
      await prisma.$disconnect();
    }
  }, 30_000);

  it('runs end-to-end auth, JWT, refresh rotation, logout, RBAC, and cross-user isolation against Supabase', async () => {
    const prisma = new PrismaClient();
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
    });
    const jwtConfig = buildJwtConfig(env);
    const app = createApp(env, {
      repositories: createPrismaRepositories(prisma),
      jwtConfig,
    });

    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });

    const tag = crypto.randomBytes(6).toString('hex');
    const emailA = `phase2-test-a-${tag}@twiggy.local`;
    const emailB = `phase2-test-b-${tag}@twiggy.local`;
    const password = `T!estPass#${tag}`;

    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}/api/v1`;

      // Public reference options from real DB
      const optRes = await fetch(`${base}/preferences/options`);
      expect(optRes.status).toBe(200);
      const optBody = (await optRes.json()) as ApiResponse<{
        dietaryPreferences: PreferenceOptionDto[];
        allergies: PreferenceOptionDto[];
      }>;
      expect(optBody.data?.dietaryPreferences).toHaveLength(5);
      expect(optBody.data?.allergies).toHaveLength(7);

      // Register A & B
      const regARes = await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailA, password, fullName: 'Live Test A' }),
      });
      expect(regARes.status).toBe(201);
      const regA = (await regARes.json()) as ApiResponse<AuthResponse>;

      // Duplicate email registration -> 409
      const dupReg = await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailA, password, fullName: 'Dup A' }),
      });
      expect(dupReg.status).toBe(409);

      // Confirm password is stored as bcrypt hash, never plaintext
      const storedA = await prisma.user.findUnique({ where: { email: emailA } });
      expect(storedA?.passwordHash).not.toBe(password);
      expect(/^\$2[aby]\$12\$/.test(storedA?.passwordHash ?? '')).toBe(true);

      // Invalid password -> 401
      const badLogin = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailA, password: 'WrongPassword!' }),
      });
      expect(badLogin.status).toBe(401);

      // Valid login -> 200
      const loginRes = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailA, password }),
      });
      expect(loginRes.status).toBe(200);
      const loginBody = (await loginRes.json()) as ApiResponse<AuthResponse>;
      const tokenA = loginBody.data?.tokens.accessToken ?? '';
      const refreshA1 = loginBody.data?.tokens.refreshToken ?? '';

      // Unauthorized, invalid JWT, and expired JWT -> 401
      expect((await fetch(`${base}/auth/me`)).status).toBe(401);
      expect(
        (
          await fetch(`${base}/auth/me`, {
            headers: { Authorization: 'Bearer not-a-valid-jwt' },
          })
        ).status,
      ).toBe(401);
      if (storedA) {
        const expired = await signAccessToken(
          { id: storedA.id, email: storedA.email, role: storedA.role },
          { ...jwtConfig, accessExpiresIn: '0s' },
        );
        expect(
          (
            await fetch(`${base}/auth/me`, {
              headers: { Authorization: `Bearer ${expired}` },
            })
          ).status,
        ).toBe(401);
      }

      // RBAC: CUSTOMER denied on admin route -> 403
      expect(
        (
          await fetch(`${base}/admin/audit-logs`, {
            headers: { Authorization: `Bearer ${tokenA}` },
          })
        ).status,
      ).toBe(403);

      // Refresh rotation
      const refreshRes = await fetch(`${base}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refreshA1 }),
      });
      expect(refreshRes.status).toBe(200);
      const refreshBody = (await refreshRes.json()) as ApiResponse<AuthResponse>;
      const refreshA2 = refreshBody.data?.tokens.refreshToken ?? '';
      expect(refreshA2).not.toBe(refreshA1);

      // Logout revokes refreshA2
      const logoutRes = await fetch(`${base}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refreshA2 }),
      });
      expect(logoutRes.status).toBe(200);
      expect(
        (
          await fetch(`${base}/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: refreshA2 }),
          })
        ).status,
      ).toBe(401);

      // Register B & test cross-user isolation
      const regB = (await (
        await fetch(`${base}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailB, password, fullName: 'Live Test B' }),
        })
      ).json()) as ApiResponse<AuthResponse>;
      const tokenB = regB.data?.tokens.accessToken ?? '';
      expect(regA.data?.tokens.accessToken.length ?? 0).toBeGreaterThan(0);

      // User A creates address in Supabase
      const addrRes = await fetch(`${base}/users/me/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          label: 'Home',
          line1: '1 Test Street',
          city: 'Bengaluru',
          isDefault: true,
        }),
      });
      expect(addrRes.status).toBe(201);
      const addrA = ((await addrRes.json()) as ApiResponse<AddressDto>).data;

      // User B MUST receive 404 when reading or deleting User A's address
      expect(
        (
          await fetch(`${base}/users/me/addresses/${addrA?.id}`, {
            headers: { Authorization: `Bearer ${tokenB}` },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(`${base}/users/me/addresses/${addrA?.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${tokenB}` },
          })
        ).status,
      ).toBe(404);

      // Preferences persisted for A
      const dietRes = await fetch(`${base}/users/me/dietary-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ codes: ['veg', 'jain'] }),
      });
      expect(dietRes.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      // Clean up temporary test users (cascades profiles, addresses, tokens).
      await prisma.user.deleteMany({
        where: { email: { in: [emailA, emailB] } },
      });
      await prisma.$disconnect();
    }
  }, 60_000);
});
