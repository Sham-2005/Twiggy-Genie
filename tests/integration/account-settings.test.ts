import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse, AuditLogDto, AuthResponse, UserProfileDto } from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import type {
  ApiRepositories,
  StoredRefreshToken,
  StoredUser,
} from '../../apps/api/src/repositories/contracts.js';
import type { JwtConfig } from '../../apps/api/src/security/jwt.js';

function createStatefulRepos() {
  const usersById = new Map<string, StoredUser>();
  const usersByEmail = new Map<string, StoredUser>();
  const profilesByUserId = new Map<string, UserProfileDto>();
  const refreshTokensByHash = new Map<string, StoredRefreshToken>();
  const auditLogs: AuditLogDto[] = [];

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
          dietaryPreferences: [],
          allergies: [],
          addresses: [],
          updatedAt: new Date().toISOString(),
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
        const p = profilesByUserId.get(userId);
        if (p) {
          p.fullName = 'Deleted User';
          p.phone = null;
          p.preferredCity = null;
          p.cuisinePreferences = [];
          p.spicePreference = null;
          p.budgetMin = null;
          p.budgetMax = null;
          p.defaultAddressId = null;
          p.dietaryPreferences = [];
          p.allergies = [];
          p.addresses = [];
        }
        for (const t of refreshTokensByHash.values()) {
          if (t.userId === userId && !t.revokedAt) t.revokedAt = input.revokedAt;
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
    users: {
      getProfileByUserId: (id) => Promise.resolve(profilesByUserId.get(id) ?? null),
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
      record: (entry) => {
        auditLogs.push({
          id: crypto.randomUUID(),
          actorUserId: entry.actorUserId,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          metadata: entry.metadata ?? null,
          createdAt: new Date().toISOString(),
        });
        return Promise.resolve();
      },
      listRecent: () => Promise.resolve(auditLogs),
    },
  };

  return { repos, usersById, profilesByUserId, refreshTokensByHash, auditLogs };
}

const JWT_CONFIG: JwtConfig = {
  accessSecret: 'test-access-secret-value-at-least-32-chars',
  refreshSecret: 'test-refresh-secret-value-at-least-32-chars',
  issuer: 'twiggy-test',
  audience: 'twiggy-test-api',
  accessExpiresIn: '15m',
  refreshExpiresIn: '7d',
};

describe('Phase 8.11 — Account Security, Password Change, Logout-All & Deletion', () => {
  let server: Server | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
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
    const state = createStatefulRepos();
    const app = createApp(loadEnv(), {
      repositories: state.repos,
      jwtConfig: JWT_CONFIG,
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const addr = server.address() as AddressInfo;
    return { baseUrl: `http://127.0.0.1:${addr.port}/api/v1`, ...state };
  }

  it('requires current password to change password, revokes all refresh tokens, and supports login with new password', async () => {
    const { baseUrl } = await startServer();

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'security@twiggy.local',
        password: 'OldPassword123!',
        fullName: 'Security Tester',
      }),
    });
    const reg = (await regRes.json()) as ApiResponse<AuthResponse>;
    const token = reg.data?.tokens.accessToken ?? '';
    const refresh = reg.data?.tokens.refreshToken ?? '';

    // Wrong current password rejected with 403
    const badPw = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'WrongPassword!',
        newPassword: 'NewPassword456!',
      }),
    });
    expect(badPw.status).toBe(403);

    // Same password rejected with 400
    const samePw = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'OldPassword123!',
        newPassword: 'OldPassword123!',
      }),
    });
    expect(samePw.status).toBe(400);

    // Valid change succeeds and revokes refresh token
    const okPw = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'OldPassword123!',
        newPassword: 'NewPassword456!',
      }),
    });
    expect(okPw.status).toBe(200);

    const refreshAfter = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });
    expect(refreshAfter.status).toBe(401);

    // Old password login fails, new password login succeeds
    const oldLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'security@twiggy.local', password: 'OldPassword123!' }),
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'security@twiggy.local', password: 'NewPassword456!' }),
    });
    expect(newLogin.status).toBe(200);
  }, 15_000);

  it('supports logout-all revoking every active refresh token for the user', async () => {
    const { baseUrl } = await startServer();

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'multi@twiggy.local',
        password: 'StrongPassword123!',
        fullName: 'Multi Session',
      }),
    });
    const reg = (await regRes.json()) as ApiResponse<AuthResponse>;
    const token = reg.data?.tokens.accessToken ?? '';
    const refresh1 = reg.data?.tokens.refreshToken ?? '';

    const login2Res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'multi@twiggy.local', password: 'StrongPassword123!' }),
    });
    const login2 = (await login2Res.json()) as ApiResponse<AuthResponse>;
    const refresh2 = login2.data?.tokens.refreshToken ?? '';

    const logoutAllRes = await fetch(`${baseUrl}/auth/logout-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logoutAllRes.status).toBe(200);

    expect(
      (
        await fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: refresh1 }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: refresh2 }),
        })
      ).status,
    ).toBe(401);
  });

  it('anonymizes & deactivates account on verified deletion and blocks unexpired access tokens immediately', async () => {
    const { baseUrl, usersById, profilesByUserId, auditLogs } = await startServer();

    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bye@twiggy.local',
        password: 'DeleteMe123!',
        fullName: 'Going Away',
      }),
    });
    const reg = (await regRes.json()) as ApiResponse<AuthResponse>;
    const userId = reg.data?.user.id ?? '';
    const accessToken = reg.data?.tokens.accessToken ?? '';
    const refreshToken = reg.data?.tokens.refreshToken ?? '';

    // Wrong confirmation word rejected (400)
    expect(
      (
        await fetch(`${baseUrl}/auth/delete-account`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ currentPassword: 'DeleteMe123!', confirmation: 'NOPE' }),
        })
      ).status,
    ).toBe(400);

    // Wrong password rejected (403)
    expect(
      (
        await fetch(`${baseUrl}/auth/delete-account`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ currentPassword: 'WrongPassword!', confirmation: 'DELETE' }),
        })
      ).status,
    ).toBe(403);

    // Verified deletion succeeds
    const delRes = await fetch(`${baseUrl}/auth/delete-account`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ currentPassword: 'DeleteMe123!', confirmation: 'DELETE' }),
    });
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as ApiResponse<{
      deleted: true;
      strategy: 'ANONYMIZED_DEACTIVATION';
    }>;
    expect(delBody.data).toEqual({ deleted: true, strategy: 'ANONYMIZED_DEACTIVATION' });

    // PII anonymized, user deactivated, audit log preserved
    expect(usersById.get(userId)?.isActive).toBe(false);
    expect(usersById.get(userId)?.email).toBe(`deleted+${userId}@deleted.local`);
    expect(profilesByUserId.get(userId)?.fullName).toBe('Deleted User');
    expect(auditLogs.some((l) => l.action === 'ACCOUNT_DELETED_ANONYMIZED')).toBe(true);

    // Unexpired access token is immediately rejected by requireAuth (isUserActive check)
    const meAfter = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(meAfter.status).toBe(401);

    // Refresh token rejected
    const refreshAfter = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(refreshAfter.status).toBe(401);
  });
});
