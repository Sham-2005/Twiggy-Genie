import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AddressDto,
  AllergySeverity,
  ApiResponse,
  AuditLogDto,
  AuthResponse,
  PreferenceOptionDto,
  UserProfileDto,
  UserRole,
} from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import type {
  ApiRepositories,
  AuditLogInput,
  CreateAddressInput,
  StoredRefreshToken,
  StoredUser,
  UpdateAddressInput,
  UpdateProfileInput,
} from '../../apps/api/src/repositories/contracts.js';
import type { JwtConfig } from '../../apps/api/src/security/jwt.js';
import { hashPassword } from '../../apps/api/src/security/password.js';

interface TestHarness {
  baseUrl: string;
  server: Server;
  auditLogs: AuditLogDto[];
  seedAdmin(email: string, password: string): Promise<void>;
}

function createInMemoryRepositories(): {
  repos: ApiRepositories;
  auditLogs: AuditLogDto[];
  seedUser: (email: string, password: string, role: UserRole) => Promise<void>;
} {
  const usersById = new Map<string, StoredUser>();
  const usersByEmail = new Map<string, StoredUser>();
  const profilesByUserId = new Map<
    string,
    {
      id: string;
      userId: string;
      fullName: string;
      phone: string | null;
      preferredCity: string | null;
      cuisinePreferences: string[];
      spicePreference: number | null;
      budgetMin: number | null;
      budgetMax: number | null;
      defaultAddressId: string | null;
      dietaryIds: string[];
      allergies: { allergyId: string; severity: AllergySeverity }[];
      updatedAt: Date;
    }
  >();
  const addressesById = new Map<string, AddressDto & { userId: string }>();
  const refreshTokensByHash = new Map<string, StoredRefreshToken>();
  const auditLogs: AuditLogDto[] = [];

  const dietaryCatalog: PreferenceOptionDto[] = [
    { id: 'diet-veg', code: 'veg', label: 'Vegetarian', description: null },
    { id: 'diet-jain', code: 'jain', label: 'Jain', description: null },
    { id: 'diet-nonveg', code: 'nonveg', label: 'Non-Vegetarian', description: null },
  ];
  const allergyCatalog: PreferenceOptionDto[] = [
    { id: 'alg-peanut', code: 'peanut', label: 'Peanut', description: null },
    { id: 'alg-dairy', code: 'dairy', label: 'Dairy', description: null },
  ];

  const buildProfileDto = (userId: string): UserProfileDto | null => {
    const p = profilesByUserId.get(userId);
    if (!p) return null;
    const addresses = [...addressesById.values()]
      .filter((a) => a.userId === userId)
      .map(({ userId: _owner, ...rest }) => rest);

    return {
      id: p.id,
      userId: p.userId,
      fullName: p.fullName,
      phone: p.phone,
      preferredCity: p.preferredCity,
      cuisinePreferences: p.cuisinePreferences,
      spicePreference: p.spicePreference,
      budgetMin: p.budgetMin,
      budgetMax: p.budgetMax,
      defaultAddressId: p.defaultAddressId,
      dietaryPreferences: p.dietaryIds
        .map((id) => dietaryCatalog.find((d) => d.id === id))
        .filter((x): x is PreferenceOptionDto => Boolean(x)),
      allergies: p.allergies
        .map((entry) => {
          const opt = allergyCatalog.find((a) => a.id === entry.allergyId);
          return opt ? { code: opt.code, label: opt.label, severity: entry.severity } : null;
        })
        .filter((x): x is { code: string; label: string; severity: AllergySeverity } => Boolean(x)),
      addresses,
      updatedAt: p.updatedAt.toISOString(),
    };
  };

  const repos: ApiRepositories = {
    auth: {
      findUserByEmail: (email) => Promise.resolve(usersByEmail.get(email) ?? null),
      findUserById: (id) => Promise.resolve(usersById.get(id) ?? null),
      createUserWithProfile: (input) => {
        const user: StoredUser = {
          id: crypto.randomUUID(),
          email: input.email,
          passwordHash: input.passwordHash,
          role: input.role,
          isActive: true,
          createdAt: new Date(),
          lastLoginAt: null,
        };
        usersById.set(user.id, user);
        usersByEmail.set(user.email, user);
        profilesByUserId.set(user.id, {
          id: crypto.randomUUID(),
          userId: user.id,
          fullName: input.fullName,
          phone: null,
          preferredCity: null,
          cuisinePreferences: [],
          spicePreference: null,
          budgetMin: null,
          budgetMax: null,
          defaultAddressId: null,
          dietaryIds: [],
          allergies: [],
          updatedAt: new Date(),
        });
        return Promise.resolve(user);
      },
      updateLastLogin: (userId, at) => {
        const u = usersById.get(userId);
        if (u) u.lastLoginAt = at;
        return Promise.resolve();
      },
      updatePasswordHash: (userId, passwordHash) => {
        const u = usersById.get(userId);
        if (u) u.passwordHash = passwordHash;
        return Promise.resolve();
      },
      anonymizeAndDeactivateUser: (userId, input) => {
        const u = usersById.get(userId);
        if (u) {
          usersByEmail.delete(u.email);
          u.isActive = false;
          u.email = input.anonymizedEmail;
          u.passwordHash = input.scrambledPasswordHash;
          usersByEmail.set(u.email, u);
        }
        return Promise.resolve();
      },
      createRefreshToken: (input) => {
        const rec: StoredRefreshToken = {
          id: crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          revokedAt: null,
          replacedById: null,
        };
        refreshTokensByHash.set(rec.tokenHash, rec);
        return Promise.resolve(rec);
      },
      findRefreshTokenByHash: (hash) => Promise.resolve(refreshTokensByHash.get(hash) ?? null),
      revokeRefreshToken: (id, revokedAt, replacedById) => {
        for (const t of refreshTokensByHash.values()) {
          if (t.id === id) {
            t.revokedAt = revokedAt;
            if (replacedById) t.replacedById = replacedById;
          }
        }
        return Promise.resolve();
      },
      revokeAllUserRefreshTokens: (userId, revokedAt) => {
        for (const t of refreshTokensByHash.values()) {
          if (t.userId === userId && !t.revokedAt) t.revokedAt = revokedAt;
        }
        return Promise.resolve();
      },
    },
    preferences: {
      listDietaryPreferences: () => Promise.resolve(dietaryCatalog),
      listAllergies: () => Promise.resolve(allergyCatalog),
      findDietaryPreferencesByCodes: (codes) =>
        Promise.resolve(dietaryCatalog.filter((d) => codes.includes(d.code))),
      findAllergiesByCodes: (codes) =>
        Promise.resolve(allergyCatalog.filter((a) => codes.includes(a.code))),
    },
    users: {
      getProfileByUserId: (userId) => Promise.resolve(buildProfileDto(userId)),
      updateProfileByUserId: (userId, input: UpdateProfileInput) => {
        const p = profilesByUserId.get(userId);
        if (!p) return Promise.resolve(null);
        if (input.fullName !== undefined) p.fullName = input.fullName;
        if (input.phone !== undefined) p.phone = input.phone;
        if (input.preferredCity !== undefined) p.preferredCity = input.preferredCity;
        if (input.cuisinePreferences !== undefined) p.cuisinePreferences = input.cuisinePreferences;
        if (input.spicePreference !== undefined) p.spicePreference = input.spicePreference;
        if (input.budgetMin !== undefined) p.budgetMin = input.budgetMin;
        if (input.budgetMax !== undefined) p.budgetMax = input.budgetMax;
        if (input.defaultAddressId !== undefined) p.defaultAddressId = input.defaultAddressId;
        p.updatedAt = new Date();
        return Promise.resolve(buildProfileDto(userId));
      },
      replaceDietaryPreferences: (userId, ids) => {
        const p = profilesByUserId.get(userId);
        if (!p) return Promise.resolve(null);
        p.dietaryIds = ids;
        p.updatedAt = new Date();
        return Promise.resolve(buildProfileDto(userId));
      },
      replaceAllergies: (userId, entries) => {
        const p = profilesByUserId.get(userId);
        if (!p) return Promise.resolve(null);
        p.allergies = entries;
        p.updatedAt = new Date();
        return Promise.resolve(buildProfileDto(userId));
      },
      listAddressesByUserId: (userId) =>
        Promise.resolve(
          [...addressesById.values()]
            .filter((a) => a.userId === userId)
            .map(({ userId: _owner, ...rest }) => rest),
        ),
      findAddressByIdForUser: (userId, addressId) => {
        const found = addressesById.get(addressId);
        if (found?.userId !== userId) return Promise.resolve(null);
        const { userId: _owner, ...rest } = found;
        return Promise.resolve(rest);
      },
      createAddressForUser: (userId, input: CreateAddressInput) => {
        if (input.isDefault) {
          for (const addr of addressesById.values()) {
            if (addr.userId === userId) addr.isDefault = false;
          }
        }
        const now = new Date().toISOString();
        const created: AddressDto & { userId: string } = {
          id: crypto.randomUUID(),
          userId,
          label: input.label,
          line1: input.line1,
          line2: input.line2 ?? null,
          landmark: input.landmark ?? null,
          city: input.city,
          state: input.state ?? null,
          postalCode: input.postalCode ?? null,
          country: input.country ?? 'IN',
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          isDefault: input.isDefault ?? false,
          createdAt: now,
          updatedAt: now,
        };
        addressesById.set(created.id, created);
        const profile = profilesByUserId.get(userId);
        if (created.isDefault && profile) profile.defaultAddressId = created.id;
        const { userId: _owner, ...dto } = created;
        return Promise.resolve(dto);
      },
      updateAddressForUser: (userId, addressId, input: UpdateAddressInput) => {
        const existing = addressesById.get(addressId);
        if (existing?.userId !== userId) return Promise.resolve(null);
        if (input.isDefault) {
          for (const addr of addressesById.values()) {
            if (addr.userId === userId && addr.id !== addressId) addr.isDefault = false;
          }
        }
        if (input.label !== undefined) existing.label = input.label;
        if (input.line1 !== undefined) existing.line1 = input.line1;
        if (input.city !== undefined) existing.city = input.city;
        if (input.isDefault !== undefined) existing.isDefault = input.isDefault;
        existing.updatedAt = new Date().toISOString();
        const profile = profilesByUserId.get(userId);
        if (input.isDefault && profile) profile.defaultAddressId = existing.id;
        const { userId: _owner, ...dto } = existing;
        return Promise.resolve(dto);
      },
      deleteAddressForUser: (userId, addressId) => {
        const existing = addressesById.get(addressId);
        if (existing?.userId !== userId) return Promise.resolve(false);
        addressesById.delete(addressId);
        const profile = profilesByUserId.get(userId);
        if (profile?.defaultAddressId === addressId) profile.defaultAddressId = null;
        return Promise.resolve(true);
      },
    },
    audit: {
      record: (entry: AuditLogInput) => {
        auditLogs.unshift({
          id: crypto.randomUUID(),
          actorUserId: entry.actorUserId,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          createdAt: new Date().toISOString(),
          metadata: entry.metadata ?? null,
        });
        return Promise.resolve();
      },
      listRecent: (limit) => Promise.resolve(auditLogs.slice(0, limit)),
    },
  };

  return {
    repos,
    auditLogs,
    seedUser: async (email, password, role) => {
      const passwordHash = await hashPassword(password);
      await repos.auth.createUserWithProfile({
        email,
        passwordHash,
        fullName: 'Seeded Admin',
        role,
      });
    },
  };
}

let activeServer: Server | undefined;

async function startHarness(): Promise<TestHarness> {
  const env = loadEnv({
    NODE_ENV: 'test',
    API_HOST: '127.0.0.1',
    API_PORT: '4000',
    CORS_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'error',
  });
  const jwtConfig: JwtConfig = {
    accessSecret: crypto.randomBytes(32).toString('hex'),
    refreshSecret: crypto.randomBytes(32).toString('hex'),
    issuer: 'twiggy-test',
    audience: 'twiggy-api-test',
    accessExpiresIn: '15m',
    refreshExpiresIn: '7d',
  };
  const { repos, auditLogs, seedUser } = createInMemoryRepositories();
  const app = createApp(env, { repositories: repos, jwtConfig });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => {
      resolve(s);
    });
  });
  activeServer = server;
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/api/v1`,
    server,
    auditLogs,
    seedAdmin: (email, password) => seedUser(email, password, 'ADMIN'),
  };
}

afterEach(async () => {
  if (activeServer) {
    const s = activeServer;
    activeServer = undefined;
    await new Promise<void>((resolve, reject) => {
      s.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
});

describe('Phase 2 Auth, RBAC, Preferences & Data Isolation', () => {
  it('supports registration, login, refresh rotation, reuse detection, and logout', async () => {
    const { baseUrl } = await startHarness();

    // Reject privilege escalation on registration
    const escalated = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'hacker@example.com',
        password: 'StrongPassword123!',
        fullName: 'Eve',
        role: 'ADMIN',
      }),
    });
    expect(escalated.status).toBe(400);

    // Valid registration
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'StrongPassword123!',
        fullName: 'Alice',
      }),
    });
    expect(regRes.status).toBe(201);
    expect(regRes.headers.get('set-cookie')).toContain('HttpOnly');
    const regBody = (await regRes.json()) as ApiResponse<AuthResponse>;
    expect(regBody.data?.user.role).toBe('CUSTOMER');
    expect(JSON.stringify(regBody)).not.toContain('passwordHash');
    expect(JSON.stringify(regBody)).not.toContain('StrongPassword123!');

    // Duplicate email rejected
    const dupRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'ALICE@example.com',
        password: 'StrongPassword123!',
        fullName: 'Alice Dup',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Wrong password rejected
    const badLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'wrong' }),
    });
    expect(badLogin.status).toBe(401);

    // Valid login
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'StrongPassword123!' }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as ApiResponse<AuthResponse>;
    const accessToken = loginBody.data?.tokens.accessToken ?? '';
    const refreshToken1 = loginBody.data?.tokens.refreshToken ?? '';

    // Unauthorized access checks
    expect((await fetch(`${baseUrl}/auth/me`)).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${refreshToken1}` },
        })
      ).status,
    ).toBe(401);

    // Authorized /auth/me
    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(meRes.status).toBe(200);

    // Refresh rotation
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken1 }),
    });
    expect(refreshRes.status).toBe(200);
    const refreshBody = (await refreshRes.json()) as ApiResponse<AuthResponse>;
    const refreshToken2 = refreshBody.data?.tokens.refreshToken ?? '';
    expect(refreshToken2).not.toBe(refreshToken1);

    // Reusing old revoked refresh token fails and revokes refreshToken2
    const reuseRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken1 }),
    });
    expect(reuseRes.status).toBe(401);

    const afterReuse = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken2 }),
    });
    expect(afterReuse.status).toBe(401);

    // Logout revokes token cleanly
    const logoutRes = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(logoutRes.status).toBe(200);
  });

  it('enforces role-based authorization on admin routes', async () => {
    const harness = await startHarness();
    await harness.seedAdmin('admin@example.com', 'AdminSecret123!');

    const custReg = await fetch(`${harness.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'user@example.com',
        password: 'UserSecret123!',
        fullName: 'Regular User',
      }),
    });
    const custToken = ((await custReg.json()) as ApiResponse<AuthResponse>).data?.tokens
      .accessToken;

    const adminLogin = await fetch(`${harness.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'AdminSecret123!' }),
    });
    const adminToken = ((await adminLogin.json()) as ApiResponse<AuthResponse>).data?.tokens
      .accessToken;

    expect((await fetch(`${harness.baseUrl}/admin/audit-logs`)).status).toBe(401);
    expect(
      (
        await fetch(`${harness.baseUrl}/admin/audit-logs`, {
          headers: { Authorization: `Bearer ${custToken}` },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${harness.baseUrl}/admin/audit-logs`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
    ).toBe(200);
  });

  it('manages preferences, addresses, and enforces strict per-user data isolation', async () => {
    const { baseUrl } = await startHarness();

    const regA = (await (
      await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.com', password: 'PasswordA123!', fullName: 'A' }),
      })
    ).json()) as ApiResponse<AuthResponse>;
    const tokenA = regA.data?.tokens.accessToken ?? '';

    const regB = (await (
      await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'b@example.com', password: 'PasswordB123!', fullName: 'B' }),
      })
    ).json()) as ApiResponse<AuthResponse>;
    const tokenB = regB.data?.tokens.accessToken ?? '';

    // Update profile preferences for A
    const profRes = await fetch(`${baseUrl}/users/me/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        preferredCity: 'Bengaluru',
        cuisinePreferences: ['South Indian', 'Healthy'],
        spicePreference: 2,
        budgetMin: 150,
        budgetMax: 450,
      }),
    });
    expect(profRes.status).toBe(200);

    // Invalid budget range rejected
    const badBudget = await fetch(`${baseUrl}/users/me/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ budgetMin: 500, budgetMax: 200 }),
    });
    expect(badBudget.status).toBe(400);

    // Dietary preferences & allergies
    const dietRes = await fetch(`${baseUrl}/users/me/dietary-preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ codes: ['veg', 'jain'] }),
    });
    expect(dietRes.status).toBe(200);
    const dietBody = (await dietRes.json()) as ApiResponse<UserProfileDto>;
    expect(dietBody.data?.dietaryPreferences.map((d) => d.code).sort()).toEqual(['jain', 'veg']);

    const allergyRes = await fetch(`${baseUrl}/users/me/allergies`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ items: [{ code: 'peanut', severity: 'SEVERE' }] }),
    });
    expect(allergyRes.status).toBe(200);

    // Create two addresses for A
    const addr1Res = await fetch(`${baseUrl}/users/me/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        label: 'Home',
        line1: '12 MG Road',
        city: 'Bengaluru',
        isDefault: true,
      }),
    });
    expect(addr1Res.status).toBe(201);
    const addr1 = ((await addr1Res.json()) as ApiResponse<AddressDto>).data;
    expect(addr1?.id).toBeTruthy();

    // User B MUST NOT read, update, delete, or reference User A's address
    const readForeign = await fetch(`${baseUrl}/users/me/addresses/${addr1?.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(readForeign.status).toBe(404);

    const patchForeign = await fetch(`${baseUrl}/users/me/addresses/${addr1?.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ label: 'Hijacked' }),
    });
    expect(patchForeign.status).toBe(404);

    const delForeign = await fetch(`${baseUrl}/users/me/addresses/${addr1?.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(delForeign.status).toBe(404);

    const hijackDefault = await fetch(`${baseUrl}/users/me/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ defaultAddressId: addr1?.id }),
    });
    expect(hijackDefault.status).toBe(404);

    const listB = (await (
      await fetch(`${baseUrl}/users/me/addresses`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      })
    ).json()) as ApiResponse<AddressDto[]>;
    expect(listB.data).toEqual([]);
  });
});
