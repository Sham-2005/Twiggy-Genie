import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@twiggy/database';
import {
  HTTP_STATUS,
  type CheckoutPreviewDto,
  type CouponDto,
  type DietarySafetyWarning,
  type OrderDto,
  type OrderLifecycleStatus,
  type OrderTrackingDto,
  type PaginatedResponse,
  type PaymentMethodDto,
} from '@twiggy/shared';
import { evaluateRestaurantAvailability } from '../commerce/availability.js';
import {
  computeAddressFingerprint,
  computeCartFingerprint,
  computeSafetyFingerprint,
  computeSnapshotHash,
  generateConfirmationId,
} from '../commerce/confirmation-security.js';
import { evaluateCoupon } from '../commerce/coupons.js';
import { computeSimulatedDelivery } from '../commerce/delivery-simulation.js';
import { calculateDistanceKm, estimateDelivery } from '../commerce/geo.js';
import { canCustomerCancelOrder, canTransitionOrderStatus } from '../commerce/order-lifecycle.js';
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
import { createOrderLifecycleNotificationTx } from './notification.service.js';

export function evaluateSafetyWarnings(
  items: {
    dishId: string;
    dishName: string;
    vegType: 'VEG' | 'EGG' | 'NONVEG';
    jainFriendly: boolean;
    allergenCodes: string[];
  }[],
  dietaryCodes: string[],
  userAllergyCodes: Set<string>,
): DietarySafetyWarning[] {
  const warnings: DietarySafetyWarning[] = [];
  const wantsVeg = dietaryCodes.includes('veg') || dietaryCodes.includes('vegan');
  const wantsJain = dietaryCodes.includes('jain');
  const wantsEgg = dietaryCodes.includes('egg');

  for (const item of items) {
    if (wantsVeg && item.vegType !== 'VEG') {
      warnings.push({
        dishId: item.dishId,
        dishName: item.dishName,
        severity: 'WARNING',
        code: 'DIETARY_MISMATCH',
        reason: `Dish is classified as ${item.vegType}, which conflicts with your dietary preference.`,
      });
    } else if (wantsEgg && item.vegType === 'NONVEG') {
      warnings.push({
        dishId: item.dishId,
        dishName: item.dishName,
        severity: 'WARNING',
        code: 'DIETARY_MISMATCH',
        reason: 'Dish is NONVEG, which conflicts with your eggetarian preference.',
      });
    }
    if (wantsJain && !item.jainFriendly) {
      warnings.push({
        dishId: item.dishId,
        dishName: item.dishName,
        severity: 'WARNING',
        code: 'NOT_JAIN_FRIENDLY',
        reason: 'Dish is not marked as Jain-friendly in the catalog.',
      });
    }
    for (const code of item.allergenCodes) {
      if (userAllergyCodes.has(code)) {
        warnings.push({
          dishId: item.dishId,
          dishName: item.dishName,
          severity: 'ALLERGEN_CONFLICT',
          code: `ALLERGEN_${code.toUpperCase()}`,
          reason: `Dish contains catalog allergen "${code}" listed in your allergy profile.`,
        });
      }
    }
  }
  return warnings;
}

export const orderInclude = {
  restaurant: {
    select: { id: true, name: true, city: true, cuisine: true },
  },
  items: {
    orderBy: { id: 'asc' as const },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' as const },
  },
  payment: true,
} as const;

export type LoadedOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function mapOrderDto(order: LoadedOrder): OrderDto {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    restaurant: order.restaurant,
    deliveryAddress:
      order.deliveryAddressSnapshot &&
      typeof order.deliveryAddressSnapshot === 'object' &&
      !Array.isArray(order.deliveryAddressSnapshot)
        ? order.deliveryAddressSnapshot
        : null,
    items: order.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      dishName: item.dishNameSnapshot,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise || rupeesToPaise(item.unitPrice),
      lineTotalPaise: item.lineTotalPaise || rupeesToPaise(item.lineTotal),
      notes: item.notes,
    })),
    pricing: {
      currency: 'INR',
      subtotalPaise: order.subtotalPaise || rupeesToPaise(order.subtotal),
      discountPaise: order.discountPaise || rupeesToPaise(order.discountAmount),
      deliveryFeePaise: order.deliveryFeePaise || rupeesToPaise(order.deliveryFee),
      platformFeePaise: order.platformFeePaise || rupeesToPaise(order.platformFee),
      taxPaise: order.taxPaise || rupeesToPaise(order.taxAmount),
      totalPaise: order.totalPaise || rupeesToPaise(order.totalAmount),
      couponCode: order.couponCode,
    },
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    payment: order.payment
      ? {
          id: order.payment.id,
          method: order.payment.method,
          status: order.payment.status,
          amountPaise: order.payment.amountPaise,
          currency: 'INR',
          provider: order.payment.provider,
          externalReference: order.payment.externalReference,
          failureReason: order.payment.failureReason,
          updatedAt: order.payment.updatedAt.toISOString(),
        }
      : null,
    estimatedPrepMinutes: order.estimatedPrepMinutes,
    estimatedDeliveryMinutes: order.estimatedDeliveryMinutes,
    cancellationReason: order.cancellationReason,
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    notes: order.notes,
    idempotencyKey: order.idempotencyKey,
    statusHistory: order.statusHistory.map((h) => ({
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    })),
    placedAt: order.placedAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

function generateOrderNumber(): string {
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TGX-${stamp}-${rand}`;
}

export class CheckoutOrderService {
  private readonly paymentProvider: PaymentProvider;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly pricingConfig: PricingConfig,
    paymentProvider?: PaymentProvider,
    private readonly onOrderChanged?: (userId: string) => void,
  ) {
    this.paymentProvider = paymentProvider ?? new StubPaymentProvider();
  }

  private async loadSafetyProfile(tx: Prisma.TransactionClient | PrismaClient, userId: string) {
    const profile = await tx.userProfile.findUnique({
      where: { userId },
      select: {
        dietaryPreferences: {
          select: { dietaryPreference: { select: { code: true } } },
        },
        allergies: {
          select: { severity: true, allergy: { select: { code: true } } },
        },
      },
    });
    const dietaryCodes = profile?.dietaryPreferences.map((d) => d.dietaryPreference.code) ?? [];
    const allergies =
      profile?.allergies.map((a) => ({ code: a.allergy.code, severity: a.severity })) ?? [];
    return { dietaryCodes, allergies };
  }

  async createPreview(
    userId: string,
    input: {
      addressId: string;
      couponCode?: string;
      paymentMethod: PaymentMethodDto;
    },
    meta: RequestMeta,
    now: Date = new Date(),
  ): Promise<CheckoutPreviewDto> {
    const cart = await this.prisma.cart.findFirst({
      where: { userId, status: 'ACTIVE' },
      include: {
        restaurant: {
          select: {
            id: true,
            name: true,
            city: true,
            cuisine: true,
            lat: true,
            lng: true,
            isOpen: true,
            hours: {
              select: {
                dayOfWeek: true,
                openTime: true,
                closeTime: true,
                closesNextDay: true,
                isClosed: true,
              },
            },
          },
        },
        items: {
          orderBy: { createdAt: 'asc' },
          include: {
            dish: {
              select: {
                id: true,
                name: true,
                price: true,
                prepMinutes: true,
                isAvailable: true,
                vegType: true,
                jainFriendly: true,
                allergens: { select: { allergy: { select: { code: true } } } },
              },
            },
          },
        },
      },
    });

    if (!cart?.restaurant || cart.items.length === 0) {
      throw new HttpError(400, 'EMPTY_CART', 'Your cart is empty.');
    }
    const previewRestaurant = cart.restaurant;

    const restAvail = evaluateRestaurantAvailability(
      cart.restaurant.id,
      cart.restaurant.isOpen,
      cart.restaurant.hours,
      now,
    );
    if (!restAvail.isOpen) {
      throw new HttpError(409, 'RESTAURANT_CLOSED', 'Restaurant is currently closed.', {
        reason: restAvail.reason,
      });
    }

    const unavailable = cart.items.filter((i) => !i.dish.isAvailable);
    if (unavailable.length > 0) {
      throw new HttpError(
        409,
        'DISH_UNAVAILABLE',
        'One or more dishes in your cart are currently unavailable.',
        { dishIds: unavailable.map((i) => i.dish.id) },
      );
    }

    const address = await this.prisma.address.findFirst({
      where: { id: input.addressId, userId },
    });
    if (!address) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'ADDRESS_NOT_FOUND',
        'Delivery address not found.',
      );
    }

    const safety = await this.loadSafetyProfile(this.prisma, userId);
    const safetyWarnings = evaluateSafetyWarnings(
      cart.items.map((i) => ({
        dishId: i.dish.id,
        dishName: i.dish.name,
        vegType: i.dish.vegType,
        jainFriendly: i.dish.jainFriendly,
        allergenCodes: i.dish.allergens.map((a) => a.allergy.code),
      })),
      safety.dietaryCodes,
      new Set(safety.allergies.map((a) => a.code)),
    );

    const distanceKm =
      address.lat !== null && address.lng !== null
        ? calculateDistanceKm(address.lat, address.lng, cart.restaurant.lat, cart.restaurant.lng)
        : null;
    const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
    const eta = distanceKm !== null ? estimateDelivery(maxPrep, distanceKm) : null;

    const pricedLines = cart.items.map((i) => ({
      unitPriceRupees: i.dish.price,
      quantity: i.quantity,
    }));
    const rawSubtotalPaise = pricedLines.reduce(
      (sum, l) => sum + rupeesToPaise(l.unitPriceRupees) * l.quantity,
      0,
    );

    let discountPaise = 0;
    let appliedCouponCode: string | null = null;
    if (input.couponCode) {
      const normalizedCode = input.couponCode.trim().toUpperCase();
      const coupon = await this.prisma.coupon.findUnique({ where: { code: normalizedCode } });
      if (!coupon) {
        throw new HttpError(HTTP_STATUS.BAD_REQUEST, 'INVALID_COUPON', 'Coupon code not found.');
      }
      const userUsage = await this.prisma.couponRedemption.count({
        where: { couponId: coupon.id, userId },
      });
      const evalResult = evaluateCoupon(coupon, rawSubtotalPaise, userUsage, now);
      if (!evalResult.valid) {
        throw new HttpError(HTTP_STATUS.BAD_REQUEST, evalResult.code, evalResult.reason);
      }
      discountPaise = evalResult.discountPaise;
      appliedCouponCode = evalResult.code;
    }

    const pricing = calculatePricingBreakdown({
      items: pricedLines,
      discountPaise,
      couponCode: appliedCouponCode,
      distanceKm,
      config: this.pricingConfig,
    });

    const itemsSnapshot = cart.items.map((i) => {
      const unitPricePaise = rupeesToPaise(i.dish.price);
      return {
        dishId: i.dish.id,
        dishName: i.dish.name,
        quantity: i.quantity,
        unitPricePaise,
        lineTotalPaise: unitPricePaise * i.quantity,
        notes: i.notes,
      };
    });

    const cartFingerprint = computeCartFingerprint({
      cartId: cart.id,
      restaurantId: cart.restaurant.id,
      items: itemsSnapshot.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
        notes: i.notes,
      })),
    });
    const addressFingerprint = computeAddressFingerprint(address);
    const safetyFingerprint = computeSafetyFingerprint(safety);
    const snapshotHash = computeSnapshotHash({
      userId,
      cartFingerprint,
      addressFingerprint,
      safetyFingerprint,
      couponCode: appliedCouponCode,
      paymentMethod: input.paymentMethod,
      totalPaise: pricing.totalPaise,
    });

    const requiresHighValueConfirmation = pricing.totalPaise > HIGH_VALUE_ORDER_THRESHOLD_PAISE;
    const confirmationId = generateConfirmationId();
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

    const preview: CheckoutPreviewDto = {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      requiresHighValueConfirmation,
      highValueConfirmed: false,
      highValueThresholdPaise: HIGH_VALUE_ORDER_THRESHOLD_PAISE,
      paymentMethod: input.paymentMethod,
      restaurant: {
        id: cart.restaurant.id,
        name: cart.restaurant.name,
        city: cart.restaurant.city,
        cuisine: cart.restaurant.cuisine,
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
      items: itemsSnapshot,
      pricing,
      estimatedDeliveryMinutes: eta?.estimatedDeliveryMinutes ?? maxPrep + 15,
      estimatedDistanceKm: distanceKm,
      safetyWarnings,
    };

    await this.prisma.$transaction(
      async (tx) => {
        await tx.checkoutConfirmation.updateMany({
          where: { cartId: cart.id, userId, status: 'PENDING' },
          data: { status: 'REJECTED' },
        });
        await tx.checkoutConfirmation.create({
          data: {
            confirmationId,
            userId,
            cartId: cart.id,
            restaurantId: previewRestaurant.id,
            addressId: address.id,
            couponCode: appliedCouponCode,
            paymentMethod: input.paymentMethod,
            cartFingerprint,
            addressFingerprint,
            safetyFingerprint,
            snapshotHash,
            subtotalPaise: pricing.subtotalPaise,
            discountPaise: pricing.discountPaise,
            taxPaise: pricing.taxPaise,
            deliveryFeePaise: pricing.deliveryFeePaise,
            platformFeePaise: pricing.platformFeePaise,
            totalPaise: pricing.totalPaise,
            requiresHighValueConfirmation,
            highValueConfirmed: false,
            snapshotJson: preview as unknown as Prisma.InputJsonValue,
            status: 'PENDING',
            expiresAt,
          },
        });
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: 'CHECKOUT_PREVIEW_CREATED',
            entityType: 'CheckoutConfirmation',
            entityId: confirmationId,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
            metadata: { totalPaise: pricing.totalPaise, requiresHighValueConfirmation },
          },
        });
      },
      { timeout: 20_000, maxWait: 10_000 },
    );

    return preview;
  }

  async confirmHighValue(
    userId: string,
    confirmationId: string,
    meta: RequestMeta,
    now: Date = new Date(),
  ): Promise<{ confirmationId: string; highValueConfirmed: true; expiresAt: string }> {
    const conf = await this.prisma.checkoutConfirmation.findFirst({
      where: { confirmationId, userId },
    });
    if (!conf) {
      throw new HttpError(
        HTTP_STATUS.NOT_FOUND,
        'CONFIRMATION_NOT_FOUND',
        'Confirmation ID not found.',
      );
    }
    if (conf.status !== 'PENDING' || conf.usedAt) {
      throw new HttpError(409, 'CONFIRMATION_ALREADY_USED', 'Confirmation is no longer valid.');
    }
    if (conf.expiresAt <= now) {
      await this.prisma.checkoutConfirmation.update({
        where: { id: conf.id },
        data: { status: 'EXPIRED' },
      });
      throw new HttpError(410, 'CONFIRMATION_EXPIRED', 'Checkout confirmation has expired.');
    }

    await this.prisma.checkoutConfirmation.update({
      where: { id: conf.id },
      data: { highValueConfirmed: true },
    });
    await this.prisma.auditLog.create({
      data: {
        actorUserId: userId,
        action: 'CHECKOUT_HIGH_VALUE_CONFIRMED',
        entityType: 'CheckoutConfirmation',
        entityId: confirmationId,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return {
      confirmationId,
      highValueConfirmed: true,
      expiresAt: conf.expiresAt.toISOString(),
    };
  }

  async placeOrder(
    userId: string,
    input: {
      confirmationId: string;
      explicitConfirm: boolean;
      highValueConfirmed?: boolean;
      idempotencyKey?: string;
      notes?: string | null;
    },
    meta: RequestMeta,
    now: Date = new Date(),
  ): Promise<{ order: OrderDto; idempotentReplay: boolean }> {
    if (!input.explicitConfirm) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'EXPLICIT_CONFIRMATION_REQUIRED',
        'Orders require explicit user confirmation (explicitConfirm: true).',
      );
    }

    // Idempotency replay check before opening transaction
    if (input.idempotencyKey) {
      const existing = await this.prisma.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: orderInclude,
      });
      if (existing) {
        if (existing.userId !== userId) {
          throw new HttpError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key is already used.');
        }
        return { order: mapOrderDto(existing), idempotentReplay: true };
      }
    }

    const staleRef: { id: string | null } = { id: null };

    try {
      const order = await this.prisma.$transaction(
        async (tx) => {
          const conf = await tx.checkoutConfirmation.findFirst({
            where: { confirmationId: input.confirmationId, userId },
          });
          if (!conf) {
            throw new HttpError(
              HTTP_STATUS.NOT_FOUND,
              'CONFIRMATION_NOT_FOUND',
              'Checkout confirmation not found.',
            );
          }
          if (conf.status === 'CONFIRMED' || conf.usedAt !== null) {
            throw new HttpError(
              409,
              'CONFIRMATION_ALREADY_USED',
              'Checkout confirmation has already been used.',
            );
          }
          if (conf.status === 'REJECTED') {
            throw new HttpError(
              409,
              'CONFIRMATION_INVALIDATED',
              'Checkout confirmation was invalidated due to a cart or profile change.',
            );
          }
          if (conf.status === 'EXPIRED' || conf.expiresAt <= now) {
            throw new HttpError(
              410,
              'CONFIRMATION_EXPIRED',
              'Checkout confirmation has expired. Please generate a new order preview.',
            );
          }

          // High-value (> ₹2,000) additional explicit confirmation check
          if (
            conf.requiresHighValueConfirmation &&
            !conf.highValueConfirmed &&
            input.highValueConfirmed !== true
          ) {
            throw new HttpError(
              HTTP_STATUS.BAD_REQUEST,
              'HIGH_VALUE_CONFIRMATION_REQUIRED',
              'Orders exceeding ₹2,000 require an additional explicit high-value confirmation.',
              { totalPaise: conf.totalPaise, thresholdPaise: HIGH_VALUE_ORDER_THRESHOLD_PAISE },
            );
          }

          // Atomic single-use claim prevents concurrent replay attacks.
          const claimed = await tx.checkoutConfirmation.updateMany({
            where: {
              id: conf.id,
              userId,
              status: 'PENDING',
              usedAt: null,
              expiresAt: { gt: now },
            },
            data: { status: 'CONFIRMED', usedAt: now },
          });
          if (claimed.count !== 1) {
            throw new HttpError(
              409,
              'CONFIRMATION_ALREADY_USED',
              'Checkout confirmation has already been redeemed or invalidated.',
            );
          }

          // Re-validate cart, dishes, restaurant, address, and safety profile
          const cart = await tx.cart.findFirst({
            where: { id: conf.cartId, userId, status: 'ACTIVE' },
            include: {
              restaurant: {
                select: {
                  id: true,
                  name: true,
                  city: true,
                  cuisine: true,
                  lat: true,
                  lng: true,
                  isOpen: true,
                  hours: {
                    select: {
                      dayOfWeek: true,
                      openTime: true,
                      closeTime: true,
                      closesNextDay: true,
                      isClosed: true,
                    },
                  },
                },
              },
              items: {
                orderBy: { createdAt: 'asc' },
                include: {
                  dish: {
                    select: {
                      id: true,
                      name: true,
                      price: true,
                      prepMinutes: true,
                      isAvailable: true,
                    },
                  },
                },
              },
            },
          });

          if (!cart?.restaurant || cart.items.length === 0) {
            staleRef.id = conf.id;
            throw new HttpError(409, 'CONFIRMATION_STALE', 'Cart is empty or no longer active.');
          }

          const restAvail = evaluateRestaurantAvailability(
            cart.restaurant.id,
            cart.restaurant.isOpen,
            cart.restaurant.hours,
            now,
          );
          if (!restAvail.isOpen) {
            throw new HttpError(409, 'RESTAURANT_CLOSED', 'Restaurant is currently closed.', {
              reason: restAvail.reason,
            });
          }

          const unavailable = cart.items.filter((i) => !i.dish.isAvailable);
          if (unavailable.length > 0) {
            throw new HttpError(
              409,
              'DISH_UNAVAILABLE',
              'One or more dishes are no longer available.',
              { dishIds: unavailable.map((i) => i.dish.id) },
            );
          }

          const address = await tx.address.findFirst({
            where: { id: conf.addressId, userId },
          });
          if (!address) {
            staleRef.id = conf.id;
            throw new HttpError(
              409,
              'CONFIRMATION_STALE',
              'Delivery address was removed after preview.',
            );
          }

          const safety = await this.loadSafetyProfile(tx, userId);

          const currentItems = cart.items.map((i) => {
            const unitPricePaise = rupeesToPaise(i.dish.price);
            return {
              dishId: i.dish.id,
              dishName: i.dish.name,
              quantity: i.quantity,
              unitPricePaise,
              lineTotalPaise: unitPricePaise * i.quantity,
              unitPriceRupees: i.dish.price,
              prepMinutes: i.dish.prepMinutes,
              notes: i.notes,
            };
          });

          const currentCartFp = computeCartFingerprint({
            cartId: cart.id,
            restaurantId: cart.restaurant.id,
            items: currentItems.map((i) => ({
              dishId: i.dishId,
              quantity: i.quantity,
              unitPricePaise: i.unitPricePaise,
              notes: i.notes,
            })),
          });
          const currentAddrFp = computeAddressFingerprint(address);
          const currentSafetyFp = computeSafetyFingerprint(safety);

          if (
            currentCartFp !== conf.cartFingerprint ||
            currentAddrFp !== conf.addressFingerprint ||
            currentSafetyFp !== conf.safetyFingerprint
          ) {
            staleRef.id = conf.id;
            throw new HttpError(
              409,
              'CONFIRMATION_STALE',
              'Cart items, prices, delivery address, or safety preferences changed since preview. Please generate a new preview.',
            );
          }

          // Re-validate coupon atomically
          const distanceKm =
            address.lat !== null && address.lng !== null
              ? calculateDistanceKm(
                  address.lat,
                  address.lng,
                  cart.restaurant.lat,
                  cart.restaurant.lng,
                )
              : null;
          const maxPrep = Math.max(...currentItems.map((i) => i.prepMinutes));
          const eta = distanceKm !== null ? estimateDelivery(maxPrep, distanceKm) : null;
          const rawSubtotalPaise = currentItems.reduce((s, i) => s + i.lineTotalPaise, 0);

          let discountPaise = 0;
          let couponRecordId: string | null = null;
          if (conf.couponCode) {
            const coupon = await tx.coupon.findUnique({ where: { code: conf.couponCode } });
            if (!coupon) {
              throw new HttpError(409, 'INVALID_COUPON', 'Applied coupon is no longer valid.');
            }
            const userUsage = await tx.couponRedemption.count({
              where: { couponId: coupon.id, userId },
            });
            const evalResult = evaluateCoupon(coupon, rawSubtotalPaise, userUsage, now);
            if (!evalResult.valid) {
              throw new HttpError(409, evalResult.code, evalResult.reason);
            }
            discountPaise = evalResult.discountPaise;
            couponRecordId = coupon.id;

            // Atomically enforce global usage limit
            const updatedCoupon = await tx.coupon.updateMany({
              where:
                coupon.maxTotalUses !== null
                  ? { id: coupon.id, totalUses: { lt: coupon.maxTotalUses } }
                  : { id: coupon.id },
              data: { totalUses: { increment: 1 } },
            });
            if (updatedCoupon.count !== 1) {
              throw new HttpError(409, 'COUPON_EXHAUSTED', 'Coupon usage limit was just reached.');
            }
          }

          const pricing = calculatePricingBreakdown({
            items: currentItems.map((i) => ({
              unitPriceRupees: i.unitPriceRupees,
              quantity: i.quantity,
            })),
            discountPaise,
            couponCode: conf.couponCode,
            distanceKm,
            config: this.pricingConfig,
          });

          if (pricing.totalPaise !== conf.totalPaise) {
            staleRef.id = conf.id;
            throw new HttpError(
              409,
              'PRICE_CHANGED',
              'Order pricing changed since preview. Please preview again.',
            );
          }

          const addressSnapshot = {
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
          };

          const orderId = crypto.randomUUID();
          const paymentIntent = await this.paymentProvider.createPaymentIntent({
            orderId,
            method: conf.paymentMethod,
            amountPaise: pricing.totalPaise,
            currency: 'INR',
          });

          const createdOrder = await tx.order.create({
            data: {
              id: orderId,
              orderNumber: generateOrderNumber(),
              userId,
              restaurantId: cart.restaurant.id,
              deliveryAddressId: address.id,
              status: 'PLACED',
              subtotal: paiseToRupeesInteger(pricing.subtotalPaise),
              discountAmount: paiseToRupeesInteger(pricing.discountPaise),
              deliveryFee: paiseToRupeesInteger(pricing.deliveryFeePaise),
              platformFee: paiseToRupeesInteger(pricing.platformFeePaise),
              taxAmount: paiseToRupeesInteger(pricing.taxPaise),
              totalAmount: paiseToRupeesInteger(pricing.totalPaise),
              subtotalPaise: pricing.subtotalPaise,
              discountPaise: pricing.discountPaise,
              deliveryFeePaise: pricing.deliveryFeePaise,
              platformFeePaise: pricing.platformFeePaise,
              taxPaise: pricing.taxPaise,
              totalPaise: pricing.totalPaise,
              couponCode: pricing.couponCode,
              idempotencyKey: input.idempotencyKey ?? null,
              currency: 'INR',
              estimatedPrepMinutes: maxPrep,
              estimatedDeliveryMinutes: eta?.estimatedDeliveryMinutes ?? maxPrep + 15,
              deliveryAddressSnapshot: addressSnapshot,
              pricingSnapshot: pricing as unknown as Prisma.InputJsonValue,
              paymentMethod: conf.paymentMethod,
              paymentStatus: paymentIntent.status,
              notes: input.notes ?? null,
              items: {
                create: currentItems.map((i) => ({
                  dishId: i.dishId,
                  dishNameSnapshot: i.dishName,
                  unitPrice: i.unitPriceRupees,
                  quantity: i.quantity,
                  lineTotal: i.unitPriceRupees * i.quantity,
                  unitPricePaise: i.unitPricePaise,
                  lineTotalPaise: i.lineTotalPaise,
                  notes: i.notes,
                })),
              },
              statusHistory: {
                create: {
                  fromStatus: null,
                  toStatus: 'PLACED',
                  changedByUserId: userId,
                  reason: 'Order placed with explicit user confirmation.',
                },
              },
              payment: {
                create: {
                  method: conf.paymentMethod,
                  status: paymentIntent.status,
                  amountPaise: pricing.totalPaise,
                  currency: 'INR',
                  provider: paymentIntent.provider,
                  externalReference: paymentIntent.externalReference,
                  failureReason: paymentIntent.failureReason,
                },
              },
            },
            include: orderInclude,
          });

          if (couponRecordId) {
            await tx.couponRedemption.create({
              data: {
                couponId: couponRecordId,
                userId,
                orderId: createdOrder.id,
                discountPaise: pricing.discountPaise,
              },
            });
          }

          await tx.checkoutConfirmation.update({
            where: { id: conf.id },
            data: {
              orderId: createdOrder.id,
              highValueConfirmed: conf.highValueConfirmed || input.highValueConfirmed === true,
            },
          });

          await tx.cart.update({
            where: { id: cart.id },
            data: { status: 'CHECKED_OUT' },
          });

          await tx.auditLog.create({
            data: {
              actorUserId: userId,
              action: 'ORDER_PLACED',
              entityType: 'Order',
              entityId: createdOrder.id,
              ipAddress: meta.ipAddress ?? null,
              userAgent: meta.userAgent ?? null,
              metadata: {
                orderNumber: createdOrder.orderNumber,
                totalPaise: pricing.totalPaise,
                paymentMethod: conf.paymentMethod,
              },
            },
          });

          await createOrderLifecycleNotificationTx(tx, {
            userId,
            orderId: createdOrder.id,
            orderNumber: createdOrder.orderNumber,
            toStatus: 'PLACED',
            restaurantName: createdOrder.restaurant.name,
          });

          return createdOrder;
        },
        { timeout: 30_000, maxWait: 10_000 },
      );

      this.onOrderChanged?.(userId);
      return { order: mapOrderDto(order), idempotentReplay: false };
    } catch (error) {
      if (staleRef.id) {
        await this.prisma.checkoutConfirmation
          .update({
            where: { id: staleRef.id },
            data: { status: 'REJECTED' },
          })
          .catch(() => undefined);
      }
      // Handle unique idempotency key race cleanly
      if (
        input.idempotencyKey &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.order.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: orderInclude,
        });
        if (existing?.userId === userId) {
          return { order: mapOrderDto(existing), idempotentReplay: true };
        }
      }
      throw error;
    }
  }

  async listOrders(
    userId: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResponse<OrderDto>> {
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({
        where: { userId },
        orderBy: { placedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: orderInclude,
      }),
      this.prisma.order.count({ where: { userId } }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items: rows.map(mapOrderDto),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  async getOrder(userId: string, orderId: string): Promise<OrderDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: orderInclude,
    });
    if (!order) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    return mapOrderDto(order);
  }

  async trackOrder(userId: string, orderId: string): Promise<OrderTrackingDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        ...orderInclude,
        restaurant: {
          select: { id: true, name: true, city: true, cuisine: true, lat: true, lng: true },
        },
      },
    });
    if (!order) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found.');
    }

    const timeline = order.statusHistory.map((h) => ({
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      reason: h.reason,
      createdAt: h.createdAt.toISOString(),
    }));

    const deliverySimulation = computeSimulatedDelivery({
      orderId: order.id,
      status: order.status,
      restaurantLat: order.restaurant.lat,
      restaurantLng: order.restaurant.lng,
      deliveryAddressSnapshot: order.deliveryAddressSnapshot,
      estimatedPrepMinutes: order.estimatedPrepMinutes,
      estimatedDeliveryMinutes: order.estimatedDeliveryMinutes,
      statusHistory: timeline,
    });

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      isSimulatedProgress: true,
      trackingDisclaimer:
        'Delivery progress and ETA are simulated from order status transitions and distance estimates; no live GPS tracking is used.',
      estimatedDeliveryMinutes: order.estimatedDeliveryMinutes,
      restaurant: {
        id: order.restaurant.id,
        name: order.restaurant.name,
        city: order.restaurant.city,
        cuisine: order.restaurant.cuisine,
      },
      items: order.items.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishNameSnapshot,
        quantity: i.quantity,
      })),
      timeline,
      paymentStatus: order.paymentStatus,
      canCancel: canCustomerCancelOrder(order.status),
      deliverySimulation,
    };
  }

  async cancelOrder(
    userId: string,
    orderId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<OrderDto> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { payment: true },
    });
    if (!order) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    if (!canCustomerCancelOrder(order.status)) {
      throw new HttpError(
        409,
        'ORDER_NOT_CANCELLABLE',
        `Orders in status "${order.status}" cannot be cancelled by the customer.`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextPaymentStatus =
        order.paymentStatus === 'SUCCEEDED'
          ? await this.paymentProvider.refundPayment(
              order.payment?.externalReference ?? null,
              order.totalPaise,
            )
          : order.paymentStatus;

      const row = await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'CANCELLED',
          cancellationReason: reason,
          cancelledAt: new Date(),
          paymentStatus: nextPaymentStatus,
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: 'CANCELLED',
              changedByUserId: userId,
              reason,
            },
          },
        },
        include: orderInclude,
      });

      if (order.payment && nextPaymentStatus !== order.payment.status) {
        await tx.payment.update({
          where: { id: order.payment.id },
          data: { status: nextPaymentStatus },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          action: 'ORDER_CANCELLED',
          entityType: 'Order',
          entityId: order.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { fromStatus: order.status, reason },
        },
      });

      await createOrderLifecycleNotificationTx(tx, {
        userId,
        orderId: row.id,
        orderNumber: row.orderNumber,
        toStatus: 'CANCELLED',
        restaurantName: row.restaurant.name,
      });

      return row;
    });

    this.onOrderChanged?.(userId);
    return mapOrderDto(updated);
  }

  async adminUpdateOrderStatus(
    actorUserId: string,
    orderId: string,
    toStatus: OrderLifecycleStatus,
    reason: string | undefined,
    meta: RequestMeta,
  ): Promise<OrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: true },
    });
    if (!order) {
      throw new HttpError(HTTP_STATUS.NOT_FOUND, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    if (!canTransitionOrderStatus(order.status, toStatus)) {
      throw new HttpError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition order from "${order.status}" to "${toStatus}".`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextPaymentStatus =
        toStatus === 'CANCELLED' && order.paymentStatus === 'SUCCEEDED'
          ? await this.paymentProvider.refundPayment(
              order.payment?.externalReference ?? null,
              order.totalPaise,
            )
          : order.paymentStatus;

      const row = await tx.order.update({
        where: { id: order.id },
        data: {
          status: toStatus,
          paymentStatus: nextPaymentStatus,
          ...(toStatus === 'CANCELLED'
            ? { cancellationReason: reason ?? 'Cancelled by admin', cancelledAt: new Date() }
            : {}),
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus,
              changedByUserId: actorUserId,
              reason: reason ?? null,
            },
          },
        },
        include: orderInclude,
      });

      if (order.payment && nextPaymentStatus !== order.payment.status) {
        await tx.payment.update({
          where: { id: order.payment.id },
          data: { status: nextPaymentStatus },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'ADMIN_ORDER_STATUS_UPDATED',
          entityType: 'Order',
          entityId: order.id,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          metadata: { fromStatus: order.status, toStatus, reason: reason ?? null },
        },
      });

      await createOrderLifecycleNotificationTx(tx, {
        userId: row.userId,
        orderId: row.id,
        orderNumber: row.orderNumber,
        toStatus,
        restaurantName: row.restaurant.name,
      });

      return row;
    });

    return mapOrderDto(updated);
  }

  async createCoupon(
    actorUserId: string,
    input: {
      code: string;
      description: string;
      discountType: 'PERCENTAGE' | 'FIXED';
      discountValue: number;
      minOrderPaise: number;
      maxDiscountPaise?: number | null;
      maxTotalUses?: number | null;
      maxUsesPerUser: number;
      expiresAt?: Date | null;
      isActive: boolean;
    },
    meta: RequestMeta,
  ): Promise<CouponDto> {
    if (
      input.discountType === 'PERCENTAGE' &&
      (input.discountValue < 1 || input.discountValue > 100)
    ) {
      throw new HttpError(
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_COUPON_VALUE',
        'Percentage discount value must be between 1 and 100.',
      );
    }

    const row = await this.prisma.coupon.create({
      data: {
        code: input.code.trim().toUpperCase(),
        description: input.description,
        discountType: input.discountType,
        discountValue: input.discountValue,
        minOrderPaise: input.minOrderPaise,
        maxDiscountPaise: input.maxDiscountPaise ?? null,
        maxTotalUses: input.maxTotalUses ?? null,
        maxUsesPerUser: input.maxUsesPerUser,
        expiresAt: input.expiresAt ?? null,
        isActive: input.isActive,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId,
        action: 'ADMIN_COUPON_CREATED',
        entityType: 'Coupon',
        entityId: row.id,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        metadata: { code: row.code, discountType: row.discountType },
      },
    });

    return {
      id: row.id,
      code: row.code,
      description: row.description,
      discountType: row.discountType,
      discountValue: row.discountValue,
      minOrderPaise: row.minOrderPaise,
      maxDiscountPaise: row.maxDiscountPaise,
      maxTotalUses: row.maxTotalUses,
      maxUsesPerUser: row.maxUsesPerUser,
      totalUses: row.totalUses,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      isActive: row.isActive,
    };
  }
}
