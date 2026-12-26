import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '@twiggy/database';
import {
  HTTP_STATUS,
  type GroupCheckoutPreviewDto,
  type GroupOrderDetailDto,
  type GroupOrderItemDto,
  type GroupOrderMemberDto,
  type GroupOrderParticipantWarningDto,
  type GroupOrderSummaryDto,
  type GroupPlaceOrderResultDto,
  type PaymentMethodDto,
} from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import { computeSnapshotHash, generateConfirmationId } from '../commerce/confirmation-security.js';
import { evaluateCoupon } from '../commerce/coupons.js';
import { calculateDistanceKm, estimateDelivery } from '../commerce/geo.js';
import { StubPaymentProvider, type PaymentProvider } from '../commerce/payments.js';
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_ORDER_THRESHOLD_PAISE,
  calculatePricingBreakdown,
  paiseToRupeesInteger,
  rupeesToPaise,
  type PricingConfig,
} from '../commerce/pricing.js';
import { HttpError } from '../middleware/error-handler.js';
import type { RequestMeta } from '../repositories/contracts.js';
import { evaluateSafetyWarnings, mapOrderDto, orderInclude } from './checkout-order.service.js';
import { createOrderLifecycleNotificationTx } from './notification.service.js';

const GROUP_TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 } as const;

const DEFAULT_GROUP_TTL_MINUTES = 120;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += INVITE_ALPHABET[(bytes[i] ?? 0) % INVITE_ALPHABET.length] ?? 'X';
  }
  return out;
}

const groupInclude = {
  restaurant: {
    include: {
      hours: { orderBy: { dayOfWeek: 'asc' as const } },
    },
  },
  members: {
    orderBy: { joinedAt: 'asc' as const },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          profile: {
            select: {
              fullName: true,
              dietaryPreferences: { include: { dietaryPreference: true } },
              allergies: { include: { allergy: true } },
            },
          },
        },
      },
    },
  },
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      dish: {
        include: {
          allergens: { include: { allergy: true } },
        },
      },
    },
  },
} as const;

type LoadedGroup = Prisma.GroupOrderGetPayload<{ include: typeof groupInclude }>;

function displayNameFor(member: LoadedGroup['members'][number]): string {
  const name = member.user.profile?.fullName.trim();
  if (name) return name;
  return member.user.email.split('@')[0] ?? 'Member';
}

function buildGroupFingerprint(
  group: LoadedGroup,
  addressId: string,
  couponCode: string | null,
  paymentMethod: PaymentMethodDto,
): string {
  const itemsKey = group.items
    .map((i) => `${i.userId}:${i.dishId}:${i.quantity}:${i.dish.price}:${i.notes ?? ''}`)
    .sort()
    .join('|');
  const membersKey = group.members
    .map((m) => {
      const diets = (m.user.profile?.dietaryPreferences.map((d) => d.dietaryPreference.code) ?? [])
        .sort()
        .join(',');
      const allergies = (m.user.profile?.allergies.map((a) => a.allergy.code) ?? [])
        .sort()
        .join(',');
      return `${m.userId}:${diets}:${allergies}`;
    })
    .sort()
    .join('|');
  return crypto
    .createHash('sha256')
    .update(
      `${group.id}::${addressId}::${couponCode ?? ''}::${paymentMethod}::${itemsKey}::${membersKey}`,
    )
    .digest('hex');
}

function evaluateGroupParticipantWarnings(group: LoadedGroup): GroupOrderParticipantWarningDto[] {
  const sharedItems = group.items.map((item) => ({
    dishId: item.dish.id,
    dishName: item.dish.name,
    vegType: item.dish.vegType,
    jainFriendly: item.dish.jainFriendly,
    allergenCodes: item.dish.allergens.map((a) => a.allergy.code.toLowerCase()),
  }));
  if (sharedItems.length === 0) return [];

  const warnings: GroupOrderParticipantWarningDto[] = [];
  const seen = new Set<string>();

  for (const member of group.members) {
    const memberName = displayNameFor(member);
    const dietaryCodes =
      member.user.profile?.dietaryPreferences.map((d) => d.dietaryPreference.code.toLowerCase()) ??
      [];
    const allergyCodes = new Set(
      member.user.profile?.allergies.map((a) => a.allergy.code.toLowerCase()) ?? [],
    );
    const memberWarnings = evaluateSafetyWarnings(sharedItems, dietaryCodes, allergyCodes);
    for (const w of memberWarnings) {
      const key = `${member.userId}:${w.dishId}:${w.code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({
        ...w,
        affectedUserId: member.userId,
        affectedUserName: memberName,
      });
    }
  }
  return warnings;
}

function mapGroupSummary(
  group: LoadedGroup,
  viewerUserId: string,
  now = new Date(),
): GroupOrderSummaryDto {
  const restAvail = evaluateRestaurantAvailability(
    group.restaurant.id,
    group.restaurant.isOpen,
    group.restaurant.hours,
    now,
  );
  const itemCount = group.items.reduce((sum, i) => sum + i.quantity, 0);
  const combinedSubtotalPaise = group.items.reduce(
    (sum, i) => sum + rupeesToPaise(i.dish.price) * i.quantity,
    0,
  );
  const isExpired = group.expiresAt !== null && group.expiresAt <= now;

  return {
    id: group.id,
    code: group.code,
    invitePath: `/groups?join=${encodeURIComponent(group.code)}`,
    title: group.title,
    status: group.status,
    hostUserId: group.hostUserId,
    isHost: group.hostUserId === viewerUserId,
    maxParticipants: group.maxParticipants,
    memberCount: group.members.length,
    itemCount,
    combinedSubtotalPaise,
    expiresAt: group.expiresAt ? group.expiresAt.toISOString() : null,
    isExpired,
    orderId: group.orderId,
    restaurant: {
      id: group.restaurant.id,
      name: group.restaurant.name,
      city: group.restaurant.city,
      cuisine: group.restaurant.cuisine,
      isCurrentlyOpen: restAvail.isOpen,
    },
    createdAt: group.createdAt.toISOString(),
    updatedAt: group.updatedAt.toISOString(),
  };
}

function mapGroupDetail(
  group: LoadedGroup,
  viewerUserId: string,
  now = new Date(),
): GroupOrderDetailDto {
  const summary = mapGroupSummary(group, viewerUserId, now);
  const nameByUserId = new Map<string, string>();
  const statsByUserId = new Map<string, { itemCount: number; subtotalPaise: number }>();

  for (const m of group.members) {
    nameByUserId.set(m.userId, displayNameFor(m));
    statsByUserId.set(m.userId, { itemCount: 0, subtotalPaise: 0 });
  }

  const items: GroupOrderItemDto[] = group.items.map((item) => {
    const unitPricePaise = rupeesToPaise(item.dish.price);
    const lineTotalPaise = unitPricePaise * item.quantity;
    const prev = statsByUserId.get(item.userId) ?? { itemCount: 0, subtotalPaise: 0 };
    statsByUserId.set(item.userId, {
      itemCount: prev.itemCount + item.quantity,
      subtotalPaise: prev.subtotalPaise + lineTotalPaise,
    });

    return {
      id: item.id,
      groupOrderId: item.groupOrderId,
      userId: item.userId,
      memberDisplayName: nameByUserId.get(item.userId) ?? 'Member',
      dishId: item.dish.id,
      dishName: item.dish.name,
      quantity: item.quantity,
      unitPricePaise,
      lineTotalPaise,
      vegType: item.dish.vegType,
      jainFriendly: item.dish.jainFriendly,
      allergens: item.dish.allergens.map((a) => ({
        code: a.allergy.code,
        label: a.allergy.label,
      })),
      isAvailable: item.dish.isAvailable,
      isOrderable: summary.restaurant.isCurrentlyOpen && item.dish.isAvailable,
      notes: item.notes,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  });

  const members: GroupOrderMemberDto[] = group.members.map((m) => {
    const stats = statsByUserId.get(m.userId) ?? { itemCount: 0, subtotalPaise: 0 };
    return {
      id: m.id,
      userId: m.userId,
      role: m.role,
      displayName: nameByUserId.get(m.userId) ?? 'Member',
      joinedAt: m.joinedAt.toISOString(),
      itemCount: stats.itemCount,
      subtotalPaise: stats.subtotalPaise,
      dietaryCodes: m.user.profile?.dietaryPreferences.map((d) => d.dietaryPreference.code) ?? [],
      allergyCodes: m.user.profile?.allergies.map((a) => a.allergy.code) ?? [],
    };
  });

  const previewRaw = group.checkoutSnapshotJson;
  const previewValid =
    previewRaw &&
    typeof previewRaw === 'object' &&
    !Array.isArray(previewRaw) &&
    group.checkoutConfirmationId !== null &&
    group.checkoutExpiresAt !== null &&
    group.checkoutExpiresAt > now &&
    group.status !== 'ORDERED' &&
    group.status !== 'CANCELLED';

  const checkoutPreview = previewValid
    ? ({
        ...(previewRaw as unknown as GroupCheckoutPreviewDto),
        highValueConfirmed: group.checkoutHighValueConfirmed,
      } satisfies GroupCheckoutPreviewDto)
    : null;

  return {
    ...summary,
    members,
    items,
    safetyWarnings: evaluateGroupParticipantWarnings(group),
    checkoutPreview,
  };
}

export class GroupOrderService {
  private readonly paymentProvider: PaymentProvider;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricingConfig: PricingConfig,
    paymentProvider?: PaymentProvider,
    private readonly onOrderChanged?: (userId: string) => void,
  ) {
    this.paymentProvider = paymentProvider ?? new StubPaymentProvider();
  }

  private async loadGroupForMember(groupId: string, userId: string): Promise<LoadedGroup> {
    const group = await this.prisma.groupOrder.findUnique({
      where: { id: groupId },
      include: groupInclude,
    });
    if (!group) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group order not found.');
    }
    const isMember = group.members.some((m) => m.userId === userId);
    if (!isMember) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'GROUP_NOT_FOUND', 'Group order not found.');
    }
    return group;
  }

  private assertGroupMutable(group: LoadedGroup, now = new Date()): void {
    if (group.status === 'ORDERED') {
      throw new HttpError(
        409,
        'GROUP_ALREADY_ORDERED',
        'This group order has already been placed.',
      );
    }
    if (group.status === 'CANCELLED') {
      throw new HttpError(409, 'GROUP_CANCELLED', 'This group order has been closed/cancelled.');
    }
    if (group.status === 'LOCKED') {
      throw new HttpError(409, 'GROUP_LOCKED', 'This group order is locked for checkout.');
    }
    if (group.expiresAt && group.expiresAt <= now) {
      throw new HttpError(410, 'GROUP_EXPIRED', 'This group order invitation has expired.');
    }
  }

  async listGroups(userId: string): Promise<GroupOrderSummaryDto[]> {
    const rows = await this.prisma.groupOrder.findMany({
      where: {
        members: { some: { userId } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: groupInclude,
    });
    const now = new Date();
    return rows.map((g) => mapGroupSummary(g, userId, now));
  }

  async getGroup(userId: string, groupId: string): Promise<GroupOrderDetailDto> {
    const group = await this.loadGroupForMember(groupId, userId);
    return mapGroupDetail(group, userId);
  }

  async createGroup(
    userId: string,
    input: {
      restaurantId: string;
      title?: string;
      maxParticipants?: number;
      expiresInMinutes?: number;
    },
    meta: RequestMeta,
  ): Promise<GroupOrderDetailDto> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: input.restaurantId },
      include: { hours: { orderBy: { dayOfWeek: 'asc' } } },
    });
    if (!restaurant) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'RESTAURANT_NOT_FOUND', 'Restaurant not found.');
    }
    const avail = evaluateRestaurantAvailability(
      restaurant.id,
      restaurant.isOpen,
      restaurant.hours,
    );
    if (!avail.isOpen) {
      throw new HttpError(
        409,
        'RESTAURANT_CLOSED',
        'Cannot start a group order at a closed restaurant.',
      );
    }

    const ttlMinutes = Math.max(
      15,
      Math.min(24 * 60, input.expiresInMinutes ?? DEFAULT_GROUP_TTL_MINUTES),
    );
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const maxParticipants = Math.max(2, Math.min(25, input.maxParticipants ?? 10));

    let code = generateInviteCode(8);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const exists = await this.prisma.groupOrder.findUnique({
        where: { code },
        select: { id: true },
      });
      if (!exists) break;
      code = generateInviteCode(8);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const group = await tx.groupOrder.create({
        data: {
          hostUserId: userId,
          restaurantId: restaurant.id,
          code,
          title: input.title?.trim() ?? null,
          maxParticipants,
          status: 'OPEN',
          expiresAt,
          members: {
            create: {
              userId,
              role: 'HOST',
            },
          },
        },
        include: groupInclude,
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'GROUP_ORDER_CREATED',
          entityType: 'GroupOrder',
          entityId: group.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { restaurantId: restaurant.id, maxParticipants },
        },
      });
      return group;
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(created, userId);
  }

  async joinGroupByCode(
    userId: string,
    rawCode: string,
    meta: RequestMeta,
  ): Promise<GroupOrderDetailDto> {
    const code = rawCode.trim().toUpperCase();
    const group = await this.prisma.groupOrder.findUnique({
      where: { code },
      include: groupInclude,
    });
    if (!group) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'INVALID_INVITE_CODE',
        'Invalid group invitation code.',
      );
    }

    const now = new Date();
    const alreadyMember = group.members.some((m) => m.userId === userId);
    if (alreadyMember) {
      throw new HttpError(409, 'ALREADY_GROUP_MEMBER', 'You have already joined this group order.');
    }

    if (group.status === 'ORDERED' || group.status === 'CANCELLED') {
      throw new HttpError(
        409,
        'GROUP_CLOSED',
        'This group order is no longer accepting participants.',
      );
    }
    if (group.status === 'LOCKED') {
      throw new HttpError(409, 'GROUP_LOCKED', 'This group order is locked for checkout.');
    }
    if (group.expiresAt && group.expiresAt <= now) {
      throw new HttpError(410, 'GROUP_EXPIRED', 'This group invitation code has expired.');
    }
    if (group.members.length >= group.maxParticipants) {
      throw new HttpError(
        409,
        'GROUP_FULL',
        'This group order has reached its maximum participant limit.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.groupOrderMember.create({
        data: {
          groupOrderId: group.id,
          userId,
          role: 'MEMBER',
        },
      });
      await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          checkoutConfirmationId: null,
          checkoutSnapshotHash: null,
          checkoutSnapshotJson: Prisma.DbNull,
          checkoutExpiresAt: null,
          checkoutHighValueConfirmed: false,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'GROUP_ORDER_JOINED',
          entityType: 'GroupOrder',
          entityId: group.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return tx.groupOrder.findUniqueOrThrow({ where: { id: group.id }, include: groupInclude });
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(updated, userId);
  }

  async leaveGroup(userId: string, groupId: string, meta: RequestMeta): Promise<{ left: true }> {
    const group = await this.loadGroupForMember(groupId, userId);
    if (group.hostUserId === userId) {
      throw new HttpError(
        409,
        'HOST_CANNOT_LEAVE',
        'The organizer cannot leave the group. Close/cancel the group instead.',
      );
    }
    if (group.status === 'ORDERED') {
      throw new HttpError(
        409,
        'GROUP_ALREADY_ORDERED',
        'Cannot leave after the group order is placed.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groupOrderItem.deleteMany({ where: { groupOrderId: group.id, userId } });
      await tx.groupOrderMember.deleteMany({ where: { groupOrderId: group.id, userId } });
      await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          checkoutConfirmationId: null,
          checkoutSnapshotHash: null,
          checkoutSnapshotJson: Prisma.DbNull,
          checkoutExpiresAt: null,
          checkoutHighValueConfirmed: false,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'GROUP_ORDER_LEFT',
          entityType: 'GroupOrder',
          entityId: group.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    }, GROUP_TX_OPTIONS);

    return { left: true };
  }

  async removeParticipant(
    hostUserId: string,
    groupId: string,
    targetUserId: string,
    meta: RequestMeta,
  ): Promise<GroupOrderDetailDto> {
    const group = await this.loadGroupForMember(groupId, hostUserId);
    if (group.hostUserId !== hostUserId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ORGANIZER_ONLY',
        'Only the group organizer can remove participants.',
      );
    }
    if (targetUserId === hostUserId) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'CANNOT_REMOVE_HOST',
        'Organizer cannot remove themselves.',
      );
    }
    if (group.status === 'ORDERED') {
      throw new HttpError(
        409,
        'GROUP_ALREADY_ORDERED',
        'Cannot remove participants after order placement.',
      );
    }
    const targetMember = group.members.find((m) => m.userId === targetUserId);
    if (!targetMember) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'MEMBER_NOT_FOUND',
        'Participant not found in this group.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.groupOrderItem.deleteMany({
        where: { groupOrderId: group.id, userId: targetUserId },
      });
      await tx.groupOrderMember.deleteMany({
        where: { groupOrderId: group.id, userId: targetUserId },
      });
      await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          checkoutConfirmationId: null,
          checkoutSnapshotHash: null,
          checkoutSnapshotJson: Prisma.DbNull,
          checkoutExpiresAt: null,
          checkoutHighValueConfirmed: false,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: hostUserId,
          action: 'GROUP_PARTICIPANT_REMOVED',
          entityType: 'GroupOrder',
          entityId: group.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { removedUserId: targetUserId },
        },
      });
      return tx.groupOrder.findUniqueOrThrow({ where: { id: group.id }, include: groupInclude });
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(updated, hostUserId);
  }

  async updateGroupStatus(
    hostUserId: string,
    groupId: string,
    status: 'OPEN' | 'LOCKED' | 'CANCELLED',
    meta: RequestMeta,
  ): Promise<GroupOrderDetailDto> {
    const group = await this.loadGroupForMember(groupId, hostUserId);
    if (group.hostUserId !== hostUserId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ORGANIZER_ONLY',
        'Only the group organizer can manage group status.',
      );
    }
    if (group.status === 'ORDERED') {
      throw new HttpError(409, 'GROUP_ALREADY_ORDERED', 'Ordered groups cannot change status.');
    }
    if (group.status === 'CANCELLED') {
      throw new HttpError(409, 'GROUP_CANCELLED', 'Cancelled groups cannot be reopened.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          status,
          ...(status !== 'LOCKED'
            ? {
                checkoutConfirmationId: null,
                checkoutSnapshotHash: null,
                checkoutSnapshotJson: Prisma.DbNull,
                checkoutExpiresAt: null,
                checkoutHighValueConfirmed: false,
              }
            : {}),
        },
        include: groupInclude,
      });
      await tx.auditLog.create({
        data: {
          actorUserId: hostUserId,
          action: `GROUP_ORDER_${status}`,
          entityType: 'GroupOrder',
          entityId: group.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return next;
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(updated, hostUserId);
  }

  async addItem(
    userId: string,
    groupId: string,
    input: { dishId: string; quantity: number; notes?: string },
  ): Promise<GroupOrderDetailDto> {
    const group = await this.loadGroupForMember(groupId, userId);
    this.assertGroupMutable(group);

    const restAvail = evaluateRestaurantAvailability(
      group.restaurant.id,
      group.restaurant.isOpen,
      group.restaurant.hours,
    );
    if (!restAvail.isOpen) {
      throw new HttpError(409, 'RESTAURANT_CLOSED', 'The group restaurant is currently closed.');
    }

    const dish = await this.prisma.dish.findUnique({ where: { id: input.dishId } });
    if (!dish) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'DISH_NOT_FOUND', 'Dish not found.');
    }
    if (dish.restaurantId !== group.restaurantId) {
      throw new HttpError(
        409,
        'SINGLE_RESTAURANT_CONSTRAINT',
        'All group items must come from the selected group restaurant.',
      );
    }
    if (!dish.isAvailable) {
      throw new HttpError(409, 'DISH_UNAVAILABLE', 'This dish is currently unavailable.');
    }

    const existing = group.items.find((i) => i.userId === userId && i.dishId === dish.id);
    const nextQty = (existing?.quantity ?? 0) + input.quantity;
    if (nextQty > 50) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_QUANTITY',
        'Quantity cannot exceed 50 per dish.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.groupOrderItem.update({
          where: { id: existing.id },
          data: {
            quantity: nextQty,
            ...(input.notes !== undefined ? { notes: input.notes.trim() || null } : {}),
          },
        });
      } else {
        await tx.groupOrderItem.create({
          data: {
            groupOrderId: group.id,
            userId,
            dishId: dish.id,
            quantity: input.quantity,
            notes: input.notes?.trim() ?? null,
          },
        });
      }
      // Invalidate any previous checkout preview whenever items change
      await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          checkoutConfirmationId: null,
          checkoutSnapshotHash: null,
          checkoutSnapshotJson: Prisma.DbNull,
          checkoutExpiresAt: null,
          checkoutHighValueConfirmed: false,
        },
      });
      return tx.groupOrder.findUniqueOrThrow({ where: { id: group.id }, include: groupInclude });
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(updated, userId);
  }

  async updateItem(
    userId: string,
    groupId: string,
    itemId: string,
    input: { quantity: number; notes?: string },
  ): Promise<GroupOrderDetailDto> {
    const group = await this.loadGroupForMember(groupId, userId);
    this.assertGroupMutable(group);

    const item = group.items.find((i) => i.id === itemId);
    if (!item) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ITEM_NOT_FOUND', 'Group item not found.');
    }
    if (item.userId !== userId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ITEM_NOT_OWNED',
        'You can only edit or remove your own items.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.quantity === 0) {
        await tx.groupOrderItem.delete({ where: { id: item.id } });
      } else {
        await tx.groupOrderItem.update({
          where: { id: item.id },
          data: {
            quantity: input.quantity,
            ...(input.notes !== undefined ? { notes: input.notes.trim() || null } : {}),
          },
        });
      }
      await tx.groupOrder.update({
        where: { id: group.id },
        data: {
          checkoutConfirmationId: null,
          checkoutSnapshotHash: null,
          checkoutSnapshotJson: Prisma.DbNull,
          checkoutExpiresAt: null,
          checkoutHighValueConfirmed: false,
        },
      });
      return tx.groupOrder.findUniqueOrThrow({ where: { id: group.id }, include: groupInclude });
    }, GROUP_TX_OPTIONS);

    return mapGroupDetail(updated, userId);
  }

  async removeItem(userId: string, groupId: string, itemId: string): Promise<GroupOrderDetailDto> {
    return this.updateItem(userId, groupId, itemId, { quantity: 0 });
  }

  async createCheckoutPreview(
    hostUserId: string,
    groupId: string,
    input: { addressId: string; couponCode?: string; paymentMethod: PaymentMethodDto },
    meta: RequestMeta,
    now = new Date(),
  ): Promise<GroupCheckoutPreviewDto> {
    const group = await this.loadGroupForMember(groupId, hostUserId);
    if (group.hostUserId !== hostUserId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ORGANIZER_ONLY',
        'Only the group organizer can preview or place the group order.',
      );
    }
    if (group.status === 'ORDERED') {
      throw new HttpError(
        409,
        'GROUP_ALREADY_ORDERED',
        'This group order has already been placed.',
      );
    }
    if (group.status === 'CANCELLED') {
      throw new HttpError(409, 'GROUP_CANCELLED', 'This group order has been cancelled.');
    }
    if (group.expiresAt && group.expiresAt <= now) {
      throw new HttpError(410, 'GROUP_EXPIRED', 'This group order has expired.');
    }
    if (group.items.length === 0) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'EMPTY_GROUP_CART',
        'Add at least one dish before checkout.',
      );
    }

    const restAvail = evaluateRestaurantAvailability(
      group.restaurant.id,
      group.restaurant.isOpen,
      group.restaurant.hours,
      now,
    );
    if (!restAvail.isOpen) {
      throw new HttpError(409, 'RESTAURANT_CLOSED', 'The group restaurant is currently closed.');
    }

    const unavailableDish = group.items.find((i) => !i.dish.isAvailable);
    if (unavailableDish) {
      throw new HttpError(
        409,
        'DISH_UNAVAILABLE',
        `Dish "${unavailableDish.dish.name}" is no longer available. Remove it before checkout.`,
      );
    }

    const address = await this.prisma.address.findFirst({
      where: { id: input.addressId, userId: hostUserId },
    });
    if (!address) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'ADDRESS_NOT_FOUND',
        'Delivery address not found.',
      );
    }

    const safetyWarnings = evaluateGroupParticipantWarnings(group);
    const allergenConflicts = safetyWarnings.filter((w) => w.severity === 'ALLERGEN_CONFLICT');
    if (allergenConflicts.length > 0) {
      const summary = allergenConflicts
        .map((c) => `${c.dishName} (${c.affectedUserName}: ${c.code})`)
        .join(', ');
      throw new HttpError(
        409,
        'PARTICIPANT_ALLERGEN_CONFLICT',
        `Cannot proceed to checkout due to participant allergy conflicts: ${summary}. Remove conflicting items first.`,
      );
    }

    const memberNames = new Map<string, string>();
    const participantTotals = new Map<string, { subtotalPaise: number; itemCount: number }>();
    for (const m of group.members) {
      memberNames.set(m.userId, displayNameFor(m));
      participantTotals.set(m.userId, { subtotalPaise: 0, itemCount: 0 });
    }

    // Aggregate items by dishId for authoritative order creation
    const dishAgg = new Map<
      string,
      {
        dishId: string;
        dishName: string;
        unitPriceRupees: number;
        unitPricePaise: number;
        quantity: number;
        lineTotalPaise: number;
        prepMinutes: number;
        notesParts: string[];
        contributors: Set<string>;
      }
    >();

    for (const item of group.items) {
      const unitPaise = rupeesToPaise(item.dish.price);
      const linePaise = unitPaise * item.quantity;
      const pStats = participantTotals.get(item.userId) ?? { subtotalPaise: 0, itemCount: 0 };
      participantTotals.set(item.userId, {
        subtotalPaise: pStats.subtotalPaise + linePaise,
        itemCount: pStats.itemCount + item.quantity,
      });

      const who = memberNames.get(item.userId) ?? 'Member';
      const noteText = item.notes ? `${who}: ${item.notes}` : null;
      const prev = dishAgg.get(item.dishId);
      if (prev) {
        prev.quantity += item.quantity;
        prev.lineTotalPaise += linePaise;
        if (noteText) prev.notesParts.push(noteText);
        prev.contributors.add(who);
      } else {
        dishAgg.set(item.dishId, {
          dishId: item.dishId,
          dishName: item.dish.name,
          unitPriceRupees: item.dish.price,
          unitPricePaise: unitPaise,
          quantity: item.quantity,
          lineTotalPaise: linePaise,
          prepMinutes: item.dish.prepMinutes,
          notesParts: noteText ? [noteText] : [],
          contributors: new Set([who]),
        });
      }
    }

    const aggregatedItems = [...dishAgg.values()];
    const rawSubtotalPaise = aggregatedItems.reduce((s, i) => s + i.lineTotalPaise, 0);

    let discountPaise = 0;
    let appliedCouponCode: string | null = null;
    if (input.couponCode?.trim()) {
      const normalized = input.couponCode.trim().toUpperCase();
      const coupon = await this.prisma.coupon.findUnique({ where: { code: normalized } });
      if (!coupon) {
        throw new HttpError(
          HTTP_STATUS.BAD_REQUEST,
          'INVALID_COUPON',
          'Coupon code was not found.',
        );
      }
      const userUses = await this.prisma.couponRedemption.count({
        where: { couponId: coupon.id, userId: hostUserId },
      });
      const evalRes = evaluateCoupon(coupon, rawSubtotalPaise, userUses, now);
      if (!evalRes.valid) {
        throw new HttpError(HTTP_STATUS.BAD_REQUEST, evalRes.code, evalRes.reason);
      }
      discountPaise = evalRes.discountPaise;
      appliedCouponCode = coupon.code;
    }

    const distanceKm =
      address.lat !== null && address.lng !== null
        ? Math.round(
            calculateDistanceKm(
              group.restaurant.lat,
              group.restaurant.lng,
              address.lat,
              address.lng,
            ) * 100,
          ) / 100
        : null;
    const maxPrep = aggregatedItems.reduce((m, i) => Math.max(m, i.prepMinutes), 15);
    const eta = distanceKm !== null ? estimateDelivery(distanceKm, maxPrep) : null;

    const pricing = calculatePricingBreakdown({
      items: aggregatedItems.map((i) => ({
        unitPriceRupees: i.unitPriceRupees,
        quantity: i.quantity,
      })),
      discountPaise,
      couponCode: appliedCouponCode,
      distanceKm,
      config: this.pricingConfig,
    });

    const confirmationId = generateConfirmationId();
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
    const requiresHighValueConfirmation = pricing.totalPaise > HIGH_VALUE_ORDER_THRESHOLD_PAISE;
    const groupFp = buildGroupFingerprint(
      group,
      address.id,
      appliedCouponCode,
      input.paymentMethod,
    );
    const snapshotHash = computeSnapshotHash({
      userId: hostUserId,
      cartFingerprint: groupFp,
      addressFingerprint: address.id,
      safetyFingerprint: 'group-checked',
      couponCode: appliedCouponCode,
      paymentMethod: input.paymentMethod,
      totalPaise: pricing.totalPaise,
    });

    const preview: GroupCheckoutPreviewDto = {
      groupOrderId: group.id,
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      requiresHighValueConfirmation,
      highValueConfirmed: false,
      highValueThresholdPaise: HIGH_VALUE_ORDER_THRESHOLD_PAISE,
      paymentMethod: input.paymentMethod,
      restaurant: {
        id: group.restaurant.id,
        name: group.restaurant.name,
        city: group.restaurant.city,
        cuisine: group.restaurant.cuisine,
        isCurrentlyOpen: restAvail.isOpen,
      },
      deliveryAddress: {
        id: address.id,
        label: address.label,
        line1: address.line1,
        line2: address.line2,
        landmark: address.landmark,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
        country: address.country,
        lat: address.lat,
        lng: address.lng,
      },
      participants: group.members.map((m) => {
        const stats = participantTotals.get(m.userId) ?? { subtotalPaise: 0, itemCount: 0 };
        return {
          userId: m.userId,
          displayName: memberNames.get(m.userId) ?? 'Member',
          role: m.role,
          subtotalPaise: stats.subtotalPaise,
          itemCount: stats.itemCount,
        };
      }),
      items: aggregatedItems.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        lineTotalPaise: i.lineTotalPaise,
        notes: i.notesParts.length > 0 ? i.notesParts.join(' | ').slice(0, 300) : null,
        contributors: [...i.contributors],
      })),
      pricing,
      estimatedDeliveryMinutes: eta?.estimatedDeliveryMinutes ?? maxPrep + 15,
      estimatedDistanceKm: distanceKm,
      safetyWarnings,
    };

    await this.prisma.groupOrder.update({
      where: { id: group.id },
      data: {
        checkoutConfirmationId: confirmationId,
        checkoutAddressId: address.id,
        checkoutCouponCode: appliedCouponCode,
        checkoutPaymentMethod: input.paymentMethod,
        checkoutSnapshotHash: snapshotHash,
        checkoutSnapshotJson: preview as unknown as Prisma.InputJsonValue,
        checkoutExpiresAt: expiresAt,
        checkoutHighValueConfirmed: false,
        checkoutTotalPaise: pricing.totalPaise,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId: hostUserId,
        action: 'GROUP_CHECKOUT_PREVIEW_CREATED',
        entityType: 'GroupOrder',
        entityId: group.id,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: { confirmationId, totalPaise: pricing.totalPaise, requiresHighValueConfirmation },
      },
    });

    return preview;
  }

  async confirmHighValue(
    hostUserId: string,
    groupId: string,
    confirmationId: string,
    meta: RequestMeta,
    now = new Date(),
  ): Promise<{ confirmationId: string; highValueConfirmed: true; expiresAt: string }> {
    const group = await this.loadGroupForMember(groupId, hostUserId);
    if (group.hostUserId !== hostUserId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ORGANIZER_ONLY',
        'Only the group organizer can confirm a high-value group order.',
      );
    }
    if (!group.checkoutConfirmationId || group.checkoutConfirmationId !== confirmationId) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'CONFIRMATION_NOT_FOUND',
        'Confirmation ID not found.',
      );
    }
    if (!group.checkoutExpiresAt || group.checkoutExpiresAt <= now) {
      throw new HttpError(410, 'CONFIRMATION_EXPIRED', 'Group checkout preview has expired.');
    }

    await this.prisma.groupOrder.update({
      where: { id: group.id },
      data: { checkoutHighValueConfirmed: true },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: hostUserId,
        action: 'GROUP_CHECKOUT_HIGH_VALUE_CONFIRMED',
        entityType: 'GroupOrder',
        entityId: group.id,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return {
      confirmationId,
      highValueConfirmed: true,
      expiresAt: group.checkoutExpiresAt.toISOString(),
    };
  }

  async placeGroupOrder(
    hostUserId: string,
    groupId: string,
    input: {
      confirmationId: string;
      explicitConfirm: boolean;
      highValueConfirmed?: boolean;
      idempotencyKey?: string;
      notes?: string;
    },
    meta: RequestMeta,
    now = new Date(),
  ): Promise<GroupPlaceOrderResultDto> {
    if (!input.explicitConfirm) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'EXPLICIT_CONFIRMATION_REQUIRED',
        'Group orders require explicit organizer confirmation (explicitConfirm: true).',
      );
    }

    if (input.idempotencyKey) {
      const existingOrder = await this.prisma.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: orderInclude,
      });
      if (existingOrder) {
        if (existingOrder.userId !== hostUserId) {
          throw new HttpError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key is already used.');
        }
        const group = await this.loadGroupForMember(groupId, hostUserId);
        return {
          groupOrder: mapGroupDetail(group, hostUserId, now),
          order: mapOrderDto(existingOrder),
          idempotentReplay: true,
        };
      }
    }

    const groupCheck = await this.loadGroupForMember(groupId, hostUserId);
    if (groupCheck.hostUserId !== hostUserId) {
      throw new HttpError(
        HTTP_STATUS.FORBIDDEN,
        'ORGANIZER_ONLY',
        'Only the group organizer can place the group order.',
      );
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const group = await tx.groupOrder.findUniqueOrThrow({
          where: { id: groupId },
          include: groupInclude,
        });
        if (group.status === 'ORDERED') {
          throw new HttpError(
            409,
            'GROUP_ALREADY_ORDERED',
            'This group order has already been placed.',
          );
        }
        if (group.status === 'CANCELLED') {
          throw new HttpError(409, 'GROUP_CANCELLED', 'This group order has been cancelled.');
        }
        if (
          !group.checkoutConfirmationId ||
          group.checkoutConfirmationId !== input.confirmationId
        ) {
          throw new HttpError(
            HTTP_STATUS.NOT_FOUND,
            'CONFIRMATION_NOT_FOUND',
            'Group confirmation ID not found.',
          );
        }
        if (!group.checkoutExpiresAt || group.checkoutExpiresAt <= now) {
          throw new HttpError(
            410,
            'CONFIRMATION_EXPIRED',
            'Group checkout confirmation expired. Generate a new preview.',
          );
        }

        const totalPaise = group.checkoutTotalPaise ?? 0;
        const requiresHighValue = totalPaise > HIGH_VALUE_ORDER_THRESHOLD_PAISE;
        if (requiresHighValue && (!group.checkoutHighValueConfirmed || !input.highValueConfirmed)) {
          throw new HttpError(
            409,
            'HIGH_VALUE_CONFIRMATION_REQUIRED',
            'Group orders exceeding ₹2,000 require separate high-value confirmation.',
          );
        }

        const paymentMethod = group.checkoutPaymentMethod ?? 'COD';
        const addressId = group.checkoutAddressId;
        if (!addressId) {
          throw new HttpError(
            409,
            'CONFIRMATION_INVALIDATED',
            'Missing checkout address snapshot.',
          );
        }
        const address = await tx.address.findFirst({
          where: { id: addressId, userId: hostUserId },
        });
        if (!address) {
          throw new HttpError(
            HTTP_STATUS.NOT_FOUND,
            'ADDRESS_NOT_FOUND',
            'Delivery address no longer exists.',
          );
        }

        const currentFp = buildGroupFingerprint(
          group,
          address.id,
          group.checkoutCouponCode,
          paymentMethod,
        );
        const expectedHash = computeSnapshotHash({
          userId: hostUserId,
          cartFingerprint: currentFp,
          addressFingerprint: address.id,
          safetyFingerprint: 'group-checked',
          couponCode: group.checkoutCouponCode,
          paymentMethod,
          totalPaise,
        });
        if (group.checkoutSnapshotHash !== expectedHash) {
          throw new HttpError(
            409,
            'CONFIRMATION_INVALIDATED',
            'Group items, participants, or dietary profiles changed after preview. Generate a new preview.',
          );
        }

        const restAvail = evaluateRestaurantAvailability(
          group.restaurant.id,
          group.restaurant.isOpen,
          group.restaurant.hours,
          now,
        );
        if (!restAvail.isOpen) {
          throw new HttpError(409, 'RESTAURANT_CLOSED', 'The group restaurant is now closed.');
        }

        const allergenConflicts = evaluateGroupParticipantWarnings(group).filter(
          (w) => w.severity === 'ALLERGEN_CONFLICT',
        );
        if (allergenConflicts.length > 0) {
          throw new HttpError(
            409,
            'PARTICIPANT_ALLERGEN_CONFLICT',
            'Participant allergy conflicts exist. Remove conflicting items and preview again.',
          );
        }

        const preview = group.checkoutSnapshotJson as unknown as GroupCheckoutPreviewDto;
        const orderNumber = `TGX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        const paymentInit = await this.paymentProvider.createPaymentIntent({
          orderId: orderNumber,
          method: paymentMethod,
          amountPaise: preview.pricing.totalPaise,
          currency: 'INR',
        });

        const couponRow = group.checkoutCouponCode
          ? await tx.coupon.findUnique({ where: { code: group.checkoutCouponCode } })
          : null;

        const createdOrder = await tx.order.create({
          data: {
            orderNumber,
            userId: hostUserId,
            restaurantId: group.restaurantId,
            deliveryAddressId: address.id,
            status: 'PLACED',
            subtotal: paiseToRupeesInteger(preview.pricing.subtotalPaise),
            discountAmount: paiseToRupeesInteger(preview.pricing.discountPaise),
            deliveryFee: paiseToRupeesInteger(preview.pricing.deliveryFeePaise),
            platformFee: paiseToRupeesInteger(preview.pricing.platformFeePaise),
            taxAmount: paiseToRupeesInteger(preview.pricing.taxPaise),
            totalAmount: paiseToRupeesInteger(preview.pricing.totalPaise),
            subtotalPaise: preview.pricing.subtotalPaise,
            discountPaise: preview.pricing.discountPaise,
            deliveryFeePaise: preview.pricing.deliveryFeePaise,
            platformFeePaise: preview.pricing.platformFeePaise,
            taxPaise: preview.pricing.taxPaise,
            totalPaise: preview.pricing.totalPaise,
            couponCode: preview.pricing.couponCode,
            idempotencyKey: input.idempotencyKey ?? null,
            currency: 'INR',
            estimatedPrepMinutes: preview.estimatedDeliveryMinutes
              ? Math.max(10, preview.estimatedDeliveryMinutes - 15)
              : 15,
            estimatedDeliveryMinutes: preview.estimatedDeliveryMinutes,
            deliveryAddressSnapshot: preview.deliveryAddress,
            pricingSnapshot: preview.pricing as unknown as Prisma.InputJsonValue,
            paymentMethod,
            paymentStatus: paymentInit.status,
            notes: input.notes?.trim() ?? `Group order (${group.code})`,
            items: {
              create: preview.items.map((i) => ({
                dishId: i.dishId,
                dishNameSnapshot: i.dishName,
                unitPrice: paiseToRupeesInteger(i.unitPricePaise),
                quantity: i.quantity,
                lineTotal: paiseToRupeesInteger(i.lineTotalPaise),
                unitPricePaise: i.unitPricePaise,
                lineTotalPaise: i.lineTotalPaise,
                notes: i.notes,
              })),
            },
            statusHistory: {
              create: {
                fromStatus: null,
                toStatus: 'PLACED',
                changedByUserId: hostUserId,
                reason: `Group order placed (${group.code})`,
              },
            },
            payment: {
              create: {
                method: paymentMethod,
                status: paymentInit.status,
                amountPaise: preview.pricing.totalPaise,
                currency: 'INR',
                provider: paymentInit.provider,
                externalReference: paymentInit.externalReference,
              },
            },
          },
          include: orderInclude,
        });

        if (couponRow && preview.pricing.discountPaise > 0) {
          await tx.couponRedemption.create({
            data: {
              couponId: couponRow.id,
              userId: hostUserId,
              orderId: createdOrder.id,
              discountPaise: preview.pricing.discountPaise,
            },
          });
          await tx.coupon.update({
            where: { id: couponRow.id },
            data: { totalUses: { increment: 1 } },
          });
        }

        const updatedGroup = await tx.groupOrder.update({
          where: { id: group.id },
          data: {
            status: 'ORDERED',
            orderId: createdOrder.id,
            checkoutConfirmationId: null,
            checkoutSnapshotHash: null,
            checkoutSnapshotJson: Prisma.DbNull,
            checkoutExpiresAt: null,
          },
          include: groupInclude,
        });

        await tx.auditLog.create({
          data: {
            actorUserId: hostUserId,
            action: 'GROUP_ORDER_PLACED',
            entityType: 'GroupOrder',
            entityId: group.id,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
            metadata: {
              orderId: createdOrder.id,
              orderNumber: createdOrder.orderNumber,
              participantCount: group.members.length,
              totalPaise: preview.pricing.totalPaise,
            },
          },
        });

        await createOrderLifecycleNotificationTx(tx, {
          userId: hostUserId,
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          toStatus: 'PLACED',
          restaurantName: createdOrder.restaurant.name,
        });

        return { updatedGroup, createdOrder };
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    this.onOrderChanged?.(hostUserId);
    return {
      groupOrder: mapGroupDetail(result.updatedGroup, hostUserId, now),
      order: mapOrderDto(result.createdOrder),
      idempotentReplay: false,
    };
  }
}
