export type UserRole = 'CUSTOMER' | 'RESTAURANT_OWNER' | 'ADMIN' | 'AGENT';

export type AllergySeverity = 'MILD' | 'MODERATE' | 'SEVERE';

export interface AuthUserSummary {
  id: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
}

export interface AuthResponse {
  user: AuthUserSummary;
  tokens: AuthTokensResponse;
}

export interface PreferenceOptionDto {
  id: string;
  code: string;
  label: string;
  description: string | null;
}

export interface UserAllergyDto {
  code: string;
  label: string;
  severity: AllergySeverity;
}

export interface AddressDto {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  country: string;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfileDto {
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
  dietaryPreferences: PreferenceOptionDto[];
  allergies: UserAllergyDto[];
  addresses: AddressDto[];
  updatedAt: string;
}

export interface AuditLogDto {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}
