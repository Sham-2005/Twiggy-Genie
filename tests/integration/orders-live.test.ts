import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@twiggy/database';
import type {
  AddressDto,
  ApiResponse,
  AuthResponse,
  CartDto,
  CheckoutPreviewDto,
  OrderDto,
  OrderTrackingDto,
} from '@twiggy/shared';
import { buildJwtConfig, buildPricingConfig, createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import {
  createPrismaAdminCommerceRepository,
  createPrismaCommerceRepository,
} from '../../apps/api/src/repositories/prisma-commerce-repository.js';
import { createPrismaRepositories } from '../../apps/api/src/repositories/prisma-repositories.js';
import { hashPassword } from '../../apps/api/src/security/password.js';
import { CartService } from '../../apps/api/src/services/cart.service.js';
import { CheckoutOrderService } from '../../apps/api/src/services/checkout-order.service.js';

const hasLiveDatabase = Boolean(process.env.DATABASE_URL && process.env.JWT_ACCESS_SECRET);

describe.skipIf(!hasLiveDatabase)('Phase 4 Live Cart, Checkout, Order & Security Tests', () => {
  const prisma = new PrismaClient();
  let server: Server;
  let baseUrl = '';

  const tag = crypto.randomBytes(5).toString('hex');
  const emailA = `p4-a-${tag}@twiggy.local`;
  const emailB = `p4-b-${tag}@twiggy.local`;
  const adminEmail = `p4-admin-${tag}@twiggy.local`;
  const password = `P4!TestPass#${tag}`;
  let tokenA = '';
  let tokenB = '';
  let adminToken = '';
  let addressAId = '';
  const couponCode = `P4SAVE${tag.toUpperCase()}`;

  const tempRestOpen = `P4RO_${tag}`.slice(0, 20);
  const tempRestClosed = `P4RC_${tag}`.slice(0, 20);
  const tempDish1 = `P4D1_${tag}`.slice(0, 20);
  const tempDish2 = `P4D2_${tag}`.slice(0, 20);
  const tempDishExpensive = `P4DX_${tag}`.slice(0, 20);
  const tempDishUnavailable = `P4DU_${tag}`.slice(0, 20);
  const tempDishOtherRest = `P4DO_${tag}`.slice(0, 20);

  beforeAll(async () => {
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
    });
    const commerceRepo = createPrismaCommerceRepository(prisma);
    const app = createApp(env, {
      repositories: createPrismaRepositories(prisma),
      commerceRepository: commerceRepo,
      adminCommerceRepository: createPrismaAdminCommerceRepository(prisma, commerceRepo),
      cartService: new CartService(prisma),
      checkoutOrderService: new CheckoutOrderService(prisma, buildPricingConfig(env)),
      jwtConfig: buildJwtConfig(env),
    });

    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;

    // Always-open 00:00-23:59 restaurant so tests are deterministic regardless of clock time
    const allDayHours = Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek,
      openTime: '00:00',
      closeTime: '23:59',
      closesNextDay: false,
      isClosed: false,
    }));

    await prisma.restaurant.create({
      data: {
        id: tempRestOpen,
        name: 'P4 Always Open Kitchen',
        city: 'Bengaluru',
        cuisine: 'Healthy',
        description: 'Test restaurant.',
        lat: 12.9716,
        lng: 77.5946,
        rating: 4.5,
        openHoursRaw: '00:00-23:59',
        isOpen: true,
        priceBand: 2,
        hours: { create: allDayHours },
      },
    });
    await prisma.restaurant.create({
      data: {
        id: tempRestClosed,
        name: 'P4 Closed Kitchen',
        city: 'Bengaluru',
        cuisine: 'Healthy',
        description: 'Closed test restaurant.',
        lat: 12.9716,
        lng: 77.5946,
        rating: 4.2,
        openHoursRaw: '00:00-23:59',
        isOpen: false,
        priceBand: 2,
        hours: { create: allDayHours },
      },
    });
    await prisma.dish.createMany({
      data: [
        {
          id: tempDish1,
          restaurantId: tempRestOpen,
          name: 'P4 Bowl One',
          vegType: 'VEG',
          jainFriendly: true,
          spiceLevel: 1,
          price: 200,
          prepMinutes: 15,
          rating: 4.5,
          isAvailable: true,
        },
        {
          id: tempDish2,
          restaurantId: tempRestOpen,
          name: 'P4 Bowl Two',
          vegType: 'VEG',
          jainFriendly: true,
          spiceLevel: 2,
          price: 300,
          prepMinutes: 20,
          rating: 4.6,
          isAvailable: true,
        },
        {
          id: tempDishExpensive,
          restaurantId: tempRestOpen,
          name: 'P4 Royal Feast',
          vegType: 'VEG',
          jainFriendly: true,
          spiceLevel: 2,
          price: 2500,
          prepMinutes: 25,
          rating: 4.8,
          isAvailable: true,
        },
        {
          id: tempDishUnavailable,
          restaurantId: tempRestOpen,
          name: 'P4 Sold Out Dish',
          vegType: 'VEG',
          jainFriendly: true,
          spiceLevel: 1,
          price: 150,
          prepMinutes: 10,
          rating: 4.0,
          isAvailable: false,
        },
        {
          id: tempDishOtherRest,
          restaurantId: tempRestClosed,
          name: 'P4 Other Rest Dish',
          vegType: 'VEG',
          jainFriendly: true,
          spiceLevel: 1,
          price: 180,
          prepMinutes: 12,
          rating: 4.1,
          isAvailable: true,
        },
      ],
    });

    const passwordHash = await hashPassword(password);
    await prisma.user.createMany({
      data: [
        { email: emailA, passwordHash, role: 'CUSTOMER' },
        { email: emailB, passwordHash, role: 'CUSTOMER' },
        { email: adminEmail, passwordHash, role: 'ADMIN' },
      ],
    });
    const users = await prisma.user.findMany({
      where: { email: { in: [emailA, emailB, adminEmail] } },
    });
    for (const u of users) {
      await prisma.userProfile.create({ data: { userId: u.id, fullName: u.email } });
    }

    const login = async (email: string) => {
      const res = (await (
        await fetch(`${baseUrl}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
      ).json()) as ApiResponse<AuthResponse>;
      return res.data?.tokens.accessToken ?? '';
    };
    tokenA = await login(emailA);
    tokenB = await login(emailB);
    adminToken = await login(adminEmail);

    const addrRes = (await (
      await fetch(`${baseUrl}/users/me/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          label: 'Home',
          line1: '100 Indiranagar',
          city: 'Bengaluru',
          lat: 12.9784,
          lng: 77.6408,
          isDefault: true,
        }),
      })
    ).json()) as ApiResponse<AddressDto>;
    addressAId = addrRes.data?.id ?? '';

    await prisma.coupon.create({
      data: {
        code: couponCode,
        description: 'Flat ₹50 off above ₹200',
        discountType: 'FIXED',
        discountValue: 5000,
        minOrderPaise: 20_000,
        maxUsesPerUser: 1,
        isActive: true,
      },
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await prisma.order.deleteMany({
        where: { restaurantId: { in: [tempRestOpen, tempRestClosed] } },
      });
      await prisma.coupon.deleteMany({ where: { code: couponCode } });
      await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB, adminEmail] } } });
      await prisma.dish.deleteMany({
        where: {
          id: {
            in: [tempDish1, tempDish2, tempDishExpensive, tempDishUnavailable, tempDishOtherRest],
          },
        },
      });
      await prisma.restaurant.deleteMany({ where: { id: { in: [tempRestOpen, tempRestClosed] } } });
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      await prisma.$disconnect();
    }
  }, 45_000);

  it('validates cart rules, unavailable dishes, closed restaurants, and cross-user isolation', async () => {
    // Unavailable dish rejected
    expect(
      (
        await fetch(`${baseUrl}/cart/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ dishId: tempDishUnavailable, quantity: 1 }),
        })
      ).status,
    ).toBe(409);

    // Closed restaurant dish rejected
    expect(
      (
        await fetch(`${baseUrl}/cart/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ dishId: tempDishOtherRest, quantity: 1 }),
        })
      ).status,
    ).toBe(409);

    // Add valid item for A (ignores any attempted client price field via strict Zod)
    const addBadPrice = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dishId: tempDish1, quantity: 1, price: 1 }),
    });
    expect(addBadPrice.status).toBe(400);

    const addRes = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dishId: tempDish1, quantity: 2 }),
    });
    expect(addRes.status).toBe(200);
    const cartA = ((await addRes.json()) as ApiResponse<CartDto>).data;
    expect(cartA?.subtotalPaise).toBe(40_000); // 2 * ₹200 = 40,000 paise
    const itemAId = cartA?.items[0]?.id ?? '';

    // Cross-user cart item tamper rejected (404)
    expect(
      (
        await fetch(`${baseUrl}/cart/items/${itemAId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
          body: JSON.stringify({ quantity: 10 }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/cart/items/${itemAId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status,
    ).toBe(404);
  }, 45_000);

  it('rejects stale/modified/expired/reused confirmations and handles concurrent order requests safely', async () => {
    // 1. Preview with coupon
    const prev1 = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, couponCode, paymentMethod: 'COD' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    const confId1 = prev1.data?.confirmationId ?? '';
    expect(prev1.data?.pricing.discountPaise).toBe(5000);

    // Modify cart after preview -> confirmation invalidated
    await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dishId: tempDish2, quantity: 1 }),
    });
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId1, explicitConfirm: true }),
        })
      ).status,
    ).toBe(409);

    // 2. Preview again, change price in DB -> rejected with 409
    const prev2 = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, paymentMethod: 'COD' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    const confId2 = prev2.data?.confirmationId ?? '';
    await prisma.dish.update({ where: { id: tempDish1 }, data: { price: 220 } });
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId2, explicitConfirm: true }),
        })
      ).status,
    ).toBe(409);
    await prisma.dish.update({ where: { id: tempDish1 }, data: { price: 200 } });

    // 3. Preview, force-expire confirmation -> 410
    const prev3 = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, paymentMethod: 'COD' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    const confId3 = prev3.data?.confirmationId ?? '';
    await prisma.checkoutConfirmation.update({
      where: { confirmationId: confId3 },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId3, explicitConfirm: true }),
        })
      ).status,
    ).toBe(410);

    // 4. Preview, modify address -> 409
    const prev4 = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, paymentMethod: 'COD' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    const confId4 = prev4.data?.confirmationId ?? '';
    await fetch(`${baseUrl}/users/me/addresses/${addressAId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ line1: '200 Koramangala' }),
    });
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId4, explicitConfirm: true }),
        })
      ).status,
    ).toBe(409);

    // 5. Valid preview + concurrent order requests -> exactly ONE succeeds (201), second fails (409)
    const prev5 = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, couponCode, paymentMethod: 'COD' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    const confId5 = prev5.data?.confirmationId ?? '';

    // explicitConfirm=false rejected
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId5, explicitConfirm: false }),
        })
      ).status,
    ).toBe(400);

    // Fire two concurrent requests with the same confirmationId
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ confirmationId: confId5, explicitConfirm: true }),
      }),
      fetch(`${baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ confirmationId: confId5, explicitConfirm: true }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    if (statuses[0] !== 201 || statuses[1] !== 409) {
      console.error('CONCURRENT_ORDER_BODY_1:', await r1.clone().text());
      console.error('CONCURRENT_ORDER_BODY_2:', await r2.clone().text());
    }
    expect(statuses).toEqual([201, 409]);

    const winnerBody = (await (r1.status === 201 ? r1 : r2).json()) as ApiResponse<OrderDto>;
    const orderId = winnerBody.data?.id ?? '';
    expect(winnerBody.data?.status).toBe('PLACED');

    // Cross-user order access & cancel blocked
    expect(
      (
        await fetch(`${baseUrl}/orders/${orderId}`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/orders/${orderId}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
          body: JSON.stringify({ reason: 'Unauthorized attempt' }),
        })
      ).status,
    ).toBe(404);

    // Customer cannot modify status directly
    expect(
      (
        await fetch(`${baseUrl}/admin/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ status: 'ACCEPTED' }),
        })
      ).status,
    ).toBe(403);

    // Order tracking returns simulated progress disclaimer
    const track = (await (
      await fetch(`${baseUrl}/orders/${orderId}/track`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      })
    ).json()) as ApiResponse<OrderTrackingDto>;
    expect(track.data?.isSimulatedProgress).toBe(true);
    expect(track.data?.timeline.length).toBeGreaterThanOrEqual(1);

    // Admin advances PLACED -> ACCEPTED -> PREPARING; invalid skip fails
    expect(
      (
        await fetch(`${baseUrl}/admin/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ status: 'DELIVERED' }),
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await fetch(`${baseUrl}/admin/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ status: 'ACCEPTED' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/admin/orders/${orderId}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ status: 'PREPARING' }),
        })
      ).status,
    ).toBe(200);

    // Customer cannot cancel once PREPARING
    expect(
      (
        await fetch(`${baseUrl}/orders/${orderId}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ reason: 'Changed mind late' }),
        })
      ).status,
    ).toBe(409);
  }, 90_000);

  it('requires secondary explicit confirmation for orders exceeding ₹2,000', async () => {
    await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dishId: tempDishExpensive, quantity: 1, replaceCart: true }),
    });

    const prev = (await (
      await fetch(`${baseUrl}/checkout/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ addressId: addressAId, paymentMethod: 'ONLINE_PLACEHOLDER' }),
      })
    ).json()) as ApiResponse<CheckoutPreviewDto>;
    expect(prev.data?.requiresHighValueConfirmation).toBe(true);
    const confId = prev.data?.confirmationId ?? '';

    // Blocked without high-value confirmation
    expect(
      (
        await fetch(`${baseUrl}/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId, explicitConfirm: true }),
        })
      ).status,
    ).toBe(400);

    // Secondary explicit confirm endpoint unlocks placement
    expect(
      (
        await fetch(`${baseUrl}/checkout/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ confirmationId: confId }),
        })
      ).status,
    ).toBe(200);

    const idemKey = `idem-${tag}-hv`;
    const placed = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ confirmationId: confId, explicitConfirm: true }),
    });
    expect(placed.status).toBe(201);
    const order = ((await placed.json()) as ApiResponse<OrderDto>).data;

    // Duplicate request with same Idempotency-Key returns same order (200)
    const replay = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ confirmationId: confId, explicitConfirm: true }),
    });
    expect(replay.status).toBe(200);
    const replayOrder = ((await replay.json()) as ApiResponse<OrderDto>).data;
    expect(replayOrder?.id).toBe(order?.id);
  }, 60_000);
});
