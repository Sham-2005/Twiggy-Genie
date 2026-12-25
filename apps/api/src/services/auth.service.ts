import { HTTP_STATUS, type AuthResponse, type AuthUserSummary } from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  AuditRepository,
  AuthRepository,
  RequestMeta,
  StoredUser,
} from '../repositories/contracts.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type JwtConfig,
} from '../security/jwt.js';
import { hashPassword, hashToken, verifyPassword } from '../security/password.js';

function toUserSummary(user: StoredUser): AuthUserSummary {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  };
}

export class AuthService {
  constructor(
    private readonly authRepo: AuthRepository,
    private readonly auditRepo: AuditRepository,
    private readonly jwtConfig: JwtConfig,
  ) {}

  private async issueTokenPair(
    user: StoredUser,
    meta: RequestMeta,
  ): Promise<{ response: AuthResponse; refreshExpiresAt: Date }> {
    const accessToken = await signAccessToken(user, this.jwtConfig);
    const { token: refreshToken, expiresAt } = await signRefreshToken(user, this.jwtConfig);

    await this.authRepo.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });

    return {
      response: {
        user: toUserSummary(user),
        tokens: {
          accessToken,
          refreshToken,
          tokenType: 'Bearer',
          expiresIn: this.jwtConfig.accessExpiresIn,
        },
      },
      refreshExpiresAt: expiresAt,
    };
  }

  async register(
    input: { email: string; password: string; fullName: string },
    meta: RequestMeta,
  ): Promise<{ response: AuthResponse; refreshExpiresAt: Date }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.authRepo.findUserByEmail(normalizedEmail);
    if (existing) {
      throw new HttpError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
      );
    }

    const passwordHash = await hashPassword(input.password);

    // Public registration always assigns CUSTOMER to prevent privilege escalation.
    const user = await this.authRepo.createUserWithProfile({
      email: normalizedEmail,
      passwordHash,
      fullName: input.fullName.trim(),
      role: 'CUSTOMER',
    });

    await this.auditRepo.record({
      actorUserId: user.id,
      action: 'AUTH_REGISTER',
      entityType: 'User',
      entityId: user.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });

    return this.issueTokenPair(user, meta);
  }

  async login(
    input: { email: string; password: string },
    meta: RequestMeta,
  ): Promise<{ response: AuthResponse; refreshExpiresAt: Date }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.authRepo.findUserByEmail(normalizedEmail);

    if (!user) {
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
      );
    }

    const validPassword = await verifyPassword(input.password, user.passwordHash);
    if (!validPassword) {
      await this.auditRepo.record({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
        ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      });
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
      );
    }

    if (!user.isActive) {
      throw new HttpError(HTTP_STATUS.FORBIDDEN, 'ACCOUNT_DISABLED', 'This account is disabled.');
    }

    const now = new Date();
    await this.authRepo.updateLastLogin(user.id, now);
    const updatedUser: StoredUser = { ...user, lastLoginAt: now };

    await this.auditRepo.record({
      actorUserId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });

    return this.issueTokenPair(updatedUser, meta);
  }

  async refresh(
    refreshToken: string,
    meta: RequestMeta,
  ): Promise<{ response: AuthResponse; refreshExpiresAt: Date }> {
    let verified;
    try {
      verified = await verifyRefreshToken(refreshToken, this.jwtConfig);
    } catch {
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_REFRESH_TOKEN',
        'Refresh token is invalid or expired.',
      );
    }

    const tokenHash = hashToken(refreshToken);
    const stored = await this.authRepo.findRefreshTokenByHash(tokenHash);
    const now = new Date();

    if (!stored) {
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_REFRESH_TOKEN',
        'Refresh token is not recognized.',
      );
    }

    if (stored.revokedAt) {
      // Reuse of a revoked token signals potential theft: revoke all active sessions for the user.
      await this.authRepo.revokeAllUserRefreshTokens(stored.userId, now);
      await this.auditRepo.record({
        actorUserId: stored.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'RefreshToken',
        entityId: stored.id,
        ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
        ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      });
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_REFRESH_TOKEN',
        'Refresh token has been revoked.',
      );
    }

    if (stored.expiresAt <= now) {
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_REFRESH_TOKEN',
        'Refresh token has expired.',
      );
    }

    const user = await this.authRepo.findUserById(verified.userId);
    if (!user?.isActive) {
      throw new HttpError(
        HTTP_STATUS.UNAUTHORIZED,
        'INVALID_REFRESH_TOKEN',
        'Account is unavailable.',
      );
    }

    const accessToken = await signAccessToken(user, this.jwtConfig);
    const nextRefresh = await signRefreshToken(user, this.jwtConfig);
    const nextStored = await this.authRepo.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(nextRefresh.token),
      expiresAt: nextRefresh.expiresAt,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });

    await this.authRepo.revokeRefreshToken(stored.id, now, nextStored.id);

    return {
      response: {
        user: toUserSummary(user),
        tokens: {
          accessToken,
          refreshToken: nextRefresh.token,
          tokenType: 'Bearer',
          expiresIn: this.jwtConfig.accessExpiresIn,
        },
      },
      refreshExpiresAt: nextRefresh.expiresAt,
    };
  }

  async logout(
    refreshToken: string | undefined,
    actorUserId: string | null,
    meta: RequestMeta,
  ): Promise<void> {
    if (refreshToken) {
      const stored = await this.authRepo.findRefreshTokenByHash(hashToken(refreshToken));
      if (stored && !stored.revokedAt) {
        await this.authRepo.revokeRefreshToken(stored.id, new Date());
        actorUserId ??= stored.userId;
      }
    }

    await this.auditRepo.record({
      actorUserId,
      action: 'AUTH_LOGOUT',
      entityType: 'User',
      entityId: actorUserId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });
  }

  async getCurrentUser(userId: string): Promise<AuthUserSummary> {
    const user = await this.authRepo.findUserById(userId);
    if (!user?.isActive) {
      throw new HttpError(HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED', 'Account is unavailable.');
    }
    return toUserSummary(user);
  }
}
