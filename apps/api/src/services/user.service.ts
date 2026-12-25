import {
  HTTP_STATUS,
  type AddressDto,
  type AllergySeverity,
  type UserProfileDto,
} from '@twiggy/shared';
import { HttpError } from '../middleware/error-handler.js';
import type {
  AuditRepository,
  CreateAddressInput,
  PreferenceCatalogRepository,
  RequestMeta,
  UpdateAddressInput,
  UpdateProfileInput,
  UserRepository,
} from '../repositories/contracts.js';

export class UserService {
  constructor(
    private readonly usersRepo: UserRepository,
    private readonly preferencesRepo: PreferenceCatalogRepository,
    private readonly auditRepo: AuditRepository,
  ) {}

  async getProfile(userId: string): Promise<UserProfileDto> {
    const profile = await this.usersRepo.getProfileByUserId(userId);
    if (!profile) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'PROFILE_NOT_FOUND', 'User profile not found.');
    }
    return profile;
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    meta: RequestMeta,
  ): Promise<UserProfileDto> {
    if (
      input.budgetMin !== undefined &&
      input.budgetMin !== null &&
      input.budgetMax !== undefined &&
      input.budgetMax !== null &&
      input.budgetMin > input.budgetMax
    ) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_BUDGET_RANGE',
        'budgetMin cannot exceed budgetMax.',
      );
    }

    if (input.defaultAddressId) {
      const owned = await this.usersRepo.findAddressByIdForUser(userId, input.defaultAddressId);
      if (!owned) {
        throw new HttpError(
          HTTP_STATUS.NOT_FOUND,
          'ADDRESS_NOT_FOUND',
          'Default address was not found for this user.',
        );
      }
    }

    const updated = await this.usersRepo.updateProfileByUserId(userId, input);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'PROFILE_NOT_FOUND', 'User profile not found.');
    }

    await this.auditRepo.record({
      actorUserId: userId,
      action: 'PROFILE_UPDATED',
      entityType: 'UserProfile',
      entityId: updated.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });

    return updated;
  }

  async replaceDietaryPreferences(
    userId: string,
    codes: string[],
    meta: RequestMeta,
  ): Promise<UserProfileDto> {
    const normalizedCodes = [...new Set(codes.map((c) => c.trim().toLowerCase()))];
    const matched = await this.preferencesRepo.findDietaryPreferencesByCodes(normalizedCodes);
    if (matched.length !== normalizedCodes.length) {
      const foundSet = new Set(matched.map((m) => m.code));
      const unknown = normalizedCodes.filter((c) => !foundSet.has(c));
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'UNKNOWN_DIETARY_PREFERENCE',
        `Unknown dietary preference code(s): ${unknown.join(', ')}`,
      );
    }

    const updated = await this.usersRepo.replaceDietaryPreferences(
      userId,
      matched.map((m) => m.id),
    );
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'PROFILE_NOT_FOUND', 'User profile not found.');
    }

    await this.auditRepo.record({
      actorUserId: userId,
      action: 'DIETARY_PREFERENCES_UPDATED',
      entityType: 'UserProfile',
      entityId: updated.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { count: normalizedCodes.length },
    });

    return updated;
  }

  async replaceAllergies(
    userId: string,
    items: { code: string; severity: AllergySeverity }[],
    meta: RequestMeta,
  ): Promise<UserProfileDto> {
    const byCode = new Map<string, AllergySeverity>();
    for (const item of items) {
      byCode.set(item.code.trim().toLowerCase(), item.severity);
    }
    const codes = [...byCode.keys()];
    const matched = await this.preferencesRepo.findAllergiesByCodes(codes);
    if (matched.length !== codes.length) {
      const foundSet = new Set(matched.map((m) => m.code));
      const unknown = codes.filter((c) => !foundSet.has(c));
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'UNKNOWN_ALLERGY',
        `Unknown allergy code(s): ${unknown.join(', ')}`,
      );
    }

    const updated = await this.usersRepo.replaceAllergies(
      userId,
      matched.map((m) => ({
        allergyId: m.id,
        severity: byCode.get(m.code) ?? 'MODERATE',
      })),
    );
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'PROFILE_NOT_FOUND', 'User profile not found.');
    }

    await this.auditRepo.record({
      actorUserId: userId,
      action: 'ALLERGIES_UPDATED',
      entityType: 'UserProfile',
      entityId: updated.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      metadata: { count: codes.length },
    });

    return updated;
  }

  listAddresses(userId: string): Promise<AddressDto[]> {
    return this.usersRepo.listAddressesByUserId(userId);
  }

  async getAddress(userId: string, addressId: string): Promise<AddressDto> {
    const addr = await this.usersRepo.findAddressByIdForUser(userId, addressId);
    if (!addr) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ADDRESS_NOT_FOUND', 'Address not found.');
    }
    return addr;
  }

  async createAddress(
    userId: string,
    input: CreateAddressInput,
    meta: RequestMeta,
  ): Promise<AddressDto> {
    const created = await this.usersRepo.createAddressForUser(userId, input);
    await this.auditRepo.record({
      actorUserId: userId,
      action: 'ADDRESS_CREATED',
      entityType: 'Address',
      entityId: created.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });
    return created;
  }

  async updateAddress(
    userId: string,
    addressId: string,
    input: UpdateAddressInput,
    meta: RequestMeta,
  ): Promise<AddressDto> {
    const updated = await this.usersRepo.updateAddressForUser(userId, addressId, input);
    if (!updated) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ADDRESS_NOT_FOUND', 'Address not found.');
    }
    await this.auditRepo.record({
      actorUserId: userId,
      action: 'ADDRESS_UPDATED',
      entityType: 'Address',
      entityId: updated.id,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });
    return updated;
  }

  async deleteAddress(userId: string, addressId: string, meta: RequestMeta): Promise<void> {
    const deleted = await this.usersRepo.deleteAddressForUser(userId, addressId);
    if (!deleted) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ADDRESS_NOT_FOUND', 'Address not found.');
    }
    await this.auditRepo.record({
      actorUserId: userId,
      action: 'ADDRESS_DELETED',
      entityType: 'Address',
      entityId: addressId,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    });
  }
}
