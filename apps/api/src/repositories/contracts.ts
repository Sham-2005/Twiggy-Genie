import type {
  AddressDto,
  AllergySeverity,
  AuditLogDto,
  PreferenceOptionDto,
  UserProfileDto,
  UserRole,
} from '@twiggy/shared';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface StoredRefreshToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  fullName: string;
  role: UserRole;
}

export interface CreateRefreshTokenInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  ipAddress?: string;
  userAgent?: string;
}

export interface UpdateProfileInput {
  fullName?: string;
  phone?: string | null;
  preferredCity?: string | null;
  cuisinePreferences?: string[];
  spicePreference?: number | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  defaultAddressId?: string | null;
}

export interface CreateAddressInput {
  label: string;
  line1: string;
  line2?: string | null;
  landmark?: string | null;
  city: string;
  state?: string | null;
  postalCode?: string | null;
  country?: string;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
}

export type UpdateAddressInput = Partial<CreateAddressInput>;

export interface AuditLogInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  createUserWithProfile(input: CreateUserInput): Promise<StoredUser>;
  updateLastLogin(userId: string, at: Date): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  anonymizeAndDeactivateUser(
    userId: string,
    input: {
      anonymizedEmail: string;
      scrambledPasswordHash: string;
      revokedAt: Date;
    },
  ): Promise<void>;
  createRefreshToken(input: CreateRefreshTokenInput): Promise<StoredRefreshToken>;
  findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null>;
  revokeRefreshToken(id: string, revokedAt: Date, replacedById?: string): Promise<void>;
  revokeAllUserRefreshTokens(userId: string, revokedAt: Date): Promise<void>;
}

export interface PreferenceCatalogRepository {
  listDietaryPreferences(): Promise<PreferenceOptionDto[]>;
  listAllergies(): Promise<PreferenceOptionDto[]>;
  findDietaryPreferencesByCodes(codes: string[]): Promise<PreferenceOptionDto[]>;
  findAllergiesByCodes(codes: string[]): Promise<PreferenceOptionDto[]>;
}

export interface UserRepository {
  getProfileByUserId(userId: string): Promise<UserProfileDto | null>;
  updateProfileByUserId(userId: string, input: UpdateProfileInput): Promise<UserProfileDto | null>;
  replaceDietaryPreferences(
    userId: string,
    preferenceIds: string[],
  ): Promise<UserProfileDto | null>;
  replaceAllergies(
    userId: string,
    entries: { allergyId: string; severity: AllergySeverity }[],
  ): Promise<UserProfileDto | null>;
  listAddressesByUserId(userId: string): Promise<AddressDto[]>;
  findAddressByIdForUser(userId: string, addressId: string): Promise<AddressDto | null>;
  createAddressForUser(userId: string, input: CreateAddressInput): Promise<AddressDto>;
  updateAddressForUser(
    userId: string,
    addressId: string,
    input: UpdateAddressInput,
  ): Promise<AddressDto | null>;
  deleteAddressForUser(userId: string, addressId: string): Promise<boolean>;
}

export interface AuditRepository {
  record(entry: AuditLogInput): Promise<void>;
  listRecent(limit: number): Promise<AuditLogDto[]>;
}

export interface ApiRepositories {
  auth: AuthRepository;
  users: UserRepository;
  preferences: PreferenceCatalogRepository;
  audit: AuditRepository;
}
