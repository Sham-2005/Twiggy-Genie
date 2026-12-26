import type { Address, Prisma, PrismaClient } from '@twiggy/database';
import type {
  AddressDto,
  AllergySeverity,
  AuditLogDto,
  PreferenceOptionDto,
  UserProfileDto,
} from '@twiggy/shared';
import type {
  ApiRepositories,
  AuditLogInput,
  CreateAddressInput,
  CreateRefreshTokenInput,
  CreateUserInput,
  StoredRefreshToken,
  StoredUser,
  UpdateAddressInput,
  UpdateProfileInput,
} from './contracts.js';

function mapAddress(addr: Address): AddressDto {
  return {
    id: addr.id,
    label: addr.label,
    line1: addr.line1,
    line2: addr.line2,
    landmark: addr.landmark,
    city: addr.city,
    state: addr.state,
    postalCode: addr.postalCode,
    country: addr.country,
    lat: addr.lat,
    lng: addr.lng,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt.toISOString(),
    updatedAt: addr.updatedAt.toISOString(),
  };
}

function mapUser(u: {
  id: string;
  email: string;
  passwordHash: string;
  role: StoredUser['role'];
  isActive: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}): StoredUser {
  return {
    id: u.id,
    email: u.email,
    passwordHash: u.passwordHash,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

async function fetchUserProfileDto(
  prisma: PrismaClient,
  userId: string,
): Promise<UserProfileDto | null> {
  const [profile, addresses] = await Promise.all([
    prisma.userProfile.findUnique({
      where: { userId },
      include: {
        dietaryPreferences: {
          include: { dietaryPreference: true },
        },
        allergies: {
          include: { allergy: true },
        },
      },
    }),
    prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  if (!profile) return null;

  return {
    id: profile.id,
    userId: profile.userId,
    fullName: profile.fullName,
    phone: profile.phone,
    preferredCity: profile.preferredCity,
    cuisinePreferences: profile.cuisinePreferences,
    spicePreference: profile.spicePreference,
    budgetMin: profile.budgetMin,
    budgetMax: profile.budgetMax,
    defaultAddressId: profile.defaultAddressId,
    dietaryPreferences: profile.dietaryPreferences.map((entry) => ({
      id: entry.dietaryPreference.id,
      code: entry.dietaryPreference.code,
      label: entry.dietaryPreference.label,
      description: entry.dietaryPreference.description,
    })),
    allergies: profile.allergies.map((entry) => ({
      code: entry.allergy.code,
      label: entry.allergy.label,
      severity: entry.severity,
    })),
    addresses: addresses.map(mapAddress),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export function createPrismaRepositories(prisma: PrismaClient): ApiRepositories {
  return {
    auth: {
      async findUserByEmail(email: string): Promise<StoredUser | null> {
        const user = await prisma.user.findUnique({ where: { email } });
        return user ? mapUser(user) : null;
      },

      async findUserById(id: string): Promise<StoredUser | null> {
        const user = await prisma.user.findUnique({ where: { id } });
        return user ? mapUser(user) : null;
      },

      async createUserWithProfile(input: CreateUserInput): Promise<StoredUser> {
        const created = await prisma.user.create({
          data: {
            email: input.email,
            passwordHash: input.passwordHash,
            role: input.role,
            profile: {
              create: {
                fullName: input.fullName,
              },
            },
          },
        });
        return mapUser(created);
      },

      async updateLastLogin(userId: string, at: Date): Promise<void> {
        await prisma.user.update({
          where: { id: userId },
          data: { lastLoginAt: at },
        });
      },

      async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
        await prisma.user.update({
          where: { id: userId },
          data: { passwordHash },
        });
      },

      async anonymizeAndDeactivateUser(userId, input): Promise<void> {
        await prisma.$transaction(
          async (tx) => {
            await tx.refreshToken.updateMany({
              where: { userId, revokedAt: null },
              data: { revokedAt: input.revokedAt },
            });

            await tx.user.update({
              where: { id: userId },
              data: {
                isActive: false,
                email: input.anonymizedEmail,
                passwordHash: input.scrambledPasswordHash,
              },
            });

            const profile = await tx.userProfile.findUnique({
              where: { userId },
              select: { id: true },
            });
            if (profile) {
              await tx.userDietaryPreference.deleteMany({ where: { userProfileId: profile.id } });
              await tx.userAllergy.deleteMany({ where: { userProfileId: profile.id } });
              await tx.userProfile.update({
                where: { id: profile.id },
                data: {
                  fullName: 'Deleted User',
                  phone: null,
                  preferredCity: null,
                  cuisinePreferences: [],
                  spicePreference: null,
                  budgetMin: null,
                  budgetMax: null,
                  defaultAddressId: null,
                },
              });
            }

            await tx.address.deleteMany({ where: { userId } });
            await tx.cart.deleteMany({ where: { userId } });
            await tx.favoriteDish.deleteMany({ where: { userId } });
            await tx.favoriteRestaurant.deleteMany({ where: { userId } });
            await tx.notification.deleteMany({ where: { userId } });
            await tx.conversation.deleteMany({ where: { userId } });
            await tx.checkoutConfirmation.deleteMany({ where: { userId } });
          },
          { timeout: 30_000, maxWait: 10_000 },
        );
      },

      async createRefreshToken(input: CreateRefreshTokenInput): Promise<StoredRefreshToken> {
        const token = await prisma.refreshToken.create({
          data: {
            userId: input.userId,
            tokenHash: input.tokenHash,
            expiresAt: input.expiresAt,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
          },
        });
        return {
          id: token.id,
          userId: token.userId,
          tokenHash: token.tokenHash,
          expiresAt: token.expiresAt,
          revokedAt: token.revokedAt,
          replacedById: token.replacedById,
        };
      },

      async findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
        const token = await prisma.refreshToken.findUnique({ where: { tokenHash } });
        if (!token) return null;
        return {
          id: token.id,
          userId: token.userId,
          tokenHash: token.tokenHash,
          expiresAt: token.expiresAt,
          revokedAt: token.revokedAt,
          replacedById: token.replacedById,
        };
      },

      async revokeRefreshToken(id: string, revokedAt: Date, replacedById?: string): Promise<void> {
        await prisma.refreshToken.update({
          where: { id },
          data: {
            revokedAt,
            ...(replacedById ? { replacedById } : {}),
          },
        });
      },

      async revokeAllUserRefreshTokens(userId: string, revokedAt: Date): Promise<void> {
        await prisma.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt },
        });
      },
    },

    preferences: {
      async listDietaryPreferences(): Promise<PreferenceOptionDto[]> {
        const rows = await prisma.dietaryPreference.findMany({ orderBy: { code: 'asc' } });
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          label: r.label,
          description: r.description,
        }));
      },

      async listAllergies(): Promise<PreferenceOptionDto[]> {
        const rows = await prisma.allergy.findMany({ orderBy: { code: 'asc' } });
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          label: r.label,
          description: r.description,
        }));
      },

      async findDietaryPreferencesByCodes(codes: string[]): Promise<PreferenceOptionDto[]> {
        if (codes.length === 0) return [];
        const rows = await prisma.dietaryPreference.findMany({
          where: { code: { in: codes } },
        });
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          label: r.label,
          description: r.description,
        }));
      },

      async findAllergiesByCodes(codes: string[]): Promise<PreferenceOptionDto[]> {
        if (codes.length === 0) return [];
        const rows = await prisma.allergy.findMany({
          where: { code: { in: codes } },
        });
        return rows.map((r) => ({
          id: r.id,
          code: r.code,
          label: r.label,
          description: r.description,
        }));
      },
    },

    users: {
      getProfileByUserId(userId: string): Promise<UserProfileDto | null> {
        return fetchUserProfileDto(prisma, userId);
      },

      async updateProfileByUserId(
        userId: string,
        input: UpdateProfileInput,
      ): Promise<UserProfileDto | null> {
        const data: Prisma.UserProfileUpdateInput = {};
        if (input.fullName !== undefined) data.fullName = input.fullName;
        if (input.phone !== undefined) data.phone = input.phone;
        if (input.preferredCity !== undefined) data.preferredCity = input.preferredCity;
        if (input.cuisinePreferences !== undefined) {
          data.cuisinePreferences = input.cuisinePreferences;
        }
        if (input.spicePreference !== undefined) data.spicePreference = input.spicePreference;
        if (input.budgetMin !== undefined) data.budgetMin = input.budgetMin;
        if (input.budgetMax !== undefined) data.budgetMax = input.budgetMax;
        if (input.defaultAddressId !== undefined) data.defaultAddressId = input.defaultAddressId;

        await prisma.userProfile.update({
          where: { userId },
          data,
        });

        return fetchUserProfileDto(prisma, userId);
      },

      async replaceDietaryPreferences(
        userId: string,
        preferenceIds: string[],
      ): Promise<UserProfileDto | null> {
        const profile = await prisma.userProfile.findUnique({
          where: { userId },
          select: { id: true },
        });
        if (!profile) return null;

        await prisma.$transaction([
          prisma.userDietaryPreference.deleteMany({
            where: { userProfileId: profile.id },
          }),
          ...(preferenceIds.length > 0
            ? [
                prisma.userDietaryPreference.createMany({
                  data: preferenceIds.map((dietaryPreferenceId) => ({
                    userProfileId: profile.id,
                    dietaryPreferenceId,
                  })),
                  skipDuplicates: true,
                }),
              ]
            : []),
        ]);

        return fetchUserProfileDto(prisma, userId);
      },

      async replaceAllergies(
        userId: string,
        entries: { allergyId: string; severity: AllergySeverity }[],
      ): Promise<UserProfileDto | null> {
        const profile = await prisma.userProfile.findUnique({
          where: { userId },
          select: { id: true },
        });
        if (!profile) return null;

        await prisma.$transaction([
          prisma.userAllergy.deleteMany({
            where: { userProfileId: profile.id },
          }),
          ...(entries.length > 0
            ? [
                prisma.userAllergy.createMany({
                  data: entries.map((entry) => ({
                    userProfileId: profile.id,
                    allergyId: entry.allergyId,
                    severity: entry.severity,
                  })),
                  skipDuplicates: true,
                }),
              ]
            : []),
        ]);

        return fetchUserProfileDto(prisma, userId);
      },

      async listAddressesByUserId(userId: string): Promise<AddressDto[]> {
        const rows = await prisma.address.findMany({
          where: { userId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        });
        return rows.map(mapAddress);
      },

      async findAddressByIdForUser(userId: string, addressId: string): Promise<AddressDto | null> {
        const addr = await prisma.address.findFirst({
          where: { id: addressId, userId },
        });
        return addr ? mapAddress(addr) : null;
      },

      async createAddressForUser(userId: string, input: CreateAddressInput): Promise<AddressDto> {
        const created = await prisma.$transaction(async (tx) => {
          if (input.isDefault) {
            await tx.address.updateMany({
              where: { userId, isDefault: true },
              data: { isDefault: false },
            });
          }
          const addr = await tx.address.create({
            data: {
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
            },
          });
          if (input.isDefault) {
            await tx.userProfile.updateMany({
              where: { userId },
              data: { defaultAddressId: addr.id },
            });
          }
          return addr;
        });

        return mapAddress(created);
      },

      async updateAddressForUser(
        userId: string,
        addressId: string,
        input: UpdateAddressInput,
      ): Promise<AddressDto | null> {
        const updated = await prisma.$transaction(async (tx) => {
          const existing = await tx.address.findFirst({
            where: { id: addressId, userId },
          });
          if (!existing) return null;

          if (input.isDefault) {
            await tx.address.updateMany({
              where: { userId, isDefault: true, NOT: { id: addressId } },
              data: { isDefault: false },
            });
          }

          const data: Prisma.AddressUpdateInput = {};
          if (input.label !== undefined) data.label = input.label;
          if (input.line1 !== undefined) data.line1 = input.line1;
          if (input.line2 !== undefined) data.line2 = input.line2;
          if (input.landmark !== undefined) data.landmark = input.landmark;
          if (input.city !== undefined) data.city = input.city;
          if (input.state !== undefined) data.state = input.state;
          if (input.postalCode !== undefined) data.postalCode = input.postalCode;
          if (input.country !== undefined) data.country = input.country;
          if (input.lat !== undefined) data.lat = input.lat;
          if (input.lng !== undefined) data.lng = input.lng;
          if (input.isDefault !== undefined) data.isDefault = input.isDefault;

          const row = await tx.address.update({
            where: { id: addressId },
            data,
          });

          if (input.isDefault) {
            await tx.userProfile.updateMany({
              where: { userId },
              data: { defaultAddressId: row.id },
            });
          }
          return row;
        });

        return updated ? mapAddress(updated) : null;
      },

      async deleteAddressForUser(userId: string, addressId: string): Promise<boolean> {
        return prisma.$transaction(async (tx) => {
          const result = await tx.address.deleteMany({
            where: { id: addressId, userId },
          });
          if (result.count === 0) return false;

          await tx.userProfile.updateMany({
            where: { userId, defaultAddressId: addressId },
            data: { defaultAddressId: null },
          });
          return true;
        });
      },
    },

    audit: {
      async record(entry: AuditLogInput): Promise<void> {
        await prisma.auditLog.create({
          data: {
            actorUserId: entry.actorUserId,
            action: entry.action,
            entityType: entry.entityType,
            entityId: entry.entityId ?? null,
            ipAddress: entry.ipAddress ?? null,
            userAgent: entry.userAgent ?? null,
            ...(entry.metadata ? { metadata: entry.metadata as Prisma.InputJsonValue } : {}),
          },
        });
      },

      async listRecent(limit: number): Promise<AuditLogDto[]> {
        const rows = await prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        return rows.map((row) => ({
          id: row.id,
          actorUserId: row.actorUserId,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          createdAt: row.createdAt.toISOString(),
          metadata:
            row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
              ? (row.metadata as Record<string, unknown>)
              : null,
        }));
      },
    },
  };
}
