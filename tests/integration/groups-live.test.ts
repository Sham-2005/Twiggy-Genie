import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPrismaClient } from '@twiggy/database';
import type {
  ApiResponse,
  GroupCheckoutPreviewDto,
  GroupOrderDetailDto,
  GroupPlaceOrderResultDto,
  OrderTrackingDto,
} from '@twiggy/shared';
import { buildJwtConfig, buildPricingConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createPrismaCommerceRepository } from '../../apps/api/src/repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { signAccessToken } from '../../apps/api/src/security/jwt.js';
import { CartService } from '../../apps/api/src/services/cart.service.js';
import { CheckoutOrderService } from '../../apps/api/src/services/checkout-order.service.js';
import { GroupOrderService } from '../../apps/api/src/services/group-order.service.js';

const hasLiveDb = Boolean(
  process.env.DATABASE_URL && process.env.JWT_ACCESS_SECRET && process.env.JWT_REFRESH_SECRET,
);

async function apiJson<T>(
  baseUrl: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; body: ApiResponse<T> }> {
  const headers: Record<string, string> = {};
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const body = (await res.json()) as ApiResponse<T>;
  return { status: res.status, body };
}

describe.skipIf(!hasLiveDb)('Phase 9.3 Live Group Ordering & Delivery Tracking', () => {
  const prisma = getPrismaClient();
  const env = loadEnv();
  const pricingConfig = buildPricingConfig(env);
  const jwtConfig = buildJwtConfig(env);
  const app = createApp(env, {
    repositories: createPrismaRepositories(prisma),
    commerceRepository: createPrismaCommerceRepository(prisma),
    cartService: new CartService(prisma),
    checkoutOrderService: new CheckoutOrderService(prisma, pricingConfig),
    groupOrderService: new GroupOrderService(prisma, pricingConfig),
    jwtConfig,
  });

  let server: Server | null = null;
  let baseUrl = '';

  const tag = crypto.randomBytes(4).toString('hex');
  const createdUserIds: string[] = [];
  let hostToken = '';
  let guestToken = '';
  let outsiderToken = '';
  let hostId = '';
  let guestId = '';
  let hostAddressId = '';
  let openRestId = '';
  let safeDishId = '';
  let allergenDishId = '';
  let otherRestDishId = '';
  let groupId = '';
  let placedOrderId = '';
  let originalOpenFlag: boolean | null = null;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server?.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const createUser = async (label: string) => {
      const u = await prisma.user.create({
        data: {
          email: `grp-${label}-${tag}@test.local`,
          passwordHash: 'not-used-in-token-test',
          role: 'CUSTOMER',
          profile: {
            create: {
              fullName: `Group ${label}`,
              preferredCity: 'Bengaluru',
            },
          },
        },
      });
      createdUserIds.push(u.id);
      const token = await signAccessToken({ id: u.id, email: u.email, role: u.role }, jwtConfig);
      return { id: u.id, token };
    };

    const host = await createUser('Host');
    const guest = await createUser('Guest');
    const outsider = await createUser('Outsider');
    hostId = host.id;
    hostToken = host.token;
    guestId = guest.id;
    guestToken = guest.token;
    outsiderToken = outsider.token;

    const addr = await prisma.address.create({
      data: {
        userId: hostId,
        label: 'Office',
        line1: '100 MG Road',
        city: 'Bengaluru',
        lat: 12.9716,
        lng: 77.5946,
        isDefault: true,
      },
    });
    hostAddressId = addr.id;

    const candidates = await prisma.restaurant.findMany({
      where: {
        isOpen: true,
        hours: { some: { isClosed: false } },
        dishes: { some: { isAvailable: true, allergens: { some: {} } } },
      },
      include: {
        dishes: {
          where: { isAvailable: true },
          include: { allergens: { include: { allergy: true } } },
          take: 30,
        },
      },
      take: 15,
    });
    let picked: {
      rest: (typeof candidates)[number];
      withAllergen: (typeof candidates)[number]['dishes'][number];
      safeDish: (typeof candidates)[number]['dishes'][number];
      allergy: (typeof candidates)[number]['dishes'][number]['allergens'][number]['allergy'];
    } | null = null;
    for (const r of candidates) {
      for (const d of r.dishes) {
        const allergy = d.allergens[0]?.allergy;
        if (!allergy) continue;
        const safe = r.dishes.find(
          (other) =>
            other.id !== d.id && !other.allergens.some((a) => a.allergy.code === allergy.code),
        );
        if (safe) {
          picked = { rest: r, withAllergen: d, safeDish: safe, allergy };
          break;
        }
      }
      if (picked) break;
    }
    if (!picked) {
      throw new Error('No suitable restaurant with both conflicting and safe dishes found');
    }
    const { rest, withAllergen, safeDish: withoutSameAllergen, allergy: firstAllergy } = picked;
    openRestId = rest.id;
    originalOpenFlag = rest.isOpen;
    allergenDishId = withAllergen.id;
    safeDishId = withoutSameAllergen.id;

    const guestProfile = await prisma.userProfile.findUniqueOrThrow({ where: { userId: guestId } });
    await prisma.userAllergy.create({
      data: {
        userProfileId: guestProfile.id,
        allergyId: firstAllergy.id,
        severity: 'SEVERE',
      },
    });

    const otherDish = await prisma.dish.findFirst({
      where: { restaurantId: { not: openRestId }, isAvailable: true },
      select: { id: true },
    });
    otherRestDishId = otherDish?.id ?? '';

    const today = new Date().getUTCDay();
    await prisma.restaurantHour.upsert({
      where: { restaurantId_dayOfWeek: { restaurantId: openRestId, dayOfWeek: today } },
      update: { openTime: '00:00', closeTime: '23:59', isClosed: false, closesNextDay: false },
      create: {
        restaurantId: openRestId,
        dayOfWeek: today,
        openTime: '00:00',
        closeTime: '23:59',
        isClosed: false,
        closesNextDay: false,
      },
    });
  }, 60_000);

  afterAll(async () => {
    if (placedOrderId) {
      await prisma.order.deleteMany({ where: { id: placedOrderId } }).catch(() => undefined);
    }
    if (groupId) {
      await prisma.groupOrder.deleteMany({ where: { id: groupId } }).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { id: { in: createdUserIds } } })
        .catch(() => undefined);
    }
    if (originalOpenFlag !== null && openRestId) {
      await prisma.restaurant
        .update({ where: { id: openRestId }, data: { isOpen: originalOpenFlag } })
        .catch(() => undefined);
    }
    await new Promise<void>((resolve) => {
      if (!server) {
        resolve();
        return;
      }
      server.close(() => {
        resolve();
      });
    });
  }, 60_000);

  it('enforces auth, invite codes, isolation, cross-user protection, participant allergies, organizer checkout, idempotency, and tracking simulation', async () => {
    // 1. Unauthenticated blocked
    const unauthRes = await apiJson(baseUrl, '/api/v1/groups');
    expect(unauthRes.status).toBe(401);

    // 2. Host creates group
    const createRes = await apiJson<GroupOrderDetailDto>(baseUrl, '/api/v1/groups', {
      method: 'POST',
      token: hostToken,
      body: { restaurantId: openRestId, title: 'Live Test Lunch', maxParticipants: 4 },
    });
    expect(createRes.status).toBe(201);
    const createdGroup = createRes.body.data;
    expect(createdGroup).toBeDefined();
    groupId = createdGroup?.id ?? '';
    const inviteCode = createdGroup?.code ?? '';
    expect(inviteCode.length).toBe(8);

    // 3. Invalid invite code rejected
    const badJoin = await apiJson(baseUrl, '/api/v1/groups/join', {
      method: 'POST',
      token: guestToken,
      body: { code: 'ZZZZZZZZ' },
    });
    expect(badJoin.status).toBe(404);

    // 4. Outsider cannot read group
    const outsiderRead = await apiJson(baseUrl, `/api/v1/groups/${groupId}`, {
      token: outsiderToken,
    });
    expect(outsiderRead.status).toBe(404);

    // 5. Guest joins + duplicate join rejected
    const joinRes = await apiJson(baseUrl, '/api/v1/groups/join', {
      method: 'POST',
      token: guestToken,
      body: { code: inviteCode },
    });
    expect(joinRes.status).toBe(200);
    const dupJoin = await apiJson(baseUrl, '/api/v1/groups/join', {
      method: 'POST',
      token: guestToken,
      body: { code: inviteCode },
    });
    expect(dupJoin.status).toBe(409);

    // 6. Single-restaurant constraint enforced
    if (otherRestDishId) {
      const crossRest = await apiJson(baseUrl, `/api/v1/groups/${groupId}/items`, {
        method: 'POST',
        token: guestToken,
        body: { dishId: otherRestDishId, quantity: 1 },
      });
      expect(crossRest.status).toBe(409);
    }

    // 7. Host adds conflicting allergen dish (conflicts with Guest) -> preview BLOCKED
    const addConflict = await apiJson<GroupOrderDetailDto>(
      baseUrl,
      `/api/v1/groups/${groupId}/items`,
      {
        method: 'POST',
        token: hostToken,
        body: { dishId: allergenDishId, quantity: 1 },
      },
    );
    expect(addConflict.status).toBe(201);
    const conflictItemId = addConflict.body.data?.items[0]?.id ?? '';

    // Guest cannot edit Host item
    const crossEdit = await apiJson(baseUrl, `/api/v1/groups/${groupId}/items/${conflictItemId}`, {
      method: 'PATCH',
      token: guestToken,
      body: { quantity: 2 },
    });
    expect(crossEdit.status).toBe(403);

    const blockedPreview = await apiJson(baseUrl, `/api/v1/groups/${groupId}/checkout/preview`, {
      method: 'POST',
      token: hostToken,
      body: { addressId: hostAddressId, paymentMethod: 'COD' },
    });
    expect(blockedPreview.status).toBe(409);
    expect(blockedPreview.body.error?.code).toBe('PARTICIPANT_ALLERGEN_CONFLICT');

    // Remove conflicting item, add safe dish for both host and guest
    const delConflict = await apiJson(
      baseUrl,
      `/api/v1/groups/${groupId}/items/${conflictItemId}`,
      { method: 'DELETE', token: hostToken },
    );
    expect(delConflict.status).toBe(200);

    const addHost = await apiJson(baseUrl, `/api/v1/groups/${groupId}/items`, {
      method: 'POST',
      token: hostToken,
      body: { dishId: safeDishId, quantity: 1 },
    });
    expect(addHost.status).toBe(201);

    const addGuest = await apiJson(baseUrl, `/api/v1/groups/${groupId}/items`, {
      method: 'POST',
      token: guestToken,
      body: { dishId: safeDishId, quantity: 1 },
    });
    expect(addGuest.status).toBe(201);

    // 8. Guest CANNOT preview group order
    const guestPreview = await apiJson(baseUrl, `/api/v1/groups/${groupId}/checkout/preview`, {
      method: 'POST',
      token: guestToken,
      body: { addressId: hostAddressId, paymentMethod: 'COD' },
    });
    expect(guestPreview.status).toBe(403);

    // 9. Host previews, handles high-value confirmation if > ₹2,000, and places with idempotency
    const previewRes = await apiJson<GroupCheckoutPreviewDto>(
      baseUrl,
      `/api/v1/groups/${groupId}/checkout/preview`,
      {
        method: 'POST',
        token: hostToken,
        body: { addressId: hostAddressId, paymentMethod: 'COD' },
      },
    );
    expect(previewRes.status).toBe(200);
    const confirmationId = previewRes.body.data?.confirmationId ?? '';
    const needsHv = Boolean(previewRes.body.data?.requiresHighValueConfirmation);

    if (needsHv) {
      const hvRes = await apiJson(baseUrl, `/api/v1/groups/${groupId}/checkout/confirm`, {
        method: 'POST',
        token: hostToken,
        body: { confirmationId },
      });
      expect(hvRes.status).toBe(200);
    }

    const idemKey = `grp-live-${tag}`;
    const placeRes = await apiJson<GroupPlaceOrderResultDto>(
      baseUrl,
      `/api/v1/groups/${groupId}/checkout/place`,
      {
        method: 'POST',
        token: hostToken,
        body: {
          confirmationId,
          explicitConfirm: true,
          ...(needsHv ? { highValueConfirmed: true } : {}),
          idempotencyKey: idemKey,
        },
      },
    );
    expect(placeRes.status).toBe(201);
    placedOrderId = placeRes.body.data?.order.id ?? '';
    expect(placedOrderId.length).toBeGreaterThan(0);

    // Idempotent replay returns exact same order
    const replayRes = await apiJson<GroupPlaceOrderResultDto>(
      baseUrl,
      `/api/v1/groups/${groupId}/checkout/place`,
      {
        method: 'POST',
        token: hostToken,
        body: {
          confirmationId,
          explicitConfirm: true,
          ...(needsHv ? { highValueConfirmed: true } : {}),
          idempotencyKey: idemKey,
        },
      },
    );
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data?.idempotentReplay).toBe(true);
    expect(replayRes.body.data?.order.id).toBe(placedOrderId);

    // 10. Order tracking returns deterministic simulated delivery with rounded coords
    const trackRes = await apiJson<OrderTrackingDto>(
      baseUrl,
      `/api/v1/orders/${placedOrderId}/track`,
      { token: hostToken },
    );
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.data?.deliverySimulation?.isSimulated).toBe(true);
    expect(trackRes.body.data?.deliverySimulation?.movementState).toBe('AT_RESTAURANT');
    expect(trackRes.body.data?.deliverySimulation?.destinationLocation).toEqual({
      lat: 12.97,
      lng: 77.595,
    });

    // 11. Expired group invite code rejected (410 GROUP_EXPIRED)
    const expiredGroup = await prisma.groupOrder.create({
      data: {
        hostUserId: hostId,
        restaurantId: openRestId,
        code: `EXP${tag.toUpperCase().slice(0, 5)}`,
        status: 'OPEN',
        expiresAt: new Date(Date.now() - 60_000),
        members: { create: { userId: hostId, role: 'HOST' } },
      },
    });
    try {
      const expRes = await apiJson(baseUrl, '/api/v1/groups/join', {
        method: 'POST',
        token: guestToken,
        body: { code: expiredGroup.code },
      });
      expect(expRes.status).toBe(410);
      expect(expRes.body.error?.code).toBe('GROUP_EXPIRED');
    } finally {
      await prisma.groupOrder.delete({ where: { id: expiredGroup.id } }).catch(() => undefined);
    }
  }, 120_000);
});
